// The toolbox (one shortcut, a tabbed panel under the notch/pill): which tabs there are, their counts, the filters and
// groupings each tab shows. Pure, so it can be unit-tested (tests/toolbox.test.ts). Never calls the model.
import type { FileKind } from './files.ts'

export const TOOLBOX_TABS = ['home', 'ai', 'alerts', 'clipboard', 'shelf', 'reminders', 'calendar', 'timer', 'prompter'] as const
export type ToolboxTab = (typeof TOOLBOX_TABS)[number]

export const TAB_LABEL: Record<ToolboxTab, string> = {
  home: 'Home',
  ai: 'AI work',
  alerts: 'Alerts',
  clipboard: 'Clipboard',
  shelf: 'Shelf',
  reminders: 'Reminders',
  calendar: 'Calendar',
  timer: 'Timer',
  prompter: 'Prompter',
}

/** What the counts are made from (whatever the toolbox has read so far; a missing part counts 0). */
export type CountInput = {
  ai?: number
  alerts?: number
  clips?: number
  shelf?: number
  reminders?: number
  /** Today's events not over yet. */
  events?: number
  timers?: number
}

/** The small number on each tab; null = no badge (Home has none, and a zero shows nothing). */
export function tabCounts(i: CountInput): Record<ToolboxTab, number | null> {
  const n = (v?: number) => (v && v > 0 ? v : null)
  return { home: null, ai: n(i.ai), alerts: n(i.alerts), clipboard: n(i.clips), shelf: n(i.shelf), reminders: n(i.reminders), calendar: n(i.events), timer: n(i.timers), prompter: null }
}

/** ←/→ walk the tabs (wrapping round); 1–9 pick one. Null: not a tab key. */
export function tabForKey(key: string, current: ToolboxTab): ToolboxTab | null {
  const i = TOOLBOX_TABS.indexOf(current)
  if (key === 'ArrowRight') return TOOLBOX_TABS[(i + 1) % TOOLBOX_TABS.length]
  if (key === 'ArrowLeft') return TOOLBOX_TABS[(i - 1 + TOOLBOX_TABS.length) % TOOLBOX_TABS.length]
  if (/^[1-9]$/.test(key)) return TOOLBOX_TABS[Number(key) - 1]
  return null
}

export const isTab = (v: unknown): v is ToolboxTab => typeof v === 'string' && (TOOLBOX_TABS as readonly string[]).includes(v)

// ---------- Clipboard ----------

export type ClipKind = 'text' | 'link'
export type ToolboxClip = { id: string; text: string; at: number; app?: string; chars: number }

const URL_ONLY = /^(https?:\/\/|www\.)\S+$/i

/** A copy that is one web address (nothing else) is a link; everything else is text. */
export const clipKind = (text: string): ClipKind => (URL_ONLY.test(text.trim()) ? 'link' : 'text')

/** A link's address, ready to open (only http/https; www. gets https). Null for anything else. */
export function clipUrl(text: string): string | null {
  const t = text.trim()
  if (!URL_ONLY.test(t)) return null
  const u = /^www\./i.test(t) ? `https://${t}` : t
  try {
    const p = new URL(u)
    return p.protocol === 'https:' || p.protocol === 'http:' ? p.toString() : null
  } catch {
    return null
  }
}

/** A clip's title on its card: a link's host and path, else the first line with words. */
export function clipTitle(text: string): string {
  const url = clipUrl(text)
  if (url) {
    const p = new URL(url)
    return `${p.host.replace(/^www\./, '')}${p.pathname === '/' ? '' : p.pathname}`.slice(0, 80)
  }
  const line = text.split('\n').find((l) => l.trim()) ?? ''
  return line.trim().replace(/\s+/g, ' ').slice(0, 80)
}

export type ClipFilter = 'all' | ClipKind

export function clipCounts(list: ToolboxClip[]): Record<ClipFilter, number> {
  const links = list.filter((c) => clipKind(c.text) === 'link').length
  return { all: list.length, text: list.length - links, link: links }
}

export const filterClips = (list: ToolboxClip[], f: ClipFilter) => (f === 'all' ? list : list.filter((c) => clipKind(c.text) === f))

// ---------- Shelf ----------

export type FileGroup = 'image' | 'document' | 'other'
export type FileFilter = 'all' | 'image' | 'document'

const DOCUMENTS: FileKind[] = ['pdf', 'doc', 'sheet', 'slides', 'text', 'code']

export const fileGroup = (kind: FileKind): FileGroup => (kind === 'image' ? 'image' : DOCUMENTS.includes(kind) ? 'document' : 'other')

export function fileCounts(list: { kind: FileKind }[]): { all: number; image: number; document: number; other: number } {
  const c = { all: list.length, image: 0, document: 0, other: 0 }
  for (const f of list) c[fileGroup(f.kind)]++
  return c
}

export const filterFiles = <T extends { kind: FileKind }>(list: T[], f: FileFilter): T[] => (f === 'all' ? list : list.filter((x) => fileGroup(x.kind) === f))

