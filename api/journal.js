const { createHmac, timingSafeEqual } = require('node:crypto')
const { Readable } = require('node:stream')
const { pipeline } = require('node:stream/promises')
const { validLaunch } = require('../mini-app.cjs')

const cookieName = '__Host-journal'
const lifetime = 3600

function sessionMac(config, body) {
  return createHmac('sha256', config.sessionKey).update(body).digest('hex')
}

function authorized(req, config) {
  const cookie = req.headers.cookie?.match(/(?:^|;\s*)__Host-journal=(\d+\.\d+)\.([a-f0-9]{64})(?:;|$)/)
  if (!cookie) return false
  const [owner, expires] = cookie[1].split('.').map(Number)
  return owner === config.ownerId && expires > Math.floor(Date.now() / 1000)
    && timingSafeEqual(Buffer.from(cookie[2], 'hex'), Buffer.from(sessionMac(config, cookie[1]), 'hex'))
}

async function serveAudio(req, res, size, type, readBytes) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '')
  const start = match && !match[1] ? Math.max(0, size - Number(match[2])) : Number(match?.[1] || 0)
  const end = match?.[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1
  if ((req.headers.range && (!match || (!match[1] && !match[2]))) || start > end) {
    return res.writeHead(416, { 'Content-Range': 'bytes */' + size }).end()
  }
  const headers = { 'Content-Type': type, 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes' }
  if (match) headers['Content-Range'] = `bytes ${start}-${end}/${size}`
  if (req.method === 'HEAD') return res.writeHead(match ? 206 : 200, headers).end()
  res.writeHead(match ? 206 : 200, headers)
  await pipeline(Readable.from(readBytes(start, end)), res)
}

async function* directBytes(blob, start, end) {
  let position = 0
  for await (const chunk of Readable.fromWeb(blob.stream)) {
    const offset = position
    position += chunk.length
    if (position > start) yield chunk.subarray(Math.max(0, start - offset), Math.min(chunk.length, end - offset + 1))
    if (position > end) break
  }
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  const config = {
    ownerId: Number(process.env.JOURNAL_TELEGRAM_OWNER),
    botId: process.env.JOURNAL_TELEGRAM_BOT_ID,
    sessionKey: process.env.JOURNAL_SESSION_KEY,
  }
  if (!config.ownerId || !config.botId || !config.sessionKey) return res.status(503).end()
  if (req.headers['sec-fetch-site'] === 'cross-site') return res.status(403).end()
  const { route, id } = req.query
  if (route === 'session' && req.method === 'POST') {
    if (!validLaunch(req.headers['x-telegram-init-data'], config)) return res.status(401).end()
    const body = config.ownerId + '.' + (Math.floor(Date.now() / 1000) + lifetime)
    res.setHeader('Set-Cookie', `${cookieName}=${body}.${sessionMac(config, body)}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${lifetime}`)
    return res.status(204).end()
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(405).end()
  if (!authorized(req, config)) return res.status(401).end()
  const indexRoute = /^(archive|telegram)-index$/.exec(route)
  const mediaRoute = /^(archive|telegram)-audio$/.exec(route)
  if (!indexRoute && (!mediaRoute || typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id))) return res.status(404).end()

  try {
    const { get } = await import('@vercel/blob')
    if (indexRoute) {
      const blob = await get(indexRoute[1] + '/index.json', { access: 'private' })
      if (!blob) return res.json({ enabled: false, entries: [] })
      return res.json(await new Response(blob.stream).json())
    }
    const blob = await get(mediaRoute[1] + '/audio/' + id, { access: 'private' })
    if (!blob) return res.status(404).end()
    if (blob.blob.contentType === 'application/json') {
      const info = await new Response(blob.stream).json()
      if (!Number.isSafeInteger(info.size) || !Number.isSafeInteger(info.chunkSize) ||
          info.size <= 0 || info.chunkSize <= 0 || typeof info.contentType !== 'string') {
        return res.status(500).end()
      }
      const prefix = mediaRoute[1] + '/chunks/' + id + '/'
      return await serveAudio(req, res, info.size, info.contentType, async function* (start, end) {
        const first = Math.floor(start / info.chunkSize)
        const last = Math.floor(end / info.chunkSize)
        for (let part = first; part <= last; part++) {
          const file = await get(prefix + part, { access: 'private' })
          if (!file) throw new Error('Missing recording data')
          const offset = part * info.chunkSize
          yield* directBytes(file, Math.max(0, start - offset), Math.min(info.chunkSize - 1, end - offset))
        }
      })
    }
    return await serveAudio(req, res, blob.blob.size, blob.blob.contentType, (start, end) => directBytes(blob, start, end))
  } catch {
    if (res.headersSent) return res.destroy()
    return res.status(503).end()
  }
}
