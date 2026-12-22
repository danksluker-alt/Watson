// Follows the coding agents the user runs themselves (Claude Code, Codex, Cursor's agent, Copilot CLI) by reading their
// own local session logs (formats in src/shared/codingAgents.ts). Files are read from where we left off; a long turn that
// ends is announced through the attention arbiter ("Claude Code finished in Watson after 12 minutes…"); plan limits come
// from the logs (Codex), the Claude app's usage file, or Claude Code's own usage answer (asked at most every 5 minutes,
// only when the dashboard shows them). Read only: Watson never writes to these folders. Logs: counts only.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import {
  applyLine,
  claudeAppLimits,
  claudeUsageLimits,
  CODING_NAMES,
  finishedLine,
  isWorking,
  limitsNote,
  newSession,
  totalTokens,
  type CodingKind,
  type CodingSession,
  type PlanLimit,
} from '@shared/codingAgents'
import type { CodingView } from '@shared/types'
import { claudeBin } from './claudePlan'
import { withoutSecrets } from '@shared/secrets'
import { homeDir } from './tuneup'

export type CodingDeps = {
  /** `from`: the agent's name (Claude Code, Codex…), for its logo. */
  announce: (spoken: string, from?: string, report?: string, session?: string) => void
  changed: (view: CodingView) => void
}

/** Files older than this aren't read at all; a new file's last 2 MB is read once, quietly (history, not news). */
const RECENT_MS = 6 * 3600_000
const FIRST_READ = 2 * 1024 * 1024
const SHOWN_MS = 30 * 60_000

type FileState = { kind: CodingKind; offset: number; tail: string; session: CodingSession }

const roots = (): { kind: CodingKind; dir: string; match: (rel: string) => boolean }[] => {
  const h = homeDir()
  return [
    { kind: 'claude-code', dir: path.join(h, '.claude', 'projects'), match: (r) => r.endsWith('.jsonl') && !r.includes('/subagents/') },
    { kind: 'claude-code', dir: path.join(h, '.config', 'claude', 'projects'), match: (r) => r.endsWith('.jsonl') && !r.includes('/subagents/') },
    { kind: 'codex', dir: path.join(h, '.codex', 'sessions'), match: (r) => r.endsWith('.jsonl') },
    { kind: 'cursor', dir: path.join(h, '.cursor', 'projects'), match: (r) => r.includes('/agent-transcripts/') && r.endsWith('.jsonl') },
    { kind: 'copilot', dir: path.join(h, '.copilot', 'session-state'), match: (r) => r.endsWith('/events.jsonl') },
  ]
}

