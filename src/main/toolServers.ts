// Watson as an MCP client: the user's connections (dashboard → AI agents → Connections). A server is a command on
// this Mac (stdio) or a web address (Streamable HTTP, falling back to the older SSE), signed in with nothing, a key
// (Keychain) or the service's own sign-in page (mcpAuth.ts). It is started only when the model asks for it
// (use_tool_server), and stopped after a few idle minutes. Env values and tokens come from the Keychain. Results are
// text only (images are dropped) and clipped. A server may ask the user something mid-call (MCP elicitation): that
// goes to `onElicit`, which shows a card.
import { app, shell } from 'electron'
import os from 'node:os'
import type { Client } from '@modelcontextprotocol/sdk/client/index.js'
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js'
import type { ToolHints, ToolServer } from '@shared/connect'
import { needsConfirm } from '@shared/connect'
import { accountFrom, isWhoAmI, toolDigest } from '@shared/connections'
import { connectData, saveConnect, serverEnv, serverSecret, TOKEN } from './connectStore'
import { NeedsSignIn, waitForCode, WatsonOAuth } from './mcpAuth'

export type RemoteTool = { name: string; description: string; inputSchema: unknown; hints: ToolHints; risky: boolean }

/** What a server asked (MCP elicitation params) and what the user answered. */
export type ElicitParams = { mode?: 'form' | 'url'; message: string; requestedSchema?: unknown; url?: string; elicitationId?: string }
export type ElicitAnswer = { action: 'accept' | 'decline' | 'cancel'; content?: Record<string, string | number | boolean> }

type Live = { client: Client; tools: RemoteTool[]; idle: NodeJS.Timeout | null }

const IDLE_MS = 5 * 60_000
const RESULT_CHARS = 6000

/** Apps opened from the Finder get a bare PATH; npx, node and uvx usually live in these. */
function spawnEnv(s: ToolServer, base: Record<string, string>): Record<string, string> {
  const extra = ['/opt/homebrew/bin', '/usr/local/bin', `${os.homedir()}/.local/bin`, `${os.homedir()}/.cargo/bin`]
  const path = [...(base.PATH ?? '').split(':').filter(Boolean), ...extra.filter((p) => !(base.PATH ?? '').split(':').includes(p))].join(':')
  return { ...base, PATH: path, ...serverEnv(s) }
}

/** Tests (WATSON_FAKE_OS) never open the real browser: what would have opened is kept for the e2e. */
export const opened: string[] = []
const openPage = (url: string) => (process.env.WATSON_FAKE_OS ? void opened.push(url) : void shell.openExternal(url))

class ToolServers {
  private live = new Map<string, Live>()
  private starting = new Map<string, Promise<Live>>()
  /** Set by connect.ts: shows a server's question to the user and resolves with their answer. */
  onElicit: (s: ToolServer, p: ElicitParams) => Promise<ElicitAnswer> = async () => ({ action: 'decline' })

  enabled(): ToolServer[] {
    return connectData().toolServers.filter((s) => s.enabled)
  }

  find(name: string): ToolServer | undefined {
    const q = name.trim().toLowerCase()
    const all = this.enabled()
    return all.find((s) => s.id === q || s.name.toLowerCase() === q) ?? all.find((s) => s.name.toLowerCase().includes(q) || s.id.includes(q))
  }

  private async client(s: ToolServer): Promise<Client> {
    const [{ Client }, { ElicitRequestSchema }] = await Promise.all([import('@modelcontextprotocol/sdk/client/index.js'), import('@modelcontextprotocol/sdk/types.js')])
    const client = new Client({ name: 'watson', version: app.getVersion() }, { capabilities: { elicitation: { form: {}, url: {} } } })
    client.setRequestHandler(ElicitRequestSchema, async (req) => {
      const p = req.params as ElicitParams
      console.log(`[watson] a tool server asked the user something (${p.mode ?? 'form'})`)
      return (await this.onElicit(s, p)) as never
    })
    return client
  }

