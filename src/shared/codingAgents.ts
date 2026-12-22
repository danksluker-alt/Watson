// Coding agents the user runs themselves (Claude Code, Codex, Cursor's agent, GitHub Copilot CLI), followed from their
// own local session files: who is working on what, when a long task ends, tokens, and plan limits where the files carry
// them. Pure (unit-tested in tests/codingAgents.test.ts); main/codingAgents.ts finds and reads the files.
//
// Formats (read only, documented by each tool's own files):
//   Claude Code  ~/.claude/projects/<project>/<session>.jsonl  {type:user|assistant, isSidechain, isMeta, sessionId, cwd,
//                timestamp, requestId, message:{id, model, stop_reason, content, usage}}
//   Codex        ~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl  {type:session_meta|turn_context|event_msg, payload:{…}}
//                event_msg payload.type: user_message, task_started, task_complete, turn_aborted, token_count
//                (info.total_token_usage, rate_limits.primary|secondary.{used_percent, window_minutes, resets_at})
//   Cursor       ~/.cursor/projects/<ws>/agent-transcripts/<id>.jsonl  {role:user|assistant, type:turn_ended, message}
//   Copilot      ~/.copilot/session-state/<id>/events.jsonl  {type:user.message|assistant.turn_end|abort|session.start…}
import { MAC_STEP, usesMac } from './agentWatch.ts'

export type CodingKind = 'claude-code' | 'codex' | 'cursor' | 'copilot'

export const CODING_NAMES: Record<CodingKind, string> = { 'claude-code': 'Claude Code', codex: 'Codex', cursor: 'Cursor', copilot: 'Copilot' }

export type Tokens = { input: number; output: number; cacheRead: number; cacheWrite: number }

export type CodingSession = {
  kind: CodingKind
  id: string
  /** The project folder's name. */
  project: string
  cwd?: string
  /** The latest request, clipped (what it's working on). */
  task?: string
  model?: string
  /** A turn is open: the agent is working on a request. */
  working: boolean
  turnStartedAt?: number
  lastAt: number
  tokens: Tokens
  /** Message ids already counted (Claude Code logs a message once per content block). */
  seen?: string[]
  /** What it did lately in this turn, oldest first (at most STEPS): "Editing brain.ts", "Running npm test". */
  steps?: Step[]
  /** The last thing it wrote (clipped): what you'd read in its chat right now. */
  said?: string
  /** Its last message in full (≤6000 chars): what a report summarizes. Never published to the UI. */
  final?: string
  /** It stopped to ask you something (Claude Code's AskUserQuestion, a plan to approve): until the next line in its log. */
  waiting?: { question: string; options?: string[]; since: number }
  /** When it last drove the Mac (a computer-use tool): the watch light shows it for a minute after. */
  usingMac?: number
  /** The chat's title (Claude Code's own name for the session, or one you gave it): what the notch calls the work. */
  title?: string
  /** The title was set by you (it wins over Claude's own). */
  ownTitle?: boolean
  /** Where it runs (Claude Code's `entrypoint`: "claude-desktop", "cli", "vscode"…): what a click opens. */
  app?: string
}

export type Step = { at: number; text: string }
export const STEPS = 6

export type CodingEvent = { type: 'began'; at: number } | { type: 'ended'; at: number; aborted: boolean }

/** A plan limit window: how much is used (0–100) and when it resets. */
export type PlanLimit = { label: string; usedPercent: number; resetsAt?: number; windowMinutes?: number }

const zero = (): Tokens => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 })

export function newSession(kind: CodingKind, id: string, file: string): CodingSession {
  return { kind, id, project: projectFromPath(kind, file), working: false, lastAt: 0, tokens: zero() }
}

/** The project's name from the log's place (until the log says its cwd). */
export function projectFromPath(kind: CodingKind, file: string): string {
  const parts = file.split('/')
  if (kind === 'claude-code') {
    // ~/.claude/projects/-Users-dana-Developer-Watson/<id>.jsonl
    const dir = parts[parts.indexOf('projects') + 1] ?? ''
    return dir.split('-').filter(Boolean).at(-1) ?? 'a project'
  }
  if (kind === 'cursor') {
    const dir = parts[parts.indexOf('projects') + 1] ?? ''
    return dir.split('-').filter(Boolean).at(-1) ?? 'a project'
  }
  return 'a project'
}

