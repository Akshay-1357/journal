const fs = require('node:fs/promises')
const path = require('node:path')
const { createHash } = require('node:crypto')

const audioTypes = {
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.oga': 'audio/ogg',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.wav': 'audio/wav',
  '.webm': 'audio/webm',
}

function entryId(...parts) {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex')
}

function isWithin(root, file) {
  const relative = path.relative(root, file)
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)
}

async function playableFile(root, relative) {
  if (typeof relative !== 'string') return null
  const type = audioTypes[path.extname(relative).toLowerCase()]
  if (!type) return null

  const candidate = path.resolve(root, relative)
  if (!isWithin(root, candidate)) return null
  try {
    const file = await fs.realpath(candidate)
    if (!isWithin(root, file) || !(await fs.stat(file)).isFile()) return null
    return { file, type }
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes(error.code)) return null
    throw error
  }
}

function localDay(timestamp) {
  const date = new Date(timestamp)
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map(part => String(part).padStart(2, '0')).join('-')
}

function filenameTimestamp(filename) {
  // Match a leading date and optional time, such as 2025-07-18_14-36-10.
  const match = filename.match(/^(\d{4})[-_]?(\d{2})[-_]?(\d{2})(?:[ T_@-](\d{2})[-_:]?(\d{2})(?:[-_:]?(\d{2}))?)?(?!\d)/)
  if (!match) return null
  const [, year, month, day, hour = '00', minute = '00', second = '00'] = match
  const at = new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}`).getTime()
  return localDay(at) === `${year}-${month}-${day}` ? at : null
}

async function scanAudio(root, folder, archive) {
  for (const item of await fs.readdir(folder, { withFileTypes: true })) {
    const candidate = path.join(folder, item.name)
    if (item.isDirectory()) {
      if (isWithin(root, await fs.realpath(candidate))) await scanAudio(root, candidate, archive)
      continue
    }
    if (!item.isFile()) continue
    const relative = path.relative(root, candidate)
    const media = await playableFile(root, relative)
    if (!media) continue
    const at = filenameTimestamp(item.name)
    const id = entryId('audio', root, relative)
    const timestamp = at ?? (await fs.stat(media.file)).mtimeMs
    if (at === null) archive.modifiedDates++
    archive.media.set(id, media)
    archive.entries.push({
      id, day: localDay(timestamp), at: timestamp, audio: '/archive/audio/' + id,
      name: item.name, dateSource: at === null ? 'File modified' : 'Filename',
    })
  }
}

async function readTelegram(root, archive, exported) {
  if (!Array.isArray(exported.messages)) {
    throw new Error('Export the individual journal chat as JSON in Telegram Desktop.')
  }

  for (const message of exported.messages) {
    if (message.type !== 'message') continue
    const at = message.date_unixtime ? Number(message.date_unixtime) * 1000 : Date.parse(message.date)
    if (!Number.isFinite(new Date(at).getTime())) continue
    const text = Array.isArray(message.text)
      ? message.text.map(part => typeof part === 'string' ? part : (part?.text || '')).join('')
      : message.text || ''
    const media = await playableFile(root, message.file)
    const expectsAudio = ['voice_message', 'audio_file'].includes(message.media_type)
    if (expectsAudio && !media) archive.missingMedia++
    if (!media && !text.trim()) continue

    const id = entryId('telegram', exported.type, exported.id ?? root, message.id)
    const entry = { id, day: localDay(at), at, text }
    if (media) {
      archive.media.set(id, media)
      entry.audio = '/archive/audio/' + id
      if (message.duration_seconds > 0) entry.duration = message.duration_seconds
    }
    archive.entries.push(entry)
  }
}

async function loadArchive(folder, { uniqueDays = false } = {}) {
  const archive = { entries: [], media: new Map(), modifiedDates: 0, missingMedia: 0, skippedDays: 0 }
  if (!folder) return archive

  const root = await fs.realpath(folder)
  const exportFile = path.join(root, 'result.json')
  const exportText = await fs.readFile(exportFile, 'utf8').catch(error => {
    if (error.code === 'ENOENT') return null
    throw error
  })
  if (exportText === null) await scanAudio(root, root, archive)
  else await readTelegram(root, archive, JSON.parse(exportText.replace(/^\uFEFF/, '')))

  if (uniqueDays) {
    const counts = new Map()
    for (const entry of archive.entries) {
      if (entry.audio) counts.set(entry.day, (counts.get(entry.day) || 0) + 1)
    }
    const duplicates = new Set([...counts].filter(([, count]) => count > 1).map(([day]) => day))
    archive.entries = archive.entries.filter(entry => {
      if (!entry.audio || !duplicates.has(entry.day)) return true
      archive.media.delete(entry.id)
      if (entry.dateSource === 'File modified') archive.modifiedDates--
      return false
    })
    archive.skippedDays = duplicates.size
  }
  return archive
}

module.exports = { loadArchive }
