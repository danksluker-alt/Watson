// Work for an AI that runs out of sight: nothing comes to the front, nothing is typed into an app or a browser you may be
// using. The AI you picked answers through its own command-line tool when it's installed (Claude Code `claude -p`,
// OpenAI's `codex exec`, Google's `gemini -p`), in an empty temporary folder with no tools; otherwise Watson's own
// model writes it. Used for recording notes; the text goes in on stdin and the answer comes back as text.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { claudeBin, env as cliEnv } from './claudePlan'
import { getSecret } from './settings'
import { pickGrokModel } from '@shared/agentApi'

export type BackgroundResult = { text: string; by: string; how: 'cli' | 'watson' }

const TIMEOUT_MS = 5 * 60_000

/** A command-line tool on this Mac: the usual install places (Homebrew, npm, ~/.local), never a guess beyond them. */
export function findBin(name: string): string | null {
  const home = os.homedir()
  const dirs = [path.join(home, '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin', path.join(home, '.npm-global/bin'), path.join(home, '.bun/bin'), path.join(home, '.volta/bin')]
  // nvm keeps each Node version's global tools apart: the newest one wins.
  try {
    const nvm = path.join(home, '.nvm/versions/node')
    const num = (v: string) =>
      v
        .replace(/^v/, '')
        .split('.')
        .map((x) => parseInt(x, 10) || 0)
    const newer = (a: string, b: string) => {
      const [x, y] = [num(a), num(b)]
      for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return (y[i] ?? 0) - (x[i] ?? 0)
      return 0
    }
    // By version number (v22 before v9), not as text.
    for (const v of fs.readdirSync(nvm).sort(newer)) dirs.push(path.join(nvm, v, 'bin'))
  } catch {
    /* no nvm */
  }
  for (const d of dirs) {
    const p = path.join(d, name)
    try {
      fs.accessSync(p, fs.constants.X_OK)
      return p
    } catch {
      /* not here */
    }
  }
  return null
}

type Cli = { name: string; bin: string; args: (prompt: string, out: string) => string[]; promptOnStdin: boolean; readOut: boolean }

/** The command-line tool for an AI (by its agent id), if it's installed. Tests use none unless WATSON_BG_CLI is set. */
export function cliFor(agentId: string): Cli | null {
  if (process.env.WATSON_FAKE_OS && !process.env.WATSON_BG_CLI) return null
  const id = agentId.replace(/-(web|duet)$/, '')
  if (id === 'claude') {
    const bin = claudeBin()
    // The whole prompt goes on stdin (one starting with "-" would otherwise be read as a flag).
    return bin
      ? {
          name: 'Claude Code',
          bin,
          args: () => [
            '-p',
            '--output-format',
            'text',
            '--setting-sources',
            '',
            '--tools',
            '',
            '--no-session-persistence',
            '--disable-slash-commands',
            '--strict-mcp-config',
            '--mcp-config',
            '{"mcpServers":{}}',
          ],
          promptOnStdin: true,
          readOut: false,
        }
      : null
  }
  if (id === 'chatgpt') {
    const bin = findBin('codex')
    // `codex exec -` reads the prompt from stdin; only its last message is written to the file.
    return bin ? { name: 'Codex', bin, args: (_p, out) => ['exec', '--skip-git-repo-check', '--sandbox', 'read-only', '--output-last-message', out, '-'], promptOnStdin: true, readOut: true } : null
  }
  if (id === 'gemini') {
    const bin = findBin('gemini')
    // Gemini CLI adds what comes on stdin to its -p prompt: a short fixed lead, the request itself on stdin.
    return bin ? { name: 'Gemini CLI', bin, args: () => ['-p', 'Do what the text below asks. Answer with the result only.'], promptOnStdin: true, readOut: false } : null
  }
  return null
}

/**
 * Runs one CLI with the text on stdin; its answer, or an error with the tool's own words (clipped). It runs in its own
 * process group, so a timeout or Stop ends it and anything it started (Gemini CLI and npm's Codex start a second
 * process that would keep the pipes open), first politely, then for sure; it always settles.
 */
function runCli(cli: Cli, prompt: string, input: string, signal?: AbortSignal): Promise<string> {
  if (signal?.aborted) return Promise.reject(new Error('Stopped.'))
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'watson-bg-'))
  const out = path.join(cwd, 'answer.md')
  // Scripts installed with npm, nvm, Volta or Bun start with "#!/usr/bin/env node": their own folder (where node is) first.
  const env = cliEnv()
  env.PATH = [path.dirname(cli.bin), env.PATH ?? ''].join(':')
  return new Promise<string>((resolve, reject) => {
    let settled = false
    let stdout = ''
    let stderr = ''
    let killTimer: ReturnType<typeof setTimeout> | undefined
    const child = spawn(cli.bin, cli.args(prompt, out), { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], detached: true })
    const killAll = (sig: NodeJS.Signals) => {
      try {
        if (child.pid) process.kill(-child.pid, sig)
      } catch {
        /* already gone */
      }
    }
    const stop = () => {
      killAll('SIGTERM')
      killTimer = setTimeout(() => killAll('SIGKILL'), 5000)
    }
    const timer = setTimeout(stop, TIMEOUT_MS)
    signal?.addEventListener('abort', stop)
    const finish = (code: number | null, err?: Error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', stop)
      let text = stdout
      if (cli.readOut)
        try {
          text = fs.readFileSync(out, 'utf8')
        } catch {
          /* fall back to stdout */
        }
      fs.rmSync(cwd, { recursive: true, force: true })
      // Anything it left running goes too.
      killAll('SIGKILL')
      if (killTimer) clearTimeout(killTimer)
      if (signal?.aborted) return reject(new Error('Stopped.'))
      if (err) return reject(err)
      if (code === 0 && text.trim()) return resolve(text.trim())
      reject(new Error(`${cli.name} didn’t answer (${(stderr.trim().split('\n').pop() || `exit ${code}`).slice(0, 160)})`))
    }
    child.stdout.on('data', (d: Buffer) => (stdout += d.toString('utf8')))
    child.stderr.on('data', (d: Buffer) => (stderr = (stderr + d.toString('utf8')).slice(-4000)))
    child.on('error', (e) => finish(null, e))
    // Settles on exit (a grandchild may hold the pipes open forever), after a short moment for the last output.
    child.on('exit', (code) => setTimeout(() => finish(code), 300))
    child.on('close', (code) => finish(code))
    child.stdin.on('error', () => {})
    child.stdin.end(cli.promptOnStdin ? (input ? `${prompt}\n\n${input}` : prompt) : input)
  })
}

