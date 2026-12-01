// Watson's tools for one Claude Code run on the user's Claude plan (stdio MCP server, plain Node, no
// Electron). Started by `claude -p` through --mcp-config with WATSON_PLAN_SOCK and WATSON_PLAN_TOKEN; it
// holds nothing itself: the tool list and every call go to the running Watson over its local socket.
import net from 'node:net'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import type { PlanReply, PlanRequest } from './planSocket'

const sock = process.env.WATSON_PLAN_SOCK ?? ''
const token = process.env.WATSON_PLAN_TOKEN ?? ''
let seq = 0

function ask(req: Omit<PlanRequest, 'token' | 'id'>): Promise<PlanReply> {
  return new Promise((resolve, reject) => {
    const id = ++seq
    const c = net.createConnection(sock)
    let buf = ''
    // A tool may wait for the user's OK on a card.
    const timer = setTimeout(() => {
      c.destroy()
      reject(new Error('Watson didn’t answer in time.'))
    }, 290_000)
    c.setEncoding('utf8')
    c.on('connect', () => c.write(`${JSON.stringify({ ...req, token, id })}\n`))
    c.on('data', (d: string) => {
      buf += d
      const nl = buf.indexOf('\n')
      if (nl < 0) return
      clearTimeout(timer)
      c.end()
      try {
        resolve(JSON.parse(buf.slice(0, nl)) as PlanReply)
      } catch {
        reject(new Error('Watson sent an answer that couldn’t be read.'))
      }
    })
    c.on('error', () => {
      clearTimeout(timer)
      reject(new Error('Watson isn’t reachable.'))
    })
  })
}

const server = new Server({ name: 'watson', version: '1' }, { capabilities: { tools: {} } })

server.setRequestHandler(ListToolsRequestSchema, async () => {
  const r = await ask({ op: 'list' })
  return { tools: (r.tools ?? []).map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema as { type: 'object' } })) }
})

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  try {
    const r = await ask({ op: 'call', tool: req.params.name, args: (req.params.arguments ?? {}) as Record<string, unknown> })
    if (!r.ok) return { content: [{ type: 'text' as const, text: r.error ?? 'That didn’t work.' }], isError: true }
    return { content: r.content ?? [{ type: 'text' as const, text: '' }] }
  } catch (e) {
    return { content: [{ type: 'text' as const, text: e instanceof Error ? e.message : String(e) }], isError: true }
  }
})

void server.connect(new StdioServerTransport())
