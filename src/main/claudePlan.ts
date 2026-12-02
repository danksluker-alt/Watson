// Watson's model calls on the user's own Claude plan, through Claude Code (`claude -p`), instead of a paid
// API key. Each call is one Claude Code run in an empty folder (no CLAUDE.md, no settings, no session
// saved, no built-in tools). Watson's own tools reach it as an MCP server (planTools.ts) that calls back
// into the running Watson over a local, owner-only socket with a per-run token, so the same tool code,
// confirm cards and outcome checks run as with the API.
// Pattern (flags, empty folder, limit/sign-in errors) after Coucou's brain/src/digest.ts and CLIRelay (MIT).
import { app } from 'electron'
import { spawn, execFile } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { recordPlanRun } from './usage'
import { planSocketPath, type PlanContent, type PlanReply, type PlanRequest, type PlanToolDef } from './planSocket'

export class PlanError extends Error {
  constructor(
    message: string,
    readonly kind: 'missing' | 'signin' | 'limit' | 'failed',
  ) {
    super(message)
  }
}

/** Where Claude Code is: WATSON_CLAUDE_BIN (tests), else its usual install places. */
export function claudeBin(): string | null {
  const home = os.homedir()
  const list = [process.env.WATSON_CLAUDE_BIN, path.join(home, '.local/bin/claude'), path.join(home, '.claude/local/claude'), '/opt/homebrew/bin/claude', '/usr/local/bin/claude'].filter(Boolean) as string[]
  return list.find((p) => fs.existsSync(p)) ?? null
}

/** Claude Code's environment: a PATH it can work with, and never an API key (it would bill that instead of the plan). */
export function env(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const e: NodeJS.ProcessEnv = { ...process.env, ...extra }
  for (const k of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ELECTRON_RUN_AS_NODE']) delete e[k]
  if (!process.env.WATSON_CLAUDE_BIN) delete e.ANTHROPIC_BASE_URL
  e.PATH = [path.join(os.homedir(), '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', e.PATH ?? ''].join(':')
  e.MAX_THINKING_TOKENS = '0'
  e.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = '1'
  return e
}

export async function planStatus(): Promise<{ installed: boolean; signedIn: boolean }> {
  const bin = claudeBin()
  if (!bin) return { installed: false, signedIn: false }
  return new Promise((resolve) => {
    execFile(bin, ['auth', 'status'], { env: env(), timeout: 15_000 }, (_err, out) => {
      let signedIn = false
      try {
        signedIn = Boolean((JSON.parse(String(out)) as { loggedIn?: boolean }).loggedIn)
      } catch {
        signedIn = /logged in/i.test(String(out)) && !/not logged in/i.test(String(out))
      }
      resolve({ installed: true, signedIn })
    })
  })
}

/** Opens Claude's sign-in page in the browser (Claude Code's own flow); no Terminal needed. */
export function planSignIn(): boolean {
  const bin = claudeBin()
  if (!bin) return false
  const p = spawn(bin, ['auth', 'login', '--claudeai'], { env: env(), detached: true, stdio: 'ignore' })
  p.unref()
  return true
}

// ---------------- The tool socket ----------------

type RunTools = { tools: PlanToolDef[]; call: (name: string, args: Record<string, unknown>) => Promise<PlanContent[]> }
const runs = new Map<string, RunTools>()
let server: net.Server | null = null
let sockPath = ''

function startSocket(): string {
  if (server) return sockPath
  const dir = app.getPath('userData')
  fs.mkdirSync(dir, { recursive: true })
  sockPath = planSocketPath(dir)
  try {
    fs.unlinkSync(sockPath)
  } catch {
    /* not there */
  }
  server = net.createServer((c) => {
    let buf = ''
    c.setEncoding('utf8')
    c.on('error', () => {})
    c.on('data', (chunk: string) => {
      buf += chunk
      if (buf.length > 500_000) return c.destroy()
      let nl: number
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl)
        buf = buf.slice(nl + 1)
        void answer(line).then((r) => {
          if (!c.destroyed) c.write(`${JSON.stringify(r)}\n`)
        })
      }
    })
  })
  server.on('error', (e) => console.warn('[watson] plan: socket error:', e.message))
  server.listen(sockPath, () => {
    try {
      fs.chmodSync(sockPath, 0o600)
    } catch {
      /* best effort */
    }
  })
  return sockPath
}