const base = (p: string) => p.replace(/\/+$/, '').split('/').at(-1) || p

const ts = (v: unknown, fallback: number) => {
  if (typeof v === 'number') return v < 1e12 ? v * 1000 : v
  if (typeof v === 'string') {
    const t = Date.parse(v)
    if (Number.isFinite(t)) return t
  }
  return fallback
}

const clip = (s: string, n = 90) => {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length > n ? `${t.slice(0, n - 1)}…` : t
}

/** The words of a user message: a string, or its text blocks (tool results are not a request). */
function promptText(content: unknown): string | null {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return null
  if (content.some((b) => b && typeof b === 'object' && (b as { type?: string }).type === 'tool_result')) return null
  const text = content
    .filter((b) => b && typeof b === 'object' && (b as { type?: string }).type === 'text')
    .map((b) => (b as { text?: string }).text ?? '')
    .join(' ')
  return text || null
}

/** Claude Code's own bookkeeping that isn't the user asking for something. */
const NOT_A_REQUEST = /^\s*(<command-name>|<local-command-stdout>|<local-command-stderr>|<command-message>|<bash-stdout>|<bash-stderr>|Caveat: The messages below|\[Request interrupted by user)/

/**
 * A message the agent's own app put in the chat for it (a background task that finished, a reminder), not your words:
 * its readable line ("Background task finished: npm test"), or null when it isn't one.
 */
export function systemNote(text: string): string | null {
  const t = text.trim()
  const tag = /^<([a-z][\w-]*)>/i.exec(t)?.[1]?.toLowerCase()
  if (!tag) return null
  const inner = (name: string) =>
    new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, 'i')
      .exec(t)?.[1]
      ?.replace(/<[^>]+>/g, ' ')
      .trim()
  if (tag === 'task-notification') {
    const summary = inner('summary') ?? inner('description') ?? ''
    const status = (inner('status') ?? '').toLowerCase()
    const what = status === 'failed' || status === 'error' ? 'Background task failed' : status === 'killed' ? 'Background task stopped' : 'Background task finished'
    return summary ? `${what}: ${clip(summary.replace(/^Background (command|task)\s*/i, ''), 70)}` : what
  }
  if (tag === 'system-reminder' || tag === 'user-prompt-submit-hook') return requestText(t) ? null : ''
  return null
}