/** "2 images · 3 documents" (parts with none left out; files that are neither are "other files"). */
export function shelfLine(list: { kind: FileKind }[]): string {
  const c = fileCounts(list)
  const part = (n: number, one: string, many: string) => (n ? `${n} ${n === 1 ? one : many}` : '')
  return [part(c.image, 'image', 'images'), part(c.document, 'document', 'documents'), part(c.other, 'other file', 'other files')].filter(Boolean).join(' · ')
}

/** A file kind as a word ("PDF", "Image"). */
export const KIND_WORD: Record<FileKind, string> = { pdf: 'PDF', doc: 'Document', sheet: 'Spreadsheet', slides: 'Slides', image: 'Image', text: 'Text', code: 'Code', archive: 'Archive', audio: 'Audio', video: 'Video', other: 'File' }

// ---------- Alerts ----------

export type ToolboxAlert = { key: string; source: string; label: string; from: string; text: string; at: number }

/** The chips over the list: All, then each place by how many it sent (most first; ties by the newest). */
export function alertChips(list: ToolboxAlert[]): { id: string; label: string; count: number }[] {
  const by = new Map<string, { id: string; label: string; count: number; last: number }>()
  for (const a of list) {
    const c = by.get(a.source) ?? { id: a.source, label: a.label, count: 0, last: 0 }
    c.count++
    c.last = Math.max(c.last, a.at)
    by.set(a.source, c)
  }
  const places = [...by.values()].sort((a, b) => b.count - a.count || b.last - a.last).map(({ last: _l, ...c }) => c)
  return [{ id: 'all', label: 'All', count: list.length }, ...places]
}

export const filterAlerts = (list: ToolboxAlert[], source: string) => (source === 'all' ? list : list.filter((a) => a.source === source))

/** Where each notification sits on the summary's little timeline (0 = `hours` ago, 1 = now); older ones are left out. */
export function timelineDots(times: number[], now: number, hours = 12): number[] {
  const span = hours * 3600_000
  return times.filter((t) => t <= now && now - t <= span).map((t) => Math.round((1 - (now - t) / span) * 1000) / 1000)
}

// ---------- AI work ----------

export type AiItem = {
  key: string
  /** A hand-off Watson started (it can be stopped) or one of your own coding sessions (never stopped from here). */
  kind: 'handoff' | 'coding'
  agent: string
  /** What AgentMark draws (Codex → ChatGPT's mark). */
  mark: string
  project?: string
  task: string
  /** The last three steps, oldest first (the newest is drawn bold). */
  steps: string[]
  startedAt?: number
  jobId?: string
}

type JobIn = { jobId: string; agent: string; prompt: string; status: string; reply?: string; startedAt?: number; via?: string; chat?: string }
type SessionIn = { kind: string; name: string; id: string; project: string; task?: string; working: boolean; startedAt?: number; lastAt: number; said?: string; steps?: { at: number; text: string }[] }

const LIVE = ['confirming', 'choosing', 'sending', 'waiting', 'reading']
const JOB_STEP: Record<string, string> = { confirming: 'Waiting for your OK', choosing: 'Pick a chat', sending: 'Typing your request', waiting: 'Working on it', reading: 'Reading the answer' }

const oneLine = (t: string, n: number) => {
  const s = t.replace(/\s+/g, ' ').trim()
  return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s
}

