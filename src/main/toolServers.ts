// Watson as an MCP client: the user's local stdio MCP servers (Settings → Advanced → Tools from other apps).
// A server is started only when the model asks for it (use_tool_server), and stopped after a few idle
// minutes. Its env values come from the Keychain. Results are text only (images are dropped) and clipped.
// Remote (HTTP/OAuth) servers aren't supported.
import { app } from 'electron'
import os from 'node:os'
import type { Client } from '@modelcontextprotocol/sdk/client/index.js'
import type { ToolHints, ToolServer } from '@shared/connect'
import { needsConfirm } from '@shared/connect'
import { connectData, saveConnect, serverEnv } from './connectStore'

export type RemoteTool = { name: string; description: string; inputSchema: unknown; hints: ToolHints; risky: boolean }

type Live = { client: Client; tools: RemoteTool[]; idle: NodeJS.Timeout | null }

const IDLE_MS = 5 * 60_000
const RESULT_CHARS = 6000

/** Apps opened from the Finder get a bare PATH; npx, node and uvx usually live in these. */
function spawnEnv(s: ToolServer, base: Record<string, string>): Record<string, string> {
  const extra = ['/opt/homebrew/bin', '/usr/local/bin', `${os.homedir()}/.local/bin`, `${os.homedir()}/.cargo/bin`]
  const path = [...(base.PATH ?? '').split(':').filter(Boolean), ...extra.filter((p) => !(base.PATH ?? '').split(':').includes(p))].join(':')
  return { ...base, PATH: path, ...serverEnv(s) }
}

class ToolServers {
  private live = new Map<string, Live>()
  private starting = new Map<string, Promise<Live>>()

  enabled(): ToolServer[] {
    return connectData().toolServers.filter((s) => s.enabled)
  }

  find(name: string): ToolServer | undefined {
    const q = name.trim().toLowerCase()
    const all = this.enabled()
    return all.find((s) => s.id === q || s.name.toLowerCase() === q) ?? all.find((s) => s.name.toLowerCase().includes(q) || s.id.includes(q))
  }

  private async start(s: ToolServer): Promise<Live> {
    const running = this.live.get(s.id)
    if (running) return running
    const pending = this.starting.get(s.id)
    if (pending) return pending
    const p = (async () => {
      // The MCP client library loads only when a tool server is first used (it's slow to load at startup).
      const [{ Client }, { getDefaultEnvironment, StdioClientTransport }] = await Promise.all([import('@modelcontextprotocol/sdk/client/index.js'), import('@modelcontextprotocol/sdk/client/stdio.js')])
      const transport = new StdioClientTransport({ command: s.command, args: s.args, env: spawnEnv(s, getDefaultEnvironment()), stderr: 'ignore', cwd: os.homedir() })
      const client = new Client({ name: 'watson', version: app.getVersion() })
      try {
        await withTimeout(client.connect(transport), 30_000, `${s.name} didn’t start. Check its command in Settings → Advanced → Tools from other apps.`)
        const listed = await withTimeout(client.listTools(), 20_000, `${s.name} didn’t list its tools.`)
        const tools: RemoteTool[] = listed.tools.map((t) => {
          const hints: ToolHints = { readOnlyHint: t.annotations?.readOnlyHint, destructiveHint: t.annotations?.destructiveHint }
          return { name: t.name, description: t.description ?? '', inputSchema: t.inputSchema, hints, risky: needsConfirm(t.name, t.description ?? '', hints) }
        })
        const live: Live = { client, tools, idle: null }
        transport.onclose = () => {
          if (live.idle) clearTimeout(live.idle)
          live.idle = null
          if (this.live.get(s.id) === live) this.live.delete(s.id)
        }
        this.live.set(s.id, live)
        saveConnect({ toolCounts: { ...connectData().toolCounts, [s.id]: tools.length } })
        console.log(`[watson] tool server started: ${tools.length} tools`)
        return live
      } catch (e) {
        void client.close().catch(() => {})
        console.warn('[watson] tool server failed to start')
        throw e instanceof Error && /didn’t/.test(e.message) ? e : new Error(`${s.name} couldn’t start: ${e instanceof Error ? e.message.slice(0, 160) : e}`)
      }
    })()
    this.starting.set(s.id, p)
    try {
      return await p
    } finally {
      this.starting.delete(s.id)
    }
  }

  private touch(id: string, l: Live) {
    if (l.idle) clearTimeout(l.idle)
    // Only this instance: a server that crashed and was started again keeps its own timer.
    l.idle = setTimeout(() => {
      if (this.live.get(id) === l) void this.stop(id)
    }, IDLE_MS)
  }

  async tools(s: ToolServer): Promise<RemoteTool[]> {
    const l = await this.start(s)
    this.touch(s.id, l)
    return l.tools
  }

  async call(s: ToolServer, tool: string, args: Record<string, unknown>): Promise<string> {
    const l = await this.start(s)
    this.touch(s.id, l)
    const res = await withTimeout(l.client.callTool({ name: tool, arguments: args }), 120_000, `${s.name} took too long to answer.`).finally(() => this.touch(s.id, l))
    const parts = Array.isArray(res.content) ? (res.content as { type: string; text?: string; resource?: { text?: string } }[]) : []
    const text = parts
      .map((p) => (p.type === 'text' ? (p.text ?? '') : p.type === 'resource' && p.resource?.text ? p.resource.text : p.type === 'image' ? '[an image, not shown]' : ''))
      .filter(Boolean)
      .join('\n')
      .trim()
    const out = text.length > RESULT_CHARS ? `${text.slice(0, RESULT_CHARS)}\n[…cut]` : text || '(no text in the result)'
    if (res.isError) throw new Error(`${s.name}: ${out.slice(0, 400)}`)
    return out
  }

  async stop(id: string) {
    const l = this.live.get(id)
    if (!l) return
    this.live.delete(id)
    if (l.idle) clearTimeout(l.idle)
    await l.client.close().catch(() => {})
  }

  stopAll() {
    for (const id of [...this.live.keys()]) void this.stop(id)
  }
}

function withTimeout<T>(p: Promise<T>, ms: number, message: string): Promise<T> {
  let t: NodeJS.Timeout
  return Promise.race([p, new Promise<T>((_, reject) => (t = setTimeout(() => reject(new Error(message)), ms)))]).finally(() => clearTimeout(t))
}

export const toolServers = new ToolServers()