// ---------------- An AI's own API (no app, no browser, no command-line tool) ----------------

/** Grok through xAI's API with the user's key (Settings → AI apps → Grok in the background). Tests: WATSON_XAI_URL. */
const XAI = process.env.WATSON_XAI_URL ?? 'https://api.x.ai'
let grokModel: { id: string; at: number } | null = null

type Api = { name: string; ask: (prompt: string, input: string, signal?: AbortSignal) => Promise<string> }

export function apiFor(agentId: string): Api | null {
  const id = agentId.replace(/-(web|duet)$/, '')
  if (id !== 'grok') return null
  if (process.env.WATSON_FAKE_OS && !process.env.WATSON_XAI_URL) return null
  const key = getSecret('xai')
  if (!key) return null
  return { name: 'Grok (xAI API)', ask: (prompt, input, signal) => askGrok(key, input ? `${prompt}\n\n${input}` : prompt, signal) }
}

async function askGrok(key: string, text: string, signal?: AbortSignal): Promise<string> {
  const headers = { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }
  const timeout = AbortSignal.timeout(TIMEOUT_MS)
  const stop = signal ? AbortSignal.any([signal, timeout]) : timeout
  // The newest Grok chat model this key can use (read once a day); a fixed name would go stale.
  if (!grokModel || Date.now() - grokModel.at > 24 * 3600_000) {
    const r = await fetch(`${XAI}/v1/models`, { headers, signal: stop }).catch(() => null)
    const ids = r?.ok ? (((await r.json()) as { data?: { id?: string }[] }).data ?? []).map((m) => m.id ?? '') : []
    // Only a real list is kept for the day; a failed read tries again next time.
    if (r?.ok) grokModel = { id: pickGrokModel(ids), at: Date.now() }
  }
  let res: Response
  try {
    res = await fetch(`${XAI}/v1/chat/completions`, {
      method: 'POST',
      headers,
      signal: stop,
      body: JSON.stringify({
        model: grokModel?.id ?? pickGrokModel([]),
        messages: [
          { role: 'system', content: 'You are answering a request passed on by Watson, the user’s assistant. Answer it directly and completely; no preamble.' },
          { role: 'user', content: text },
        ],
      }),
    })
  } catch (e) {
    if (signal?.aborted) throw new Error('Stopped.')
    throw new Error(timeout.aborted ? 'Grok took too long.' : `Couldn’t reach xAI (${e instanceof Error ? e.message : e}).`)
  }
  if (res.status === 401 || res.status === 403) throw new Error('xAI refused the key: check it in Settings → AI apps → Grok.')
  if (!res.ok) throw new Error(`xAI answered ${res.status}.`)
  const j = (await res.json()) as { choices?: { message?: { content?: string } }[] }
  const out = j.choices?.[0]?.message?.content?.trim()
  if (!out) throw new Error('Grok sent back an empty answer.')
  return out
}

