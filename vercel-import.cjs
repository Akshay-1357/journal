const { readFile, stat } = require('node:fs/promises')
const path = require('node:path')
const { loadArchive } = require('./archive.cjs')
const { readConfig, readInbox } = require('./telegram-journal/bridge.cjs')

const chunkSize = 3_000_000
const privateBlob = { access: 'private', addRandomSuffix: false, allowOverwrite: true }
let transferred = 0

async function publishAudio(put, existing, pathname, file, contentType) {
  const size = (await stat(file)).size
  if (existing.get(pathname) === size) return
  const body = await readFile(file)
  async function save(name, bytes, type) {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        await put(name, bytes, {
          ...privateBlob, contentType: type, abortSignal: AbortSignal.timeout(120_000),
          onUploadProgress({ percentage, total }) {
            if (percentage !== 100) return
            transferred += total
            if (Math.floor(transferred / 50_000_000) > Math.floor((transferred - total) / 50_000_000)) {
              console.log(`Transferred ${Math.floor(transferred / 1_000_000)} MB in this run.`)
            }
          },
        })
        return
      } catch (error) {
        const retryable = /abort|timeout|temporar|network|rate limit|fetch failed/i.test(error.message)
        if (attempt === 3 || !retryable) throw error
        await new Promise(resolve => setTimeout(resolve, attempt * 1500))
      }
    }
  }
  if (size <= chunkSize) {
    await save(pathname, body, contentType)
    return
  }
  const prefix = pathname.replace('/audio/', '/chunks/')
  for (let offset = 0; offset < size; offset += chunkSize) {
    const part = body.subarray(offset, offset + chunkSize)
    const name = prefix + '/' + Math.floor(offset / chunkSize)
    if (existing.get(name) !== part.length) await save(name, part, 'application/octet-stream')
  }
  await save(pathname, JSON.stringify({ size, chunkSize, contentType }), 'application/json')
}

async function uploadedSizes(list) {
  const sizes = new Map()
  let cursor
  do {
    const result = await list({ cursor, limit: 1000, abortSignal: AbortSignal.timeout(30_000) })
    for (const item of result.blobs) sizes.set(item.pathname, item.size)
    cursor = result.hasMore ? result.cursor : undefined
  } while (cursor)
  return sizes
}

async function main() {
  const folder = process.argv[2]
  if (!folder || !process.env.BLOB_READ_WRITE_TOKEN) {
    throw new Error('Provide an archive folder and configure BLOB_READ_WRITE_TOKEN for the private Vercel Blob store.')
  }
  const { put, list } = await import('@vercel/blob')
  const { entries, media, ...counts } = await loadArchive(folder, { uniqueDays: true })
  const config = await readConfig()
  const inbox = await readInbox(config)
  const sizes = await uploadedSizes(list)
  const recordings = [...media]
  console.log(`Checking ${recordings.length} archive recordings against private Blob storage.`)
  let ready = 0, next = 0
  async function transferRecordings() {
    while (next < recordings.length) {
      const [id, recording] = recordings[next++]
      await publishAudio(put, sizes, 'archive/audio/' + id, recording.file, recording.type)
      ready++
      if (ready === 1 || ready % 10 === 0 || ready === media.size) console.log(`Recordings ready: ${ready}/${media.size}`)
    }
  }
  await Promise.all(Array.from({ length: 10 }, transferRecordings))
  for (const entry of inbox.entries.filter(entry => entry.audio)) {
    await publishAudio(put, sizes, 'telegram/audio/' + entry.id,
      path.join(config.directory, entry.id + '.oga'), 'audio/ogg')
  }
  const json = { access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true }
  await put('archive/index.json', JSON.stringify({ entries, enabled: true, ...counts }), json)
  await put('telegram/index.json', JSON.stringify({ entries: inbox.entries, enabled: true }), json)
  console.log(`Published ${entries.length} archived and ${inbox.entries.length} synced entries to private Blob storage.`)
}

main().catch(error => { console.error(error.name + ': ' + error.message); process.exitCode = 1 })
