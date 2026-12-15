const http = require('node:http')
const { createReadStream } = require('node:fs')
const fs = require('node:fs/promises')
const path = require('node:path')
const { parseArgs } = require('node:util')
const { loadArchive } = require('./archive.cjs')
const { readConfig, readInbox } = require('./telegram-journal/bridge.cjs')
const { miniAppAuth } = require('./mini-app.cjs')

const assets = {
  '/': ['dayleaf/index.html', 'text/html; charset=utf-8'],
  '/index.html': ['dayleaf/index.html', 'text/html; charset=utf-8'],
  '/telegram.html': ['index.html', 'text/html; charset=utf-8'],
  '/dayleaf.js': ['dayleaf/dayleaf.js', 'text/javascript; charset=utf-8'],
  '/dayleaf.css': ['dayleaf/dayleaf.css', 'text/css; charset=utf-8'],
  '/dayleaf-worker.js': ['dayleaf/dayleaf-worker.js', 'text/javascript; charset=utf-8'],
  '/dayleaf.webmanifest': ['dayleaf/dayleaf.webmanifest', 'application/manifest+json'],
  '/dayleaf-180.png': ['dayleaf/dayleaf-180.png', 'image/png'],
  '/dayleaf-192.png': ['dayleaf/dayleaf-192.png', 'image/png'],
  '/dayleaf-512.png': ['dayleaf/dayleaf-512.png', 'image/png'],
  '/journal.js': ['journal.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/doodles.svg': ['doodles.svg', 'image/svg+xml'],
  '/walk.wav': ['walk.wav', 'audio/wav'],
  '/morning.wav': ['morning.wav', 'audio/wav'],
}

function byteRange(header, size) {
  if (!header) return null
  const match = /^bytes=(\d*)-(\d*)$/.exec(header)
  if (!match || (!match[1] && !match[2]) || size === 0) return false
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
  return start <= end ? { start, end } : false
}

async function sendFile(req, res, file, type) {
  const { size } = await fs.stat(file)
  const range = byteRange(req.headers.range, size)
  if (range === false) {
    res.writeHead(416, { 'Content-Range': 'bytes */' + size }).end()
    return
  }

  const headers = {
    'Content-Length': range ? range.end - range.start + 1 : size,
    'Content-Type': type,
    'Accept-Ranges': 'bytes',
  }
  if (range) headers['Content-Range'] = `bytes ${range.start}-${range.end}/${size}`
  res.writeHead(range ? 206 : 200, headers)
  if (req.method === 'HEAD') return res.end()

  const stream = createReadStream(file, range || undefined)
  stream.on('error', () => res.destroy())
  res.on('close', () => stream.destroy())
  stream.pipe(res)
}

async function start() {
  const { values } = parseArgs({
    options: {
      archive: { type: 'string' },
      'unique-days': { type: 'boolean' },
      'mini-app': { type: 'boolean' },
      port: { type: 'string', default: '3000' },
    },
  })
  const port = Number(values.port)
  const miniConfig = values['mini-app'] ? await readConfig() : null
  if (values['mini-app'] && !miniConfig) throw new Error('Pair the Telegram bot before starting the Mini App.')
  const auth = miniConfig && miniAppAuth(miniConfig)
  const miniPage = auth && (await fs.readFile(path.join(__dirname, 'index.html'), 'utf8'))
    .replace('<head>', '<head><script src="https://telegram.org/js/telegram-web-app.js"></script>')
    .replace('<body>', '<body class="telegramMiniApp">')
  const { entries, media, modifiedDates, missingMedia, skippedDays } =
    await loadArchive(values.archive, { uniqueDays: values['unique-days'] })
  const index = JSON.stringify({
    entries, modifiedDates, missingMedia, skippedDays, enabled: Boolean(values.archive),
  })

  async function telegramInbox() {
    const config = miniConfig || await readConfig()
    return { config, entries: (await readInbox(config)).entries }
  }

  http.createServer(async (req, res) => {
    // Only serve the archive via the loopback host and same-origin requests.
    const hosts = ['127.0.0.1:' + port, 'localhost:' + port]
    const fetchSite = req.headers['sec-fetch-site']
    if ((!auth && !hosts.includes(req.headers.host)) || (fetchSite && !['same-origin', 'none'].includes(fetchSite))) {
      return res.writeHead(403).end()
    }
    const url = req.url.split('?')[0]
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    try {
      if (auth && url === '/telegram/session' && req.method === 'POST') return auth.authorize(req, res)
      if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end()
      if (auth && (url.startsWith('/archive/') || url.startsWith('/telegram/')) && !auth.active(req)) {
        return res.writeHead(401).end()
      }
      if (auth && (url === '/' || url === '/index.html')) {
        return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
          .end(req.method === 'HEAD' ? undefined : miniPage)
      }
      if (url === '/archive/index.json') {
        return res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
          .end(req.method === 'HEAD' ? undefined : index)
      }
      if (url === '/telegram/index.json') {
        const { config, entries } = await telegramInbox()
        const body = JSON.stringify({ enabled: Boolean(config), entries })
        return res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
          .end(req.method === 'HEAD' ? undefined : body)
      }
      const telegramMatch = url.match(/^\/telegram\/audio\/([0-9a-f]{64})$/)
      if (telegramMatch) {
        const { config, entries } = await telegramInbox()
        if (config && entries.some(entry => entry.audio === url)) {
          return await sendFile(req, res, path.join(config.directory, telegramMatch[1] + '.oga'), 'audio/ogg')
        }
      }
      const match = url.match(/^\/archive\/audio\/([0-9a-f]{64})$/)
      if (match) {
        const audio = media.get(match[1])
        if (audio) return await sendFile(req, res, audio.file, audio.type)
      }
      if (Object.hasOwn(assets, url)) {
        const [file, type] = values.archive && ['/', '/index.html'].includes(url) ? assets['/telegram.html'] : assets[url]
        return await sendFile(req, res, path.join(__dirname, file), type)
      }
      res.writeHead(404).end()
    } catch (error) {
      if (res.headersSent) return res.destroy()
      res.writeHead(error.code === 'ENOENT' ? 404 : 500).end()
    }
  }).listen(port, '127.0.0.1', () => {
    console.log(`Journal preview at http://127.0.0.1:${port}/`)
    if (values.archive) {
      console.log(`Indexed ${entries.length} archive entries. ${skippedDays} dates with multiple recordings skipped.`)
      console.log(`${modifiedDates} entries use file modified dates. ${missingMedia} Telegram audio files were unavailable.`)
    }
  })
}

start().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