  /** The transports to try for a server: its command, or its web address (Streamable HTTP, then SSE). */
  private async transports(s: ToolServer, auth: WatsonOAuth | undefined): Promise<(() => Transport)[]> {
    if (!s.url) {
      const { getDefaultEnvironment, StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js')
      return [() => new StdioClientTransport({ command: s.command, args: s.args, env: spawnEnv(s, getDefaultEnvironment()), stderr: 'ignore', cwd: os.homedir() })]
    }
    const [{ StreamableHTTPClientTransport }, { SSEClientTransport }] = await Promise.all([
      import('@modelcontextprotocol/sdk/client/streamableHttp.js'),
      import('@modelcontextprotocol/sdk/client/sse.js'),
    ])
    const token = s.auth === 'token' ? serverSecret(s.id, TOKEN) : null
    const opts = { ...(auth ? { authProvider: auth } : {}), ...(token ? { requestInit: { headers: { Authorization: `Bearer ${token}` } } } : {}) }
    const url = new URL(s.url)
    return [() => new StreamableHTTPClientTransport(url, opts), () => new SSEClientTransport(url, opts)]
  }

  private async start(s: ToolServer): Promise<Live> {
    const running = this.live.get(s.id)
    if (running) return running
    const pending = this.starting.get(s.id)
    if (pending) return pending
    const p = (async () => {
      if (s.auth === 'token' && !serverSecret(s.id, TOKEN)) throw new Error(`${s.name} needs its key. Open the dashboard’s Connections and add it.`)
      const auth = s.url && s.auth === 'oauth' ? new WatsonOAuth(s, null) : undefined
      const makers = await this.transports(s, auth)
      let last: unknown
      for (const make of makers) {
        const transport = make()
        const client = await this.client(s)
        try {
          await withTimeout(client.connect(transport), 30_000, `${s.name} didn’t start. Check it in Connections.`)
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
          const d = connectData()
          saveConnect({ toolCounts: { ...d.toolCounts, [s.id]: tools.length }, toolDigests: { ...d.toolDigests, [s.id]: toolDigest(tools, 1800) } })
          console.log(`[watson] tool server started: ${tools.length} tools`)
          return live
        } catch (e) {
          last = e
          void client.close().catch(() => {})
          // Signed out, or a key the server refused: no point trying the older transport.
          if (e instanceof NeedsSignIn || /\b401\b|unauthori[sz]ed/i.test(String(e instanceof Error ? e.message : e))) break
        }
      }
      console.warn('[watson] tool server failed to start')
      const e = last
      if (e instanceof NeedsSignIn) throw e
      const msg = e instanceof Error ? e.message : String(e)
      if (/\b401\b|unauthori[sz]ed/i.test(msg)) throw s.auth === 'oauth' ? new NeedsSignIn(s.name) : new Error(`${s.name} refused the key. Add a new one in Connections.`)
      throw e instanceof Error && /didn’t/.test(msg) ? e : new Error(`${s.name} couldn’t start: ${msg.slice(0, 160)}`)
    })()
    this.starting.set(s.id, p)
    try {
      return await p
    } finally {
      this.starting.delete(s.id)
    }
  }

  /**
   * Sign in to a web server: the service's page opens in the browser; once the user allows it, the browser comes back
   * to Watson's local callback, the code is traded for tokens (saved in the Keychain) and the server starts. Then the
   * account is read once from a whoami-style tool, if it has one.
   */
  async signIn(s: ToolServer): Promise<{ tools: number; noAuth: boolean; account?: string }> {
    if (!s.url) throw new Error('Only web connections have a sign-in.')
    await this.stop(s.id)
    const auth = new WatsonOAuth(s, openPage)
    const wait = waitForCode(auth, s.name)
    await wait.ready
    const { StreamableHTTPClientTransport } = await import('@modelcontextprotocol/sdk/client/streamableHttp.js')
    const { UnauthorizedError } = await import('@modelcontextprotocol/sdk/client/auth.js')
    const transport = new StreamableHTTPClientTransport(new URL(s.url), { authProvider: auth })
    const client = await this.client(s)
    let needed = true
    try {
      await client.connect(transport)
      // It let Watson in without a sign-in: nothing to wait for.
      needed = false
      wait.cancel()
    } catch (e) {
      if (!(e instanceof UnauthorizedError)) {
        wait.cancel()
        throw new Error(`${s.name} couldn’t start its sign-in: ${e instanceof Error ? e.message.slice(0, 160) : e}`)
      }
      await transport.finishAuth(await wait.code)
    } finally {
      void client.close().catch(() => {})
    }
    console.log(`[watson] ${needed ? 'signed in to' : 'no sign-in needed for'} a tool server`)
    const tools = await this.tools(s)
    const account = await this.whoAmI(s, tools)
    return { tools: tools.length, noAuth: !needed, ...(account ? { account } : {}) }
  }

  /** Who's signed in, from a read-only whoami-style tool (no model call). */
  async whoAmI(s: ToolServer, tools?: RemoteTool[]): Promise<string | undefined> {
    const list = tools ?? (await this.tools(s))
    const who = list.find(isWhoAmI)
    if (!who) return undefined
    try {
      return accountFrom(await this.call(s, who.name, {}))
    } catch {
      return undefined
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
    // A call can wait on the user (a server's question card), so it gets longer than a plain answer would need.
    const res = await withTimeout(l.client.callTool({ name: tool, arguments: args }, undefined, { timeout: 6 * 60_000 }), 6 * 60_000, `${s.name} took too long to answer.`).finally(() =>
      this.touch(s.id, l),
    )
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

  isRunning(id: string) {
    return this.live.has(id)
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
