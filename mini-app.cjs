const { createHmac, createPublicKey, randomBytes, timingSafeEqual, verify } = require('node:crypto')

const telegramPublicKey = createPublicKey({
  key: Buffer.from('302a300506032b6570032100e7bf03a2fa4602af4580703d88dda5bb59f32ed8b02a56c187fe7d34caed242d', 'hex'),
  format: 'der', type: 'spki',
})

function validLaunch(raw, config, now = Math.floor(Date.now() / 1000)) {
  if (typeof raw !== 'string' || raw.length > 8192) return false
  const params = new URLSearchParams(raw)
  const hash = params.get('hash')
  if (!hash || !/^[a-f0-9]{64}$/.test(hash) || new Set(params.keys()).size !== params.size) return false
  params.delete('hash')
  const issued = Number(params.get('auth_date'))
  if (!Number.isSafeInteger(issued) || issued > now + 30 || now - issued > 600) return false
  params.sort()
  const data = Array.from(params, ([key, value]) => key + '=' + value).join('\n')
  if (config.token) {
    const secret = createHmac('sha256', 'WebAppData').update(config.token).digest()
    const expected = createHmac('sha256', secret).update(data).digest()
    if (!timingSafeEqual(expected, Buffer.from(hash, 'hex'))) return false
  } else {
    const signature = params.get('signature')
    if (!signature || !/^\d+$/.test(config.botId)) return false
    params.delete('signature')
    const fields = Array.from(params, ([key, value]) => key + '=' + value).join('\n')
    const signed = Buffer.from(config.botId + ':WebAppData\n' + fields)
    if (!verify(null, signed, telegramPublicKey, Buffer.from(signature, 'base64url'))) return false
  }
  try { return JSON.parse(params.get('user'))?.id === config.ownerId }
  catch { return false }
}

function miniAppAuth(config) {
  const sessions = new Map()
  return {
    authorize(req, res) {
      if (!validLaunch(req.headers['x-telegram-init-data'], config)) return res.writeHead(401).end()
      const now = Date.now()
      for (const [id, expires] of sessions) if (expires <= now) sessions.delete(id)
      if (sessions.size >= 32) sessions.delete(sessions.keys().next().value)
      const id = randomBytes(32).toString('hex')
      sessions.set(id, now + 3600_000)
      res.writeHead(204, {
        'Set-Cookie': `__Host-journal=${id}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=3600`,
      }).end()
    },
    active(req) {
      const cookie = req.headers.cookie?.match(/(?:^|;\s*)__Host-journal=([a-f0-9]{64})(?:;|$)/)
      return !!cookie && sessions.get(cookie[1]) > Date.now()
    },
  }
}

module.exports = { validLaunch, miniAppAuth }
