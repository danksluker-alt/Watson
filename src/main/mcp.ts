// Watson's MCP server entry (stdio), started by Claude desktop, Claude Code or another MCP client:
//   ELECTRON_RUN_AS_NODE=1 /Applications/Watson.app/Contents/MacOS/Watson <app>/out/main/mcp.js
// It holds no data itself: each tool call goes to the running Watson over its local socket, with the
// token Watson wrote to its data folder. Watson answers, and asks the user before any write.
// Plain Node only: no Electron imports here.
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { WATSON_MCP_TOOLS } from '@shared/connect'
import { defaultDataDir, socketPath, TOKEN_FILE, type BridgeReply } from './mcpSocket'

const dir = defaultDataDir()
let seq = 0

/** One request to the running Watson. Writes may wait for the user's OK, so the limit is generous. */
function ask(tool: string, args: Record<string, unknown>, client: string): Promise<string> {
  let token = ''
  try {
    token = fs.readFileSync(path.join(dir, TOKEN_FILE), 'utf8').trim()
  } catch {
    return Promise.reject(new Error('Watson isn’t open, or “Let other AI apps use Watson” is off in its Settings.'))
  }
  return new Promise((resolve, reject) => {
    const id = ++seq
    const c = net.createConnection(socketPath(dir))
    let buf = ''
    const timer = setTimeout(() => {
      c.destroy()
      reject(new Error('Watson didn’t answer in time.'))
    }, 58_000)
    c.setEncoding('utf8')
    c.on('connect', () => c.write(`${JSON.stringify({ token, id, tool, args, client })}\n`))
    c.on('data', (d: string) => {
      buf += d
      const nl = buf.indexOf('\n')
      if (nl < 0) return
      clearTimeout(timer)
      c.end()
      try {
        const r = JSON.parse(buf.slice(0, nl)) as BridgeReply
        if (r.ok) resolve(r.text ?? '')
        else reject(new Error(r.error ?? 'Watson couldn’t do that.'))
      } catch {
        reject(new Error('Watson sent an answer that couldn’t be read.'))
      }
    })
    c.on('error', () => {
      clearTimeout(timer)
      reject(new Error('Watson isn’t open, or “Let other AI apps use Watson” is off in its Settings.'))
    })
  })
}

const server = new Server({ name: 'watson', version: process.env.WATSON_VERSION || '0.1.0' }, {
  capabilities: { tools: {} },
  instructions: 'Watson is the user\'s Mac assistant. Use it to read their calendar, reminders and weather, add events or reminders (the user OKs each one on screen), get short notes about them, read their dashboard widgets, or tell them something when you finish.',
})

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: WATSON_MCP_TOOLS.map((t) => ({
    name: t.name,
    description: t.description,
    inputSchema: t.inputSchema,
    annotations: { readOnlyHint: !t.write && t.name !== 'notify' && t.name !== 'open_dashboard', destructiveHint: false, openWorldHint: false },
  })),
}))

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const client = server.getClientVersion()?.name ?? ''
  try {
    const text = await ask(req.params.name, (req.params.arguments ?? {}) as Record<string, unknown>, client)
    return { content: [{ type: 'text' as const, text }] }
  } catch (e) {
    return { content: [{ type: 'text' as const, text: e instanceof Error ? e.message : String(e) }], isError: true }
  }
})

void server.connect(new StdioServerTransport())
