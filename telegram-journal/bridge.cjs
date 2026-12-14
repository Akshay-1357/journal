const fs = require('node:fs/promises')
const { createWriteStream } = require('node:fs')
const { createHash, randomUUID } = require('node:crypto')
const os = require('node:os')
const path = require('node:path')
const { Readable } = require('node:stream')
const { pipeline } = require('node:stream/promises')

const defaultConfig = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.config'), 'TelegramJournal', 'config.json')
const maxVoiceBytes = 20_000_000

async function readConfig(configPath = process.env.TELEGRAM_JOURNAL_CONFIG || defaultConfig) {
  let source
  try {
    source = await fs.readFile(configPath, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw new Error('The Telegram Journal configuration could not be read.')
  }
  let config
  try {
    config = JSON.parse(source.replace(/^\uFEFF/, ''))
  } catch {
    throw new Error('The Telegram Journal configuration must be a JSON object.')
  }
  if (!config || typeof config.token !== 'string' || !/^\d+:[\w-]+$/.test(config.token)) {
    throw new Error('Set the bot token in the local Telegram Journal configuration.')
  }
  if (!Number.isSafeInteger(config.ownerId) || config.ownerId <= 0) {
    throw new Error('Set ownerId to your numeric Telegram user ID.')
  }
  const timeZone = config.timeZone ?? 'Asia/Kolkata'
  try {
    new Intl.DateTimeFormat('en', { timeZone }).format()
  } catch {
    throw new Error('Set timeZone to an IANA zone such as Asia/Kolkata.')
  }
  return { token: config.token, ownerId: config.ownerId, timeZone, directory: path.join(path.dirname(path.resolve(configPath)), 'inbox') }
}

async function callTelegram(config, method, args = {}) {
  let response, result
  try {
    response = await fetch(`https://api.telegram.org/bot${config.token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(12_000),
    })
    result = await response.json()
  } catch {
    throw new Error('Could not reach the Telegram Bot API.')
  }
  if (!response.ok || !result.ok) throw new Error(`Telegram ${method} returned HTTP ${response.status}.`)
  return result.result
}

async function connectionStatus(config) {
  if (!config) return { connected: false, reason: 'Bot configuration is missing.' }
  const [bot, menu, webhook] = await Promise.all([
    callTelegram(config, 'getMe'),
    callTelegram(config, 'getChatMenuButton', { chat_id: config.ownerId }),
    callTelegram(config, 'getWebhookInfo'),
  ])
  return {
    connected: true, username: bot.username, webhookActive: Boolean(webhook.url),
    miniAppConfigured: menu.type === 'web_app', timeZone: config.timeZone,
  }
}

async function readInbox(config) {
  if (!config) return { offset: 0, entries: [] }
  try {
    const inbox = JSON.parse(await fs.readFile(path.join(config.directory, 'index.json'), 'utf8'))
    if (inbox.identity !== config.token.split(':')[0] + ':' + config.ownerId) {
      throw new Error('This inbox belongs to another bot or owner. Use a separate configuration directory.')
    }
    return inbox
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    return { identity: config.token.split(':')[0] + ':' + config.ownerId, offset: 0, entries: [] }
  }
}

function journalDay(at, timeZone) {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(at)
  const get = type => parts.find(part => part.type === type).value
  return [get('year'), get('month'), get('day')].join('-')
}

async function saveVoice(config, id, voice) {
  if (voice.file_size > maxVoiceBytes) throw new Error('A Telegram voice note exceeds the 20 MB download limit.')
  const file = await callTelegram(config, 'getFile', { file_id: voice.file_id })
  if (!file.file_path || file.file_size > maxVoiceBytes) throw new Error('Telegram could not provide the voice note.')
  const target = path.join(config.directory, id + '.oga')
  const temp = target + '.' + randomUUID() + '.part'
  try {
    const relative = file.file_path.split('/').map(encodeURIComponent).join('/')
    const response = await fetch(`https://api.telegram.org/file/bot${config.token}/${relative}`, {
      redirect: 'error', signal: AbortSignal.timeout(60_000),
    })
    if (!response.ok || !response.body) throw new Error()
    let received = 0
    await pipeline(Readable.fromWeb(response.body), async function* (source) {
      for await (const chunk of source) {
        received += chunk.length
        if (received > maxVoiceBytes) throw new Error()
        yield chunk
      }
    }, createWriteStream(temp, { flags: 'wx', mode: 0o600 }))
    if (!received) throw new Error()
    await fs.rename(temp, target)
  } catch {
    await fs.rm(temp, { force: true })
    throw new Error('The voice note download failed. Sync can be retried.')
  }
}

async function writeInbox(config, inbox) {
  const target = path.join(config.directory, 'index.json')
  const temp = target + '.' + randomUUID() + '.part'
  try {
    await fs.writeFile(temp, JSON.stringify(inbox), { flag: 'wx', mode: 0o600 })
    await fs.rename(temp, target)
  } finally {
    await fs.rm(temp, { force: true })
  }
}

async function syncInbox(config) {
  if (!config) throw new Error('Configure your personal Telegram bot before syncing.')
  const webhook = await callTelegram(config, 'getWebhookInfo')
  if (webhook.url) throw new Error('The bot already has a webhook. Use a dedicated journal bot for this plugin.')
  await fs.mkdir(config.directory, { recursive: true })
  const lockPath = path.join(config.directory, 'sync.lock')
  const lock = await fs.open(lockPath, 'wx').catch(() => {
    throw new Error('The journal inbox could not be locked for syncing.')
  })
  try {
    const inbox = await readInbox(config)
    const offset = Date.now() - (inbox.updatedAt || 0) > 2 * 86400_000 ? 0 : inbox.offset
    const updates = await callTelegram(config, 'getUpdates', {
      offset, limit: 100, timeout: 0, allowed_updates: ['message'],
    })
    let added = 0, skippedOversize = 0
    for (const update of updates) {
      const message = update.message
      const ownerMessage = message?.chat?.type === 'private' && message.from?.id === config.ownerId
        && message.chat.id === config.ownerId
      if (ownerMessage && message.voice?.file_size > maxVoiceBytes) {
        skippedOversize++
      } else if (ownerMessage && (message.voice || (message.text?.trim() && !/^\/start(?:\s|$)/.test(message.text)))) {
        const id = createHash('sha256').update(inbox.identity + ':' + message.message_id).digest('hex')
        const at = message.date * 1000
        const entry = { id, at, day: journalDay(at, config.timeZone), timeZone: config.timeZone, text: message.text || message.caption || '' }
        if (!inbox.entries.some(existing => existing.id === id)) {
          if (message.voice) {
            await saveVoice(config, id, message.voice)
            entry.audio = '/telegram/audio/' + id
            entry.duration = message.voice.duration
          }
          inbox.entries.push(entry)
          added++
        }
      }
      inbox.offset = update.update_id + 1
      inbox.updatedAt = Date.now()
      await writeInbox(config, inbox)
    }
    return { added, skippedOversize, pendingMore: updates.length === 100, total: inbox.entries.length }
  } finally {
    await lock.close()
    await fs.rm(lockPath, { force: true })
  }
}

module.exports = { readConfig, connectionStatus, syncInbox, readInbox }