async function answer(line: string): Promise<PlanReply> {
  let req: PlanRequest
  try {
    req = JSON.parse(line) as PlanRequest
  } catch {
    return { id: 0, ok: false, error: 'Bad request.' }
  }
  const id = Number(req.id) || 0
  const run = runs.get(String(req.token ?? ''))
  if (!run) return { id, ok: false, error: 'This run has ended.' }
  if (req.op === 'list') return { id, ok: true, tools: run.tools }
  const name = String(req.tool ?? '')
  if (!run.tools.some((t) => t.name === name)) return { id, ok: false, error: `No tool called ${name}.` }
  try {
    return { id, ok: true, content: await run.call(name, req.args && typeof req.args === 'object' ? req.args : {}) }
  } catch (e) {
    return { id, ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

// ---------------- One run ----------------

export type PlanRunOpts = {
  model: string
  system: string
  prompt: string
  tools?: PlanToolDef[]
  /** Runs a tool call (the user may be asked first). Its result goes back to Claude. */
  onTool?: (name: string, args: Record<string, unknown>) => Promise<PlanContent[]>
  onText?: (delta: string) => void
  /** A new assistant message starts (after tool results). */
  onRound?: () => void
  signal?: AbortSignal
  webSearch?: boolean
  maxTurns?: number
}

export type PlanResult = { text: string; rounds: string[]; calls: { name: string; input: Record<string, unknown> }[] }

const LIMIT = /usage limit|rate limit|limit reached|out of (extra )?usage|5-hour limit|weekly limit/i
const SIGNIN = /not logged in|please run \/login|invalid api key|oauth|authenticat|sign in/i

export async function planRun(o: PlanRunOpts): Promise<PlanResult> {
  const bin = claudeBin()
  if (!bin) throw new PlanError('Claude Code isn’t installed, so Watson can’t use your Claude plan. Install it from claude.com/code, or add an API key in Settings.', 'missing')
  const token = crypto.randomBytes(24).toString('hex')
  const tools = o.tools ?? []
  const mcp = tools.length
    ? {
        mcpServers: {
          watson: {
            command: process.execPath,
            args: [path.join(app.getAppPath(), 'out', 'main', 'planTools.js')],
            env: { ELECTRON_RUN_AS_NODE: '1', WATSON_PLAN_SOCK: startSocket(), WATSON_PLAN_TOKEN: token },
          },
        },
      }
    : { mcpServers: {} }
  if (tools.length) runs.set(token, { tools, call: (n, a) => (o.onTool ? o.onTool(n, a) : Promise.resolve([{ type: 'text', text: 'Shown.' }])) })
  const builtIn = o.webSearch ? 'WebSearch' : ''
  const args = [
    '-p',
    '--output-format', 'stream-json',
    '--verbose',
    '--include-partial-messages',
    '--model', o.model,
    '--system-prompt', o.system,
    '--setting-sources', '',
    '--no-session-persistence',
    '--disable-slash-commands',
    '--strict-mcp-config',
    '--mcp-config', JSON.stringify(mcp),
    '--tools', builtIn,
    '--allowedTools', ['mcp__watson', builtIn].filter(Boolean).join(','),
    '--max-turns', String(o.maxTurns ?? 8),
  ]
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'watson-plan-'))
  const started = Date.now()
  try {
    return await new Promise<PlanResult>((resolve, reject) => {
      const child = spawn(bin, args, { cwd, env: env(), stdio: ['pipe', 'pipe', 'pipe'] })
      const rounds: string[] = []
      const calls: PlanResult['calls'] = []
      let buf = ''
      let err = ''
      let done = false
      const finish = (f: () => void) => {
        if (done) return
        done = true
        f()
      }
      const abort = () => {
        child.kill('SIGTERM')
        finish(() => reject(o.signal?.reason instanceof Error ? o.signal.reason : new DOMException('Aborted', 'AbortError')))
      }
      if (o.signal?.aborted) return abort()
      o.signal?.addEventListener('abort', abort, { once: true })
      // Never hang a turn: a run that takes this long is stopped (a card waiting for the user counts too).
      const limit = setTimeout(() => {
        child.kill('SIGTERM')
        finish(() => reject(new PlanError('Claude Code took too long to answer.', 'failed')))
      }, 300_000)
      child.on('close', () => clearTimeout(limit))
      child.stdout.setEncoding('utf8')
      child.stdout.on('data', (d: string) => {
        buf += d
        let nl: number
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim()
          buf = buf.slice(nl + 1)
          if (!line) continue
          let ev: { type?: string; subtype?: string; is_error?: boolean; result?: string; event?: { type?: string; delta?: { type?: string; text?: string } }; message?: { content?: { type: string; text?: string; name?: string; input?: Record<string, unknown> }[] } }
          try {
            ev = JSON.parse(line)
          } catch {
            continue
          }
          if (ev.type === 'stream_event') {
            if (ev.event?.type === 'message_start') {
              rounds.push('')
              o.onRound?.()
            } else if (ev.event?.type === 'content_block_delta' && ev.event.delta?.type === 'text_delta' && ev.event.delta.text) {
              if (!rounds.length) rounds.push('')
              rounds[rounds.length - 1] += ev.event.delta.text
              o.onText?.(ev.event.delta.text)
            }
          } else if (ev.type === 'assistant') {
            for (const b of ev.message?.content ?? []) if (b.type === 'tool_use' && b.name) calls.push({ name: b.name.replace(/^mcp__watson__/, ''), input: b.input ?? {} })
          } else if (ev.type === 'result') {
            const text = String(ev.result ?? '')
            if (ev.is_error) {
              const kind = SIGNIN.test(text) ? 'signin' : LIMIT.test(text) ? 'limit' : 'failed'
              const msg = kind === 'signin' ? 'Watson needs you to sign in to Claude once (Settings → Use my Claude plan → Sign in).' : kind === 'limit' ? 'Your Claude plan has hit its usage limit for now.' : `Claude Code: ${text.slice(0, 200)}`
              finish(() => reject(new PlanError(msg, kind)))
            } else {
              recordPlanRun()
              finish(() => resolve({ text: text.trim() || rounds.join(' ').trim(), rounds, calls }))
            }
          }
        }
      })
      child.stderr.setEncoding('utf8')
      child.stderr.on('data', (d: string) => {
        if (err.length < 4000) err += d
      })
      child.on('error', (e) => finish(() => reject(new PlanError(`Claude Code didn’t start: ${e.message}`, 'failed'))))
      child.on('close', (code) => {
        o.signal?.removeEventListener('abort', abort)
        const text = err.trim()
        finish(() => reject(new PlanError(SIGNIN.test(text) ? 'Watson needs you to sign in to Claude once (Settings → Use my Claude plan → Sign in).' : LIMIT.test(text) ? 'Your Claude plan has hit its usage limit for now.' : `Claude Code stopped (${code ?? 'killed'}).`, SIGNIN.test(text) ? 'signin' : LIMIT.test(text) ? 'limit' : 'failed')))
      })
      child.stdin.end(o.prompt)
    })
  } finally {
    runs.delete(token)
    fs.rm(cwd, { recursive: true, force: true }, () => {})
    console.log(`[watson] plan: ${o.model.includes('sonnet') ? 'Sonnet' : 'Haiku'} run in ${((Date.now() - started) / 1000).toFixed(1)} s`)
  }
}
