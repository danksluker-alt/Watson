// Work for an AI that runs out of sight: nothing comes to the front, nothing is typed into an app or a browser you may be
// using. The AI you picked answers through its own command-line tool when it's installed (Claude Code `claude -p`,
// OpenAI's `codex exec`, Google's `gemini -p`), in an empty temporary folder with no tools; otherwise Watson's own
// model writes it. Used for recording notes; the text goes in on stdin and the answer comes back as text.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { claudeBin, env as cliEnv } from './claudePlan'

export type BackgroundResult = { text: string; by: string; how: 'cli' | 'watson' }

const TIMEOUT_MS = 5 * 60_000

/** A command-line tool on this Mac: the usual install places (Homebrew, npm, ~/.local), never a guess beyond them. */
export function findBin(name: string): string | null {
  const home = os.homedir()
  const dirs = [path.join(home, '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin', path.join(home, '.npm-global/bin'), path.join(home, '.bun/bin'), path.join(home, '.volta/bin')]
  // nvm keeps each Node version's global tools apart: the newest one wins.
  try {
    const nvm = path.join(home, '.nvm/versions/node')
    for (const v of fs.readdirSync(nvm).sort().reverse()) dirs.push(path.join(nvm, v, 'bin'))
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
    return bin
      ? {
          name: 'Claude Code',
          bin,
          args: (prompt) => [
            '-p',
            prompt,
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
          promptOnStdin: false,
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
    return bin ? { name: 'Gemini CLI', bin, args: (prompt) => ['-p', prompt], promptOnStdin: false, readOut: false } : null
  }
  return null
}

/** Runs one CLI with the text on stdin; its answer, or an error with the tool's own words (clipped). */
function runCli(cli: Cli, prompt: string, input: string, signal?: AbortSignal): Promise<string> {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'watson-bg-'))
  const out = path.join(cwd, 'answer.md')
  return new Promise<string>((resolve, reject) => {
    const child = spawn(cli.bin, cli.args(prompt, out), { cwd, env: cliEnv(), stdio: ['pipe', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => child.kill('SIGTERM'), TIMEOUT_MS)
    const stop = () => child.kill('SIGTERM')
    signal?.addEventListener('abort', stop)
    child.stdout.on('data', (d: Buffer) => (stdout += d.toString('utf8')))
    child.stderr.on('data', (d: Buffer) => (stderr = (stderr + d.toString('utf8')).slice(-4000)))
    child.on('error', (e) => reject(e))
    child.on('close', (code) => {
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
      if (signal?.aborted) return reject(new Error('Stopped.'))
      if (code === 0 && text.trim()) return resolve(text.trim())
      reject(new Error(`${cli.name} didn’t answer (${(stderr.trim().split('\n').pop() ?? `exit ${code}`).slice(0, 160)})`))
    })
    child.stdin.on('error', () => {})
    child.stdin.end(cli.promptOnStdin ? `${prompt}\n\n${input}` : input)
  })
}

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
  const text = await o.fallback(o.prompt, o.input)
  if (!text.trim()) throw new Error('The notes came back empty.')
  return { text: text.trim(), by: 'Watson', how: 'watson' }
}

/** A hand-off answered by the AI's own command-line tool (no app, no browser), or null when it has none here. */
export async function askAgentCli(agentId: string, prompt: string, signal?: AbortSignal): Promise<{ text: string; via: string } | null> {
  const cli = cliFor(agentId)
  if (!cli) return null
  const text = await runCli(cli, prompt, '', signal)
  return { text, via: cli.name }
}