/** Codex's YYYY / YYYY/MM / YYYY/MM/DD folders: only today's and yesterday's (and their parents). */
function recentDatePath(rel: string, now: number): boolean {
  const parts = rel.split('/').filter((p) => /^\d+$/.test(p))
  if (!parts.length) return true
  const days = [new Date(now), new Date(now - 86_400_000)].map((d) => [String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')])
  return days.some((d) => parts.every((p, i) => p === d[i]))
}

/** Recent log files under a root (a few levels deep; sessions are nested by project or date). */
function recentFiles(dir: string, match: (rel: string) => boolean, now: number, depth = 5, rel = ''): string[] {
  if (depth < 0) return []
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(path.join(dir, rel), { withFileTypes: true })
  } catch {
    return []
  }
  const out: string[] = []
  for (const e of entries) {
    const r = rel ? `${rel}/${e.name}` : e.name
    const full = path.join(dir, r)
    if (e.isDirectory()) {
      // A folder's own date doesn't change when a file inside it grows, so folders are never skipped by date; only
      // Codex's dated folders (YYYY/MM/DD) are limited to the last two days.
      if (/^\d{4}$|^\d{2}$/.test(e.name) && rel.split('/').length <= 3 && !recentDatePath(r, now)) continue
      out.push(...recentFiles(dir, match, now, depth - 1, r))
    } else if (match(`/${r}`)) {
      try {
        if (now - fs.statSync(full).mtimeMs < RECENT_MS) out.push(full)
      } catch {
        /* gone */
      }
    }
  }
  return out
}

class CodingAgents {
  private files = new Map<string, FileState>()
  private deps: CodingDeps | null = null
  private timer: NodeJS.Timeout | null = null
  private watchers: fs.FSWatcher[] = []
  private limits: { claude?: PlanLimit[]; codex?: PlanLimit[]; at: number } = { at: 0 }
  private lastUsageAsk = 0
  private lastView = ''

  start(deps: CodingDeps) {
    this.deps = deps
    const every = Number(process.env.WATSON_CODING_POLL_MS || 0) || 45_000
    // The first scan reads history quietly; after that, changes are news.
    this.scan(true)
    this.timer = setInterval(() => this.scan(false), every)
    // Changes come in at once where the OS tells us (recursive watch); the timer is the fallback.
    for (const r of roots()) {
      try {
        if (!fs.existsSync(r.dir)) continue
        const w = fs.watch(r.dir, { recursive: true }, (_ev, name) => {
          // The changed file is read at once; a full scan only runs on the timer.
          const f = typeof name === 'string' ? path.join(r.dir, name) : ''
          if (f && r.match(`/${name}`)) this.changed.add(`${r.kind}\u0000${f}`)
          this.soon()
        })
        w.on('error', () => {})
        this.watchers.push(w)
      } catch {
        /* no recursive watch here: the timer covers it */
      }
    }
  }

  stop() {
    if (this.timer) clearInterval(this.timer)
    if (this.pending) clearTimeout(this.pending)
    this.pending = null
    for (const w of this.watchers) w.close()
    this.watchers = []
  }

  private pending: NodeJS.Timeout | null = null
  private changed = new Set<string>()
  private soon() {
    if (this.pending) return
    this.pending = setTimeout(() => {
      this.pending = null
      const now = Date.now()
      const files = [...this.changed]
      this.changed.clear()
      for (const k of files) {
        const [kind, f] = k.split('\u0000') as [CodingKind, string]
        this.read(f, kind, false, now)
      }
      this.publish(now)
    }, 500)
  }

  scan(quiet: boolean) {
    const now = Date.now()
    for (const r of roots()) for (const f of recentFiles(r.dir, r.match, now)) this.read(f, r.kind, quiet, now)
    this.readClaudeApp()
    this.publish(now)
  }

  private read(file: string, kind: CodingKind, quiet: boolean, now: number) {
    let st = this.files.get(file)
    let size: number
    try {
      size = fs.statSync(file).size
    } catch {
      this.files.delete(file)
      return
    }
    const fresh = !st
    if (!st) {
      const id = kind === 'copilot' ? path.basename(path.dirname(file)) : path.basename(file, '.jsonl')
      st = { kind, offset: Math.max(0, size - FIRST_READ), tail: '', session: newSession(kind, id, file) }
      this.files.set(file, st)
    }
    if (size < st.offset) st.offset = 0 // rewritten
    if (size === st.offset) return
    const fd = fs.openSync(file, 'r')
    try {
      const buf = Buffer.alloc(Math.min(size - st.offset, 8 * 1024 * 1024))
      fs.readSync(fd, buf, 0, buf.length, st.offset)
      st.offset += buf.length
      const text = st.tail + buf.toString('utf8')
      const lines = text.split('\n')
      st.tail = lines.pop() ?? ''
      // A first read that started mid-file drops its first, partial line.
      if (fresh && st.offset - buf.length > 0) lines.shift()
      for (const line of lines) {
        if (!line.trim()) continue
        let obj: unknown
        try {
          obj = JSON.parse(line)
        } catch {
          continue
        }
        const startedAt = st.session.turnStartedAt
        const r = applyLine(st.session, obj, now)
        if (r.limits && kind === 'codex') this.limits = { ...this.limits, codex: r.limits, at: now }
        // What you asked your coding agents teaches the Brain too (history included: the digest skips what it read).
        for (const e of r.events) if (e.type === 'began' && st.session.task) this.noteRequest(e.at, st.session.task, kind, st.session.project)
        // The first scan at launch is history; anything read after that can be news (finishedLine also drops
        // turns that ended more than 5 minutes ago).
        if (quiet) continue
        for (const e of r.events) {
          const said = finishedLine(st.session, e, startedAt, now)
          if (said) {
            console.log(`[watson] a coding agent finished a long task (${kind})`)
            this.deps?.announce(said, CODING_NAMES[kind], st.session.final ? withoutSecrets(st.session.final) : undefined, st.session.id)
          }
        }
      }
    } finally {
      fs.closeSync(fd)
    }
  }

  /** Requests you made to your coding agents lately (memory only, newest 300): the Brain's digest learns from them. */
  private requests: { at: number; text: string; agent: string }[] = []
  private noteRequest(at: number, text: string, kind: CodingKind, project: string) {
    const t = withoutSecrets(text).trim()
    if (t.length < 12 || this.requests.some((r) => r.at === at && r.text === t)) return
    this.requests.push({ at, text: project ? `${t} (in ${project})` : t, agent: CODING_NAMES[kind] })
    if (this.requests.length > 300) this.requests.splice(0, this.requests.length - 300)
  }
  /** Those requests as conversation turns for the digest (oldest first). */
  learnable(): { at: number; you: string; watson: string; agent: string }[] {
    return [...this.requests].sort((a, b) => a.at - b.at).map((r) => ({ at: r.at, you: r.text, watson: '', agent: r.agent }))
  }

  /** The Claude desktop app keeps plan usage samples; the newest is a free, local read. */
  private readClaudeApp() {
    const f = path.join(homeDir(), 'Library', 'Application Support', 'Claude', 'plan-usage-history.json')
    try {
      const st = fs.statSync(f)
      if (this.limits.claude && st.mtimeMs <= this.limits.at) return
      const l = claudeAppLimits(fs.readFileSync(f, 'utf8'), Date.now())
      if (l.length) this.limits = { ...this.limits, claude: l, at: Date.now() }
    } catch {
      /* no Claude app */
    }
  }

  /**
   * Claude Code's own usage answer (five-hour and weekly windows with reset times): one short `claude` run with no
   * tools, no hooks and no saved session, at most every 5 minutes. Only when asked (the dashboard, or "how much
   * Claude do I have left").
   */
  async refreshClaudeUsage(): Promise<void> {
    const bin = claudeBin()
    // Tests never run the real `claude` for this.
    if (!bin || process.env.WATSON_FAKE_OS || Date.now() - this.lastUsageAsk < 5 * 60_000) return
    this.lastUsageAsk = Date.now()
    const got = await new Promise<unknown>((resolve) => {
      const child = spawn(
        bin,
        [
          '-p',
          '--input-format',
          'stream-json',
          '--output-format',
          'stream-json',
          '--verbose',
          '--no-session-persistence',
          '--tools',
          '',
          '--strict-mcp-config',
          '--setting-sources',
          '',
          '--settings',
          '{"disableAllHooks":true}',
        ],
        { stdio: ['pipe', 'pipe', 'ignore'], cwd: homeDir() },
      )
      const done = (v: unknown) => {
        clearTimeout(t)
        child.kill()
        resolve(v)
      }
      const t = setTimeout(() => done(null), 15_000)
      let buf = ''
      child.stdout.on('data', (d: Buffer) => {
        buf += d.toString('utf8')
        let i: number
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i)
          buf = buf.slice(i + 1)
          try {
            const o = JSON.parse(line) as { type?: string; response?: { request_id?: string; response?: unknown } }
            if (o.type === 'control_response' && o.response?.request_id === 'u2') done(o.response.response)
          } catch {
            /* not JSON */
          }
        }
      })
      child.on('error', () => done(null))
      child.on('exit', () => done(null))
      const send = (o: unknown) => child.stdin.write(`${JSON.stringify(o)}\n`)
      send({ type: 'control_request', request_id: 'u1', request: { subtype: 'initialize' } })
      send({ type: 'control_request', request_id: 'u2', request: { subtype: 'get_usage' } })
    })
    const l = claudeUsageLimits(got, Date.now())
    if (l.length) {
      this.limits = { ...this.limits, claude: l, at: Date.now() }
      console.log('[watson] Claude plan usage read')
      this.publish(Date.now())
    }
  }

  view(now = Date.now()): CodingView {
    const sessions = [...this.files.values()]
      .map((f) => f.session)
      .filter((s) => s.lastAt && (isWorking(s, now) || now - s.lastAt < SHOWN_MS || waitingNow(s, now)))
      .sort((a, b) => Number(isWorking(b, now)) - Number(isWorking(a, now)) || b.lastAt - a.lastAt)
      .slice(0, 6)
      .map((s) => ({
        kind: s.kind,
        name: CODING_NAMES[s.kind],
        id: s.id,
        project: s.project,
        ...(s.task ? { task: s.task } : {}),
        ...(s.title ? { title: withoutSecrets(s.title) } : {}),
        working: isWorking(s, now),
        ...(s.turnStartedAt ? { startedAt: s.turnStartedAt } : {}),
        lastAt: s.lastAt,
        tokens: totalTokens(s.tokens),
        ...(s.model ? { model: s.model } : {}),
        // What it's doing in this turn, for its desk in the agents room (secrets hidden: logs can hold anything).
        ...(s.said ? { said: withoutSecrets(s.said) } : {}),
        ...(s.steps?.length ? { steps: s.steps.map((x) => ({ at: x.at, text: withoutSecrets(x.text) })) } : {}),
        // Stopped to ask you something: the notch says so, and a tap opens the app where it runs.
        ...(waitingNow(s, now) ? { waiting: { question: withoutSecrets(s.waiting!.question), ...(s.waiting!.options ? { options: s.waiting!.options.map(withoutSecrets) } : {}), since: s.waiting!.since } } : {}),
        ...(s.app ? { app: s.app } : {}),
        ...(s.usingMac ? { usingMac: s.usingMac } : {}),
      }))
    return { sessions, limits: { ...(this.limits.claude ? { claude: this.limits.claude } : {}), ...(this.limits.codex ? { codex: this.limits.codex } : {}) } }
  }

  private publish(now: number) {
    // Sessions quiet for longer than files are read for are let go (the map would grow as long as Watson runs).
    for (const [f, st] of this.files) if (!st.session.working && now - st.session.lastAt > RECENT_MS) this.files.delete(f)
    const v = this.view(now)
    // Every new log line moves the last-activity time and the token counts: only a new minute or another thousand
    // tokens counts as a change, so the windows aren't refreshed twice a second while an agent works.
    const key = JSON.stringify(v, (k, val) =>
      k === 'usingMac' && typeof val === 'number'
        ? Math.floor(val / 15_000)
        : (k === 'lastAt' || k === 'at') && typeof val === 'number'
        ? Math.floor(val / 60_000)
        : ['input', 'output', 'cacheRead', 'cacheWrite'].includes(k) && typeof val === 'number'
          ? Math.round(val / 1000)
          : val,
    )
    if (key === this.lastView) return
    this.lastView = key
    this.deps?.changed(v)
  }

  /** Tests: forget every session and limit read so far (files are read again from their start). */
  forget() {
    this.files.clear()
    this.limits = { at: 0 }
    this.lastView = ''
    this.publish(Date.now())
  }

  /** For a turn's note: only when a plan is nearly used up. */
  note(now = Date.now()): string {
    return limitsNote({ ...(this.limits.claude ? { claude: this.limits.claude } : {}), ...(this.limits.codex ? { codex: this.limits.codex } : {}) }, now, (t) =>
      new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }),
    )
  }

  /** What the coding_agents tool returns. */
  status(now = Date.now()): string {
    const v = this.view(now)
    const lines = v.sessions.map(
      (s) =>
        `${s.name} in ${s.project}: ${s.working ? `working${s.startedAt ? ` for ${Math.max(1, Math.round((now - s.startedAt) / 60_000))} min` : ''}` : 'done'}${s.task ? ` on “${s.task}”` : ''} (≈${s.tokens} tokens)`,
    )
    const lim = Object.entries(v.limits).flatMap(([who, l]) =>
      (l ?? []).map(
        (x) =>
          `${who === 'claude' ? 'Claude' : 'Codex'} ${x.label}: ${x.usedPercent}% used${x.resetsAt ? `, resets ${new Date(x.resetsAt).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}` : ''}`,
      ),
    )
    return [lines.length ? lines.join('\n') : 'No coding agents worked in the last 30 minutes.', lim.length ? `Plan limits: ${lim.join('; ')}` : ''].filter(Boolean).join('\n')
  }
}

