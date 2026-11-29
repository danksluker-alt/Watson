// The running Watson's side of its MCP server: a Unix socket in userData (owner-only), opened only while
// "Let other AI apps use Watson" is on, and a random token (rotated each launch, owner-only file) that
// every request must carry. The MCP entry (mcp.ts) forwards tool calls here. Writes go through the host,
// which shows Watson's confirm card. Only states are logged, never arguments or results.
import { app } from 'electron'
import crypto from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { WATSON_MCP_TOOLS } from '@shared/connect'
import { socketPath, TOKEN_FILE, type BridgeReply, type BridgeRequest } from './mcpSocket'

export type BridgeHost = (tool: string, args: Record<string, unknown>, client: string) => Promise<string>

export class McpBridge {
  private server: net.Server | null = null
  private token = ''

  constructor(private host: BridgeHost) {}

  get listening() {
    return Boolean(this.server)
  }

  private dir() {
    return app.getPath('userData')
  }

  start() {
    if (this.server) return
    const dir = this.dir()
    fs.mkdirSync(dir, { recursive: true })
    this.token = crypto.randomBytes(32).toString('hex')
    fs.writeFileSync(path.join(dir, TOKEN_FILE), this.token, { mode: 0o600 })
    const sock = socketPath(dir)
    try {
      fs.unlinkSync(sock)
    } catch {
      /* not there */
    }
    const server = net.createServer((c) => this.serve(c))
    server.on('error', (e) => console.warn('[watson] mcp: socket error:', e.message))
    server.listen(sock, () => {
      try {
        fs.chmodSync(sock, 0o600)
      } catch {
        /* best effort */
      }
      console.log('[watson] mcp: other AI apps can use Watson')
    })
    this.server = server
  }

  stop() {
    if (!this.server) return
    this.server.close()
    this.server = null
    try {
      fs.unlinkSync(socketPath(this.dir()))
      fs.unlinkSync(path.join(this.dir(), TOKEN_FILE))
    } catch {
      /* gone already */
    }
    console.log('[watson] mcp: turned off')
  }

  private serve(c: net.Socket) {
    let buf = ''
    c.setEncoding('utf8')
    c.on('error', () => {})
    c.on('data', (chunk: string) => {
      buf += chunk
      if (buf.length > 200_000) return c.destroy()
      let nl: number
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl)
        buf = buf.slice(nl + 1)
        void this.answer(line).then((r) => {
          if (!c.destroyed) c.write(`${JSON.stringify(r)}\n`)
        })
      }
    })
  }

  private async answer(line: string): Promise<BridgeReply> {
    let req: BridgeRequest
    try {
      req = JSON.parse(line) as BridgeRequest
    } catch {
      return { id: 0, ok: false, error: 'Bad request.' }
    }
    const id = Number(req.id) || 0
    const given = Buffer.from(String(req.token ?? ''))
    const want = Buffer.from(this.token)
    if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) {
      console.warn('[watson] mcp: refused a request with a wrong token')
      return { id, ok: false, error: 'Watson refused the connection. Restart the AI app so it reads Watson’s new key.' }
    }
    if (!WATSON_MCP_TOOLS.some((t) => t.name === req.tool)) return { id, ok: false, error: `Watson has no tool called ${req.tool}.` }
    const client = String(req.client ?? '').trim().slice(0, 40) || 'An AI app'
    try {
      const text = await this.host(req.tool, req.args && typeof req.args === 'object' ? req.args : {}, client)
      console.log(`[watson] mcp: ${req.tool} answered`)
      return { id, ok: true, text }
    } catch (e) {
      console.warn(`[watson] mcp: ${req.tool} failed`)
      return { id, ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  }
}