/** Whether an AI can be asked in the background here (its command-line tool, or its API with a saved key). */
export const answersInBackground = (agentId: string) => Boolean(cliFor(agentId) || apiFor(agentId))

/**
 * The prompt and the text, answered in the background by the AI picked (its command-line tool) or, when that isn't
 * installed or fails, by Watson's own model (`fallback`). Says who wrote it.
 */
export async function answerInBackground(o: {
  agentId: string
  agentName: string
  prompt: string
  input: string
  fallback: (prompt: string, input: string) => Promise<string>
  signal?: AbortSignal
}): Promise<BackgroundResult> {
  const cli = cliFor(o.agentId)
  if (cli) {
    try {
      const text = await runCli(cli, o.prompt, o.input, o.signal)
      console.log(`[watson] background answer by ${cli.name}`)
      return { text, by: o.agentName, how: 'cli' }
    } catch (e) {
      if (o.signal?.aborted) throw e
      console.warn(`[watson] ${cli.name} failed in the background; Watson writes it instead`)
    }
  }
  const api = cli ? null : apiFor(o.agentId)
  if (api) {
    try {
      const text = await api.ask(o.prompt, o.input, o.signal)
      console.log(`[watson] background answer by ${api.name}`)
      return { text, by: o.agentName, how: 'cli' }
    } catch (e) {
      if (o.signal?.aborted) throw e
      console.warn(`[watson] ${api.name} failed in the background; Watson writes it instead`)
    }
  }
  const text = await o.fallback(o.prompt, o.input)
  if (!text.trim()) throw new Error('The notes came back empty.')
  return { text: text.trim(), by: 'Watson', how: 'watson' }
}

/** A hand-off answered by the AI's own command-line tool or API (no app, no browser), or null when it has neither here. */
export async function askAgentCli(agentId: string, prompt: string, signal?: AbortSignal): Promise<{ text: string; via: string } | null> {
  const cli = cliFor(agentId)
  if (cli) return { text: await runCli(cli, prompt, '', signal), via: cli.name }
  // No command-line tool, but its API with the user's key (Grok): still in the background.
  const api = apiFor(agentId)
  if (api) return { text: await api.ask(prompt, '', signal), via: api.name }
  return null
}