export const codingAgents = new CodingAgents()

/**
 * How many coding sessions each tool had in the last `days` days (log files changed then; dates only, nothing read
 * inside). Counts how much you code with each AI, for its role (agentRoles.ts). Cached 10 minutes.
 */
let historyCache: { at: number; days: number; counts: Partial<Record<CodingKind, number>> } | null = null
let historyRunning = false
/** The last counts at once (empty the first time); a fresh walk runs in the background when they're old. */
export function codingHistory(days = 30, now = Date.now()): Partial<Record<CodingKind, number>> {
  const fresh = historyCache && historyCache.days === days && now - historyCache.at < 10 * 60_000
  if (!fresh && !historyRunning) {
    historyRunning = true
    void countHistory(days, now)
      .then((counts) => (historyCache = { at: now, days, counts }))
      .catch(() => {})
      .finally(() => (historyRunning = false))
  }
  return historyCache?.days === days ? historyCache.counts : {}
}

/** Walks the logs without blocking (thousands of session files once held up a voice turn). */
async function countHistory(days: number, now: number): Promise<Partial<Record<CodingKind, number>>> {
  const since = now - days * 86_400_000
  const counts: Partial<Record<CodingKind, number>> = {}
  const walk = async (dir: string, kind: CodingKind, match: (rel: string) => boolean, depth = 5, rel = ''): Promise<void> => {
    if (depth < 0) return
    let entries: fs.Dirent[]
    try {
      entries = await fs.promises.readdir(path.join(dir, rel), { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      const r = rel ? `${rel}/${e.name}` : e.name
      if (e.isDirectory()) await walk(dir, kind, match, depth - 1, r)
      else if (match(`/${r}`)) {
        try {
          if ((await fs.promises.stat(path.join(dir, r))).mtimeMs >= since) counts[kind] = (counts[kind] ?? 0) + 1
        } catch {
          /* gone */
        }
      }
    }
  }
  for (const root of roots()) await walk(root.dir, root.kind, root.match)
  return counts
}

/** A question it asked within the last two hours, still unanswered (an older one was answered somewhere we can't see). */
function waitingNow(s: CodingSession, now: number): boolean {
  return Boolean(s.waiting && now - s.waiting.since < 2 * 3600_000)
}
