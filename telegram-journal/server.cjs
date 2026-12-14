const readline = require('node:readline')
const { readConfig, connectionStatus, syncInbox, readInbox } = require('./bridge.cjs')

const emptyInput = { type: 'object', properties: {}, additionalProperties: false }
const tools = [
  {
    name: 'telegram_status',
    description: 'Check the connection to the configured personal Telegram bot and whether its Mini App menu is configured.',
    inputSchema: emptyInput,
    annotations: { readOnlyHint: true },
    run: connectionStatus,
  },
  {
    name: 'telegram_sync',
    description: 'Import one batch of text and voice notes from the owner’s dedicated Telegram bot into the local journal inbox. Run only when the user asks to sync.',
    inputSchema: emptyInput,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    run: syncInbox,
  },
  {
    name: 'journal_inbox_status',
    description: 'Count synced journal entries on this computer without reading their contents into the conversation.',
    inputSchema: emptyInput,
    annotations: { readOnlyHint: true },
    async run(config) {
      const inbox = await readInbox(config)
      return { configured: Boolean(config), entries: inbox.entries.length }
    },
  },
]

const protocolVersions = new Set(['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25'])
const send = message => process.stdout.write(JSON.stringify(message) + '\n')

async function handle(message) {
  if (!message || !Object.hasOwn(message, 'id')) return
  const { id, method, params } = message
  const respond = result => send({ jsonrpc: '2.0', id, result })
  const fail = (code, text) => send({ jsonrpc: '2.0', id, error: { code, message: text } })
  if (method === 'initialize') {
    const version = params?.protocolVersion
    return respond({
      protocolVersion: protocolVersions.has(version) ? version : '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'telegram-journal', version: '0.1.0' },
    })
  }
  if (method === 'ping') return respond({})
  if (method === 'tools/list') return respond({ tools: tools.map(({ run, ...definition }) => definition) })
  if (method === 'tools/call') {
    const tool = tools.find(candidate => candidate.name === params?.name)
    if (!tool || Object.keys(params.arguments || {}).length) return fail(-32602, 'Unknown tool or arguments.')
    try {
      const result = await tool.run(await readConfig())
      return respond({ content: [{ type: 'text', text: JSON.stringify(result) }] })
    } catch (error) {
      return respond({ content: [{ type: 'text', text: error.message }], isError: true })
    }
  }
  fail(-32601, 'Method not found.')
}

readline.createInterface({ input: process.stdin }).on('line', line => {
  let request
  try {
    request = JSON.parse(line)
  } catch {
    return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error.' } })
  }
  handle(request).catch(() => {
    send({ jsonrpc: '2.0', id: request?.id ?? null, error: { code: -32603, message: 'Internal error.' } })
  })
})