/** The newest line of an answer as it's being written. */
function lastLine(reply?: string): string | undefined {
  const lines = (reply ?? '').split('\n').map((l) => l.replace(/^[#>*\-\s`]+/, '').trim()).filter((l) => l.length > 2)
  return lines.length ? oneLine(lines[lines.length - 1], 90) : undefined
}

/** Live hand-offs first (newest first), then your coding sessions that are working. */
export function aiItems(jobs: JobIn[], sessions: SessionIn[]): AiItem[] {
  const out: AiItem[] = []
  for (const j of [...jobs].reverse()) {
    if (!LIVE.includes(j.status)) continue
    const steps = ['Sent by Watson', JOB_STEP[j.status] ?? j.status]
    const line = j.status === 'waiting' || j.status === 'reading' ? lastLine(j.reply) : undefined
    if (line) steps.push(line)
    out.push({ key: `job-${j.jobId}`, kind: 'handoff', agent: j.agent, mark: j.agent, ...(j.chat ? { project: j.chat } : j.via ? { project: j.via } : {}), task: oneLine(j.prompt, 140), steps: steps.slice(-3), ...(j.startedAt ? { startedAt: j.startedAt } : {}), jobId: j.jobId })
  }
  for (const s of [...sessions].filter((x) => x.working).sort((a, b) => b.lastAt - a.lastAt)) {
    const steps = (s.steps ?? []).map((x) => oneLine(x.text, 90))
    if (!steps.length && s.said) steps.push(oneLine(s.said, 90))
    out.push({ key: `coding-${s.id}`, kind: 'coding', agent: s.name, mark: s.kind === 'codex' ? 'ChatGPT' : s.name, project: s.project, task: oneLine(s.task ?? 'Working', 140), steps: steps.slice(-3), ...(s.startedAt ? { startedAt: s.startedAt } : {}) })
  }
  return out
}

/** Finished AI work for when nothing is running: the last few hand-offs and coding sessions, newest first. */
export type DoneItem = { key: string; agent: string; mark: string; task: string; ok: boolean; at: number; line?: string; project?: string }
export function recentAi(jobs: (JobIn & { endedAt?: number; error?: string })[], sessions: (SessionIn & { lastAt: number })[], n = 4): DoneItem[] {
  const out: DoneItem[] = []
  for (const j of jobs) {
    if (!['done', 'failed'].includes(j.status) || !j.endedAt) continue
    // Called off before anything was typed: nothing to show.
    if (/^(Cancelled|Not sent)/.test(j.error ?? '')) continue
    const line = lastLine(j.reply)
    out.push({ key: `job-${j.jobId}`, agent: j.agent, mark: j.agent, task: oneLine(j.prompt, 140), ok: j.status === 'done', at: j.endedAt, ...(line ? { line } : {}), ...(j.chat ? { project: j.chat } : {}) })
  }
  for (const x of sessions) {
    if (x.working || !x.lastAt) continue
    out.push({ key: `coding-${x.id}`, agent: x.name, mark: x.kind === 'codex' ? 'ChatGPT' : x.name, task: oneLine(x.task ?? 'Coding session', 140), ok: true, at: x.lastAt, ...(x.said ? { line: oneLine(x.said, 120) } : {}), ...(x.project ? { project: x.project } : {}) })
  }
  return out.sort((a, b) => b.at - a.at).slice(0, n)
}

// ---------- Words ----------

/** "now", "4 min", "2 h", "3 d" (short, for rows). */
export function agoShort(at: number, now: number): string {
  const m = Math.floor(Math.max(0, now - at) / 60_000)
  if (m < 1) return 'now'
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  return h < 24 ? `${h} h` : `${Math.floor(h / 24)} d`
}

/** Elapsed time on a working AI: "0:42", "12:05", "1:02:10". */
export function elapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

/** Where today's temperature sits between the low and the high (0–1), for the weather card's bar. */
export function tempAt(low: number, high: number, now: number): number {
  if (!(high > low)) return 0.5
  return Math.min(1, Math.max(0, (now - low) / (high - low)))
}

/** The quick timers the Timer tab offers (minutes). */
export const QUICK_TIMERS = [5, 10, 25] as const
/** Documents forms often ask for: the empty shelf offers to keep them within reach (references only, never read). */
export const KEEP_HANDY = ['Resume', 'Passport', "Driver's license", 'Social Security card', 'Insurance card'] as const

/** The timer page's one-tap lengths, in minutes. */
export const TIMER_PRESETS = [1, 3, 5, 10, 15, 25, 45, 60] as const

/**
 * A month as calendar cells, weeks starting on Sunday: `null` for the blanks before the 1st, then each day's number.
 * Rows are filled to whole weeks.
 */
export function monthCells(year: number, month: number): (number | null)[] {
  const first = new Date(year, month, 1).getDay()
  const days = new Date(year, month + 1, 0).getDate()
  const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)]
  while (cells.length % 7) cells.push(null)
  return cells
}

/** Day numbers of `month` that have an event (an event over several days marks each of them). */
export function busyDays(events: { start: number; end: number }[], year: number, month: number): Set<number> {
  const out = new Set<number>()
  const m0 = new Date(year, month, 1).getTime()
  const m1 = new Date(year, month + 1, 1).getTime()
  for (const e of events) {
    if (e.end <= m0 || e.start >= m1) continue
    const from = Math.max(e.start, m0)
    const to = Math.min(e.end, m1)
    for (let d = new Date(from); d.getTime() < to || d.getTime() === from; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
      if (d.getTime() >= m1) break
      out.add(d.getDate())
      if (to <= from) break
    }
  }
  return out
}

// ---------- Home cards: their order (long-press and drag to move) ----------

export const TOOLBOX_CARDS = ['music', 'ai', 'weather', 'clock'] as const
export type ToolboxCard = (typeof TOOLBOX_CARDS)[number]

/** A saved order made whole: unknown or repeated names dropped, missing cards added at the end. */
export function cardOrder(saved: unknown): ToolboxCard[] {
  const known = new Set<string>(TOOLBOX_CARDS)
  const out: ToolboxCard[] = []
  for (const k of Array.isArray(saved) ? saved : []) if (typeof k === 'string' && known.has(k) && !out.includes(k as ToolboxCard)) out.push(k as ToolboxCard)
  for (const k of TOOLBOX_CARDS) if (!out.includes(k)) out.push(k)
  return out
}

/** `key` taken out and put at slot `to`. */
export function moveCard<T>(order: T[], key: T, to: number): T[] {
  const rest = order.filter((k) => k !== key)
  rest.splice(Math.max(0, Math.min(to, rest.length)), 0, key)
  return rest
}

/** The slot whose centre is nearest to `x` (slot centres in screen order). */
export function nearestSlot(centres: number[], x: number): number {
  let best = 0
  centres.forEach((c, i) => Math.abs(c - x) < Math.abs(centres[best] - x) && (best = i))
  return best
}
