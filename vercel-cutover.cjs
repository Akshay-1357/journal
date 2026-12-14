const assert = require('node:assert/strict')
const { stat } = require('node:fs/promises')
const { loadArchive } = require('./archive.cjs')
const { readConfig, readInbox } = require('./telegram-journal/bridge.cjs')

async function main() {
  const [folder, url] = process.argv.slice(2)
  if (!folder || !/^https:\/\/[a-z0-9-]+\.vercel\.app\/?$/.test(url)) {
    throw new Error('Pass the local archive folder and its production Vercel URL.')
  }
  const base = url.replace(/\/$/, '')
  const config = await readConfig()
  if (!config) throw new Error('Telegram bot pairing is missing.')
  const { get, list } = await import('@vercel/blob')
  const local = await loadArchive(folder, { uniqueDays: true })
  const inbox = await readInbox(config)
  const archived = await get('archive/index.json', { access: 'private', useCache: false })
  const synced = await get('telegram/index.json', { access: 'private', useCache: false })
  const archiveIndex = await new Response(archived?.stream).json()
  const telegramIndex = await new Response(synced?.stream).json()
  assert.deepEqual(archiveIndex.entries.map(entry => entry.id), local.entries.map(entry => entry.id))
  assert.deepEqual(telegramIndex.entries.map(entry => entry.id), inbox.entries.map(entry => entry.id))

  const sizes = new Map()
  let cursor
  do {
    const result = await list({ prefix: 'archive/', limit: 1000, cursor })
    for (const item of result.blobs) sizes.set(item.pathname, item.size)
    cursor = result.hasMore ? result.cursor : undefined
  } while (cursor)

  for (const [id, media] of local.media) {
    const expected = (await stat(media.file)).size
    const key = 'archive/audio/' + id
    const bytes = sizes.get(key)
    assert.ok(bytes, 'A recording is missing in private storage.')
    if (bytes === expected) continue
    const manifest = await get(key, { access: 'private' })
    assert.equal(manifest.blob.contentType, 'application/json')
    const { size, chunkSize } = await new Response(manifest.stream).json()
    assert.equal(size, expected)
    assert.ok(Number.isSafeInteger(chunkSize) && chunkSize > 0)
    for (let offset = 0; offset < size; offset += chunkSize) {
      const piece = 'archive/chunks/' + id + '/' + Math.floor(offset / chunkSize)
      assert.equal(sizes.get(piece), Math.min(chunkSize, size - offset), 'A recording is missing a piece.')
    }
  }
  for (const [pathname, status] of [['/', 200], ['/archive/index.json', 401], ['/telegram/index.json', 401]]) {
    const response = await fetch(base + pathname, { signal: AbortSignal.timeout(15_000) })
    assert.equal(response.status, status, 'Unexpected production response for ' + pathname)
    await response.body?.cancel()
  }
  console.log(`Verified ${archiveIndex.entries.length} archived recordings and ${telegramIndex.entries.length} synced notes.`)

  async function telegram(method, fields) {
    let response
    try {
      response = await fetch('https://api.telegram.org/bot' + config.token + '/' + method, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fields), signal: AbortSignal.timeout(20_000),
      })
    } catch {
      throw new Error('Telegram request failed for ' + method)
    }
    const reply = await response.json()
    if (!response.ok || !reply.ok) throw new Error('Telegram ' + method + ' returned HTTP ' + response.status)
    return reply.result
  }

  const chat = { chat_id: config.ownerId }
  const menu = { type: 'web_app', text: 'Open Journal', web_app: { url: base + '/' } }
  assert.equal(await telegram('setChatMenuButton', { ...chat, menu_button: menu }), true)
  const actual = await telegram('getChatMenuButton', chat)
  assert.equal(actual.text, menu.text)
  assert.equal(actual.web_app?.url, menu.web_app.url)
  console.log('Verified Open Journal now points to Vercel for the paired Telegram account.')
}

main().catch(error => { console.error(error.message); process.exitCode = 1 })