/** Your words with any notes the app tucked in (<system-reminder>…) taken out. */
export function requestText(text: string): string {
  return text
    .replace(/<(system-reminder|user-prompt-submit-hook)>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const fileName = (p: unknown) => (typeof p === 'string' ? (p.split('/').filter(Boolean).at(-1) ?? p) : '')

/** One tool call as a short line: "Editing brain.ts", "Running npm test", "Searching for pickModel". */
export function describeTool(name: string, input: unknown): string {
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const str = (k: string) => (typeof i[k] === 'string' ? (i[k] as string) : '')
  const cmd = (c: string) => clip(c.split('\n')[0].replace(/^cd [^&;]+(&&|;)\s*/, ''), 48)
  switch (name) {
    case 'Edit':
    case 'MultiEdit':
    case 'Write':
    case 'NotebookEdit':
      return `${name === 'Write' ? 'Writing' : 'Editing'} ${fileName(str('file_path') || str('notebook_path')) || 'a file'}`
    case 'Read':
      return `Reading ${fileName(str('file_path')) || 'a file'}`
    case 'Bash':
      return str('description') ? clip(str('description'), 56) : `Running ${cmd(str('command')) || 'a command'}`
    case 'Grep':
    case 'Glob':
      return `Searching for ${clip(str('pattern'), 40) || 'files'}`
    case 'WebSearch':
      return `Searching the web: ${clip(str('query'), 44)}`
    case 'WebFetch':
      return 'Reading a web page'
    case 'Task':
    case 'Agent':
      return `Asked a helper: ${clip(str('description') || str('prompt'), 44)}`
    case 'TodoWrite':
    case 'TaskCreate':
    case 'TaskUpdate':
      return 'Updating its to-do list'
    case 'shell':
    case 'exec_command':
    case 'local_shell': {
      const c = Array.isArray(i.command) ? (i.command as string[]).filter((x) => !/^(bash|sh|zsh|-lc|-c)$/.test(x)).join(' ') : str('command') || str('cmd')
      return `Running ${cmd(c) || 'a command'}`
    }
    case 'apply_patch':
      return 'Editing files'
    default:
      if (usesMac(name, input)) return MAC_STEP
      return name.startsWith('mcp__') ? `Using ${name.split('__')[1] ?? 'a tool'}` : `Using ${name}`
  }
}

function addStep(s: CodingSession, at: number, text: string) {
  if (!text) return
  const steps = (s.steps ??= [])
  if (steps.at(-1)?.text === text) {
    steps[steps.length - 1].at = at
    return
  }
  steps.push({ at, text })
  if (steps.length > STEPS) steps.splice(0, steps.length - STEPS)
}

function addUsage(t: Tokens, u: Record<string, unknown> | undefined) {
  if (!u) return
  const n = (k: string) => (typeof u[k] === 'number' ? (u[k] as number) : 0)
  t.input += n('input_tokens')
  t.output += n('output_tokens')
  t.cacheRead += n('cache_read_input_tokens')
  t.cacheWrite += n('cache_creation_input_tokens')
}

const END_REASONS = new Set(['end_turn', 'stop_sequence', 'max_tokens', 'refusal'])

/** One log line into the session: what happened (a turn began or ended), and limits when the line carries them. */
export function applyLine(s: CodingSession, line: unknown, now: number): { events: CodingEvent[]; limits?: PlanLimit[] } {
  const events: CodingEvent[] = []
  if (!line || typeof line !== 'object') return { events }
  const o = line as Record<string, unknown>
  const at = ts(o.timestamp, now)
  s.lastAt = Math.max(s.lastAt, at)
  const begin = (task?: string) => {
    if (task) {
      s.task = clip(task)
      // A new request: a new feed.
      s.steps = []
      s.said = undefined
      s.final = undefined
    }
    if (!s.working) {
      s.working = true
      s.turnStartedAt = at
      events.push({ type: 'began', at })
    }
  }
  const end = (aborted: boolean) => {
    if (aborted) s.waiting = undefined
    s.usingMac = undefined
    if (!s.working) return
    s.working = false
    events.push({ type: 'ended', at, aborted })
  }

  if (s.kind === 'claude-code') {
    if (typeof o.cwd === 'string') {
      s.cwd = o.cwd
      s.project = base(o.cwd)
    }
    if (typeof o.entrypoint === 'string') s.app = o.entrypoint
    if (o.type === 'custom-title' && typeof o.customTitle === 'string' && o.customTitle.trim()) (s.title = clip(o.customTitle.trim(), 80)), (s.ownTitle = true)
    else if (o.type === 'ai-title' && typeof o.aiTitle === 'string' && o.aiTitle.trim() && !s.ownTitle) s.title = clip(o.aiTitle.trim(), 80)
    // Subagents (sidechains) work inside the parent's turn; meta lines are bookkeeping.
    if (o.isSidechain || o.isMeta) return { events }
    const m = o.message as Record<string, unknown> | undefined
    // Anything new in the main thread after a question means it was answered (or the turn moved on).
    if ((o.type === 'user' || o.type === 'assistant') && m) s.waiting = undefined
    if (o.type === 'user' && m) {
      const text = promptText(m.content)
      const note = text ? systemNote(text) : null
      if (text && /^\s*\[Request interrupted by user/.test(text)) end(true)
      else if (note !== null) {
        // The app woke it up (a background task ended): it works again on the same request.
        if (note) {
          if (!s.task) s.task = note
          begin()
          addStep(s, at, note)
        }
      } else if (text && !NOT_A_REQUEST.test(text) && requestText(text)) begin(requestText(text))
    } else if (o.type === 'assistant' && m) {
      if (typeof m.model === 'string' && !m.model.startsWith('<')) s.model = m.model
      if (Array.isArray(m.content))
        for (const b of m.content as Record<string, unknown>[]) {
          if (!b || typeof b !== 'object') continue
          if (b.type === 'thinking') addStep(s, at, 'Thinking')
          else if (b.type === 'text' && typeof b.text === 'string' && b.text.trim()) (s.said = clip(b.text, 280)), (s.final = clip(b.text, 6000))
          else if (b.type === 'tool_use' && typeof b.name === 'string') {
            addStep(s, at, describeTool(b.name, b.input))
            if (usesMac(b.name, b.input)) s.usingMac = at
            const ask = askOf(b.name, b.input)
            if (ask) s.waiting = { ...ask, since: at }
          }
        }
      const key = `${m.id ?? ''}:${o.requestId ?? ''}`
      if (key !== ':' && !(s.seen ??= []).includes(key)) {
        s.seen.push(key)
        if (s.seen.length > 400) s.seen.splice(0, s.seen.length - 400)
        addUsage(s.tokens, m.usage as Record<string, unknown> | undefined)
      }
      if (typeof m.stop_reason === 'string' && END_REASONS.has(m.stop_reason)) end(false)
    }
    return { events }
  }

  if (s.kind === 'codex') {
    const p = (o.payload ?? {}) as Record<string, unknown>
    if (o.type === 'session_meta' && typeof p.cwd === 'string') {
      s.cwd = p.cwd
      s.project = base(p.cwd)
    }
    if (o.type === 'turn_context' && typeof p.model === 'string') s.model = p.model
    if (o.type === 'response_item' && (p.type === 'function_call' || p.type === 'local_shell_call') && s.working) {
      let args: unknown = p.arguments ?? p.action
      if (typeof args === 'string')
        try {
          args = JSON.parse(args)
        } catch {
          args = {}
        }
      addStep(s, at, describeTool(typeof p.name === 'string' ? p.name : 'shell', args))
      if (typeof p.name === 'string' && usesMac(p.name, args)) s.usingMac = at
    }
    if (o.type !== 'event_msg') return { events }
    if (p.type === 'user_message' && typeof p.message === 'string' && requestText(p.message)) {
      begin(requestText(p.message))
    } else if (p.type === 'agent_message' && typeof p.message === 'string' && p.message.trim()) (s.said = clip(p.message, 280)), (s.final = clip(p.message, 6000))
    else if (p.type === 'agent_reasoning') addStep(s, at, 'Thinking')
    else if (p.type === 'task_started') begin()
    else if (p.type === 'task_complete') end(false)
    else if (p.type === 'turn_aborted') end(true)
    else if (p.type === 'token_count') {
      const info = (p.info ?? {}) as Record<string, unknown>
      const total = info.total_token_usage as Record<string, number> | undefined
      if (total)
        s.tokens = {
          input: (total.input_tokens ?? 0) - (total.cached_input_tokens ?? 0),
          output: (total.output_tokens ?? 0) + (total.reasoning_output_tokens ?? 0),
          cacheRead: total.cached_input_tokens ?? 0,
          cacheWrite: 0,
        }
      const rl = p.rate_limits as Record<string, Record<string, unknown> | undefined> | undefined
      if (rl) {
        const limits: PlanLimit[] = []
        for (const [k, w] of Object.entries(rl)) {
          if (!w || typeof w.used_percent !== 'number') continue
          const mins = typeof w.window_minutes === 'number' ? w.window_minutes : undefined
          const resetsAt = typeof w.resets_at === 'number' ? ts(w.resets_at, now) : typeof w.resets_in_seconds === 'number' ? at + w.resets_in_seconds * 1000 : undefined
          limits.push({ label: windowLabel(mins, k), usedPercent: w.used_percent, ...(resetsAt ? { resetsAt } : {}), ...(mins ? { windowMinutes: mins } : {}) })
        }
        if (limits.length) return { events, limits }
      }
    }
    return { events }
  }

  if (s.kind === 'cursor') {
    const m = (o.message ?? {}) as Record<string, unknown>
    if (o.type === 'turn_ended') end(o.status === 'aborted' || o.status === 'cancelled')
    else if (o.role === 'user') {
      const text = promptText(m.content ?? o.content)
      if (text) begin(text)
    } else if (o.role === 'assistant') {
      addUsage(s.tokens, m.usage as Record<string, unknown> | undefined)
      if (typeof m.model === 'string') s.model = m.model
    }
    return { events }
  }

  // Copilot CLI
  const d = (o.data ?? {}) as Record<string, unknown>
  if (o.type === 'session.start' && typeof d.cwd === 'string') {
    s.cwd = d.cwd
    s.project = base(d.cwd)
  } else if (o.type === 'user.message') begin(typeof d.content === 'string' ? d.content : undefined)
  else if (o.type === 'assistant.turn_end' || o.type === 'session.shutdown') end(false)
  else if (o.type === 'abort') end(true)
  else if (o.type === 'session.model_change' && typeof d.newModel === 'string') s.model = d.newModel
  return { events }
}

/** "5-hour", "Weekly", or the window's own name. */
export function windowLabel(mins: number | undefined, fallback: string): string {
  if (mins === 300) return '5-hour'
  if (mins === 10080) return 'Weekly'
  if (mins && mins % 1440 === 0) return `${mins / 1440}-day`
  if (mins && mins % 60 === 0) return `${mins / 60}-hour`
  return fallback === 'primary' ? 'Short' : fallback === 'secondary' ? 'Long' : fallback
}

/** A turn silent this long isn't shown as working (the agent was closed mid-turn, or is waiting on the user). */
export const IDLE_TURN_MS = 10 * 60_000
/** Only turns at least this long get a "finished" notice. */
export const NOTICE_MIN_MS = 60_000

export const isWorking = (s: CodingSession, now: number) => s.working && now - s.lastAt < IDLE_TURN_MS

/** The spoken line when a long turn ends (null: too short, aborted, or news too old to tell). */
export function finishedLine(s: CodingSession, e: CodingEvent, startedAt: number | undefined, now: number): string | null {
  if (e.type !== 'ended' || e.aborted || !startedAt) return null
  const took = e.at - startedAt
  if (took < NOTICE_MIN_MS || now - e.at > 5 * 60_000) return null
  // Only who, where and how long: the request was the user's own words (reading it back sounded like Watson repeating them).
  return `${CODING_NAMES[s.kind]} finished ${s.title ? `“${s.title}”` : `in ${s.project}`} after ${duration(took)}.`
}

export function duration(ms: number): string {
  const m = Math.round(ms / 60_000)
  if (m < 1) return `${Math.max(1, Math.round(ms / 1000))} seconds`
  if (m < 60) return `${m} minute${m === 1 ? '' : 's'}`
  const h = Math.floor(m / 60)
  return `${h} hour${h === 1 ? '' : 's'}${m % 60 ? ` ${m % 60} min` : ''}`
}

export const totalTokens = (t: Tokens) => t.input + t.output + t.cacheRead + t.cacheWrite

/**
 * The Claude desktop app's plan usage samples (~/Library/Application Support/Claude/plan-usage-history.json):
 * {samples:[{t, u:{fh, sd, so, sn}}]} = five-hour, seven-day (all, Opus, Sonnet) percentages. The newest one.
 */
export function claudeAppLimits(text: string, now = Date.now()): PlanLimit[] {
  try {
    const j = JSON.parse(text) as { samples?: { t?: number; u?: Record<string, number> }[] }
    const last = (j.samples ?? [])
      .filter((x) => x && x.u)
      .sort((a, b) => (a.t ?? 0) - (b.t ?? 0))
      .at(-1)
    if (!last?.u) return []
    const out: PlanLimit[] = []
    const pct = (v: number) => (v <= 1 ? v * 100 : v)
    // A sample older than its window says nothing about now (that window has reset since).
    const age = last.t ? now - (last.t < 1e12 ? last.t * 1000 : last.t) : 0
    if (typeof last.u.fh === 'number' && age < 5 * 3600_000) out.push({ label: '5-hour', usedPercent: Math.round(pct(last.u.fh)), windowMinutes: 300 })
    if (typeof last.u.sd === 'number' && age < 7 * 86_400_000) out.push({ label: 'Weekly', usedPercent: Math.round(pct(last.u.sd)), windowMinutes: 10080 })
    return out
  } catch {
    return []
  }
}

/**
 * Claude Code's own usage answer (control request get_usage):
 * {rate_limits:{five_hour:{utilization, resets_at}, seven_day:{…}, seven_day_opus, seven_day_sonnet}}.
 */
export function claudeUsageLimits(resp: unknown, now: number): PlanLimit[] {
  const rl = (resp as { rate_limits?: Record<string, { utilization?: number; resets_at?: string | number } | null> } | undefined)?.rate_limits
  if (!rl) return []
  const names: Record<string, [string, number]> = { five_hour: ['5-hour', 300], seven_day: ['Weekly', 10080], seven_day_opus: ['Weekly Opus', 10080], seven_day_sonnet: ['Weekly Sonnet', 10080] }
  const out: PlanLimit[] = []
  for (const [k, [label, mins]] of Object.entries(names)) {
    const w = rl[k]
    if (!w || typeof w.utilization !== 'number') continue
    const used = w.utilization <= 1 ? w.utilization * 100 : w.utilization
    out.push({ label, usedPercent: Math.round(used), windowMinutes: mins, ...(w.resets_at ? { resetsAt: ts(w.resets_at, now) } : {}) })
  }
  return out
}

/**
 * A note for the model only when a plan is nearly used up (nothing otherwise, so most turns pay no tokens): it
 * then prefers another AI unless the user named this one.
 */
export function limitsNote(limits: Partial<Record<'claude' | 'codex', PlanLimit[]>>, now: number, fmt: (t: number) => string): string {
  const lines: string[] = []
  for (const [who, list] of Object.entries(limits) as ['claude' | 'codex', PlanLimit[]][]) {
    const tight = (list ?? []).filter((l) => l.usedPercent >= 85 && (!l.resetsAt || l.resetsAt > now)).sort((a, b) => b.usedPercent - a.usedPercent)[0]
    if (tight)
      lines.push(
        `${who === 'claude' ? 'Claude' : 'Codex/ChatGPT'}'s plan is at ${tight.usedPercent}% of its ${tight.label.toLowerCase()} limit${tight.resetsAt ? `, resetting at ${fmt(tight.resetsAt)}` : ''}`,
      )
  }
  return lines.length ? `${lines.join('; ')}. For a hand-off, prefer another AI unless the user named that one, and say why in a few words.` : ''
}

/**
 * A tool call that stops and waits for you: Claude Code's AskUserQuestion (its first question and the answers it offers)
 * or ExitPlanMode (a plan to approve). Anything else runs on its own.
 */
export function askOf(name: string, input: unknown): { question: string; options?: string[] } | null {
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  if (name === 'AskUserQuestion') {
    const q = (Array.isArray(i.questions) ? i.questions[0] : null) as Record<string, unknown> | null
    const question = typeof q?.question === 'string' ? q.question : typeof i.question === 'string' ? i.question : ''
    if (!question.trim()) return { question: 'It has a question for you' }
    const options = Array.isArray(q?.options) ? (q!.options as unknown[]).map((o) => (o && typeof o === 'object' && typeof (o as { label?: unknown }).label === 'string' ? (o as { label: string }).label : typeof o === 'string' ? o : '')).filter(Boolean).slice(0, 4) : []
    return { question: clip(question, 200), ...(options.length ? { options } : {}) }
  }
  if (name === 'ExitPlanMode') return { question: 'Its plan is ready for your OK' }
  return null
}
