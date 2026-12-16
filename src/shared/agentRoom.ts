// The AI agents room on the dashboard: one desk per AI, a little worker at each, posed by what its
// latest hand-off is doing. Pure (no Electron, no DOM) so the poses, desks and token estimates are
// unit-tested. Token counts are estimates from the text Watson typed and read back: the AI apps
// don't show their own counts.

import type { CodingKind, Step } from './codingAgents'
import type { DelegationData } from './types'

export type Pose =
  /** Nothing to do (or long done). */
  | 'idle'
  /** Watson's request card is on its way: the worker grabs it. */
  | 'grab'
  /** Sent, no answer text yet. */
  | 'thinking'
  /** Answer text is coming in. */
  | 'typing'
  /** Watson is reading the answer it handed back. */
  | 'handing'
  /** Just finished (a few seconds). */
  | 'cheer'
  /** The last hand-off failed (for a minute). */
  | 'stuck'
  /** The AI asked you something (a question, an approval). */
  | 'asking'
  /** Waiting for your OK on Watson's Send card, or for you to pick a chat. */
  | 'waitingOnYou'

/**
 * What a worker does while it has nothing to do. Situations pick it: turned off = away, night or a long
 * quiet spell = asleep, your music playing = vibing to it, just finished = a coffee, never asked = waving
 * hello, otherwise a game or a book (taking turns every 15 minutes, different per desk).
 */
export type Activity = 'sleeping' | 'gaming' | 'reading' | 'coffee' | 'music' | 'away' | 'hello'

export type RoomContext = {
  /** Your music is playing (Spotify or Music): idle workers put headphones on. */
  musicPlaying?: boolean
  /** Coding agents you run yourself (Claude Code, Codex…): their work shows at that AI's desk. */
  coding?: CodingWork[]
  /** Agents driving the Mac right now (the watch light): desk id → what it's called ("Skydive"). */
  driving?: Record<string, string>
}

/** A coding agent's session as the room sees it (UIState.coding.sessions). */
export type CodingWork = {
  kind: CodingKind
  name: string
  id: string
  project: string
  task?: string
  working: boolean
  startedAt?: number
  lastAt: number
  tokens: number
  model?: string
  said?: string
  steps?: Step[]
}

/** Which desk a coding agent sits at: Claude Code is Claude, Codex is ChatGPT; Cursor gets its own. */
export const CODING_DESK: Record<CodingKind, { id: string; name: string }> = {
  'claude-code': { id: 'claude', name: 'Claude' },
  codex: { id: 'chatgpt', name: 'ChatGPT' },
  copilot: { id: 'copilot', name: 'Copilot' },
  cursor: { id: 'cursor', name: 'Cursor' },
}

export type RoomJob = DelegationData & { at?: number }

export type Desk = {
  id: string
  name: string
  pose: Pose
  /** The job the desk shows (the live one, else the newest). */
  job: RoomJob | null
  /** Hand-offs started today. */
  today: number
  /** Estimated tokens today: typed to it, read back from it. */
  tokens: { sent: number; received: number }
  enabled: boolean
  /** What it does while idle (only when `pose` is 'idle'). */
  activity?: Activity
  /** The line over its desk ('' = none). */
  say: string
  /** Your own coding sessions at this desk (working first, then newest). */
  coding?: CodingWork[]
  /** The pose comes from a coding session, not a Watson hand-off. */
  fromCoding?: boolean
  /** It's using your Mac right now (the watch light): the name it goes by ("Skydive"). */
  driving?: string
}

/** The ones the owner uses most get the front desks; everything else follows by name. */
export const FRONT_DESKS = ['claude-duet', 'claude', 'chatgpt', 'gemini']

export const CHEER_MS = 8_000
const STUCK_MS = 60_000

/** ~4 characters a token for English text: close enough for a meter, never shown as exact. */
export function estimateTokens(text: string | undefined | null): number {
  const t = (text ?? '').trim()
  return t ? Math.max(1, Math.round(t.length / 4)) : 0
}

/** What Watson typed into the AI: the request, plus the Brain's context paragraph when it went along. */
export function sentText(j: RoomJob): string {
  return [j.prompt, j.context].filter(Boolean).join('\n\n')
}

export function jobTokens(j: RoomJob): { sent: number; received: number } {
  return { sent: estimateTokens(sentText(j)), received: estimateTokens(j.reply) }
}

/** "1.2k", "860", "12k". */
export function formatTokens(n: number): string {
  if (n < 1000) return String(n)
  const k = n / 1000
  return `${k < 10 ? k.toFixed(1).replace(/\.0$/, '') : Math.round(k)}k`
}

const live = (s: DelegationData['status']) => s !== 'done' && s !== 'failed'
const LIVE_POSE = new Set<Pose>(['grab', 'thinking', 'typing', 'handing', 'waitingOnYou'])

/** The worker's pose for one job. `asking`: the AI has an open question for you. */
export function poseOf(j: RoomJob | null, now: number, asking = false): Pose {
  if (asking) return 'asking'
  if (!j) return 'idle'
  switch (j.status) {
    case 'confirming':
    case 'choosing':
      return 'waitingOnYou'
    case 'sending':
      return 'grab'
    case 'waiting':
      return j.reply?.trim() ? 'typing' : 'thinking'
    case 'reading':
      return 'handing'
    case 'failed':
      return now - (j.endedAt ?? j.at ?? 0) < STUCK_MS ? 'stuck' : 'idle'
    case 'done':
      return now - (j.endedAt ?? j.at ?? 0) < CHEER_MS ? 'cheer' : 'idle'
  }
  return 'idle'
}

/** What the worker says over its desk, in a couple of words. */
export function caption(p: Pose): string {
  switch (p) {
    case 'grab':
      return 'Got it!'
    case 'thinking':
      return 'Thinking…'
    case 'typing':
      return 'Writing…'
    case 'handing':
      return 'Here you go'
    case 'cheer':
      return 'Done!'
    case 'stuck':
      return 'Hit a snag'
    case 'asking':
      return 'Need you!'
    case 'waitingOnYou':
      return 'Your OK?'
    default:
      return ''
  }
}

const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString()

const MIN = 60_000
const HOUR = 60 * MIN

/** A steady number per desk, so two desks don't do the same thing at the same time. */
function seed(id: string): number {
  let h = 7
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return h
}

/** The idle worker's activity for this moment (pure: same desk, same time, same answer). */
export function idleActivity(d: { id: string; enabled: boolean; job: RoomJob | null; coding?: CodingWork[] }, now: number, ctx: RoomContext = {}): Activity {
  if (!d.enabled && !d.coding?.length) return 'away'
  const hour = new Date(now).getHours()
  if (hour >= 23 || hour < 6) return 'sleeping'
  if (!d.job) return 'hello'
  const quiet = now - (d.job.endedAt ?? d.job.at ?? d.job.startedAt ?? now)
  if (ctx.musicPlaying) return 'music'
  if (quiet < 20 * MIN) return 'coffee'
  const slot = Math.floor(now / (15 * MIN)) + seed(d.id)
  // A long quiet spell: mostly asleep, sometimes a game or a book.
  const pool: Activity[] = quiet > 6 * HOUR ? ['sleeping', 'gaming', 'sleeping', 'reading'] : ['gaming', 'reading', 'gaming', 'reading', 'coffee']
  return pool[slot % pool.length]
}

export function activityCaption(a: Activity, today = 0): string {
  switch (a) {
    case 'sleeping':
      return 'Zzz…'
    case 'gaming':
      return 'Playing a game'
    case 'reading':
      return 'Reading'
    case 'coffee':
      return today >= 6 ? 'Refueling…' : 'Coffee break'
    case 'music':
      return 'Vibing ♪'
    case 'away':
      return 'Day off'
    case 'hello':
      return 'Hi there!'
  }
}

/** The line over a desk: the pose's word, made to fit the moment (a race, a long think, a busy day). */
export function deskCaption(d: Pick<Desk, 'pose' | 'job' | 'today' | 'activity' | 'fromCoding' | 'driving'>, now: number, rivals: string[] = []): string {
  if (d.driving) return 'Using your Mac'
  if (d.pose === 'idle') return d.activity ? activityCaption(d.activity, d.today) : ''
  if (d.fromCoding) return d.pose === 'cheer' ? 'Done!' : d.pose === 'thinking' ? 'Thinking…' : 'Coding…'
  const j = d.job
  const since = j ? now - (j.startedAt ?? j.at ?? now) : 0
  if ((d.pose === 'thinking' || d.pose === 'typing') && rivals.length) return `Racing ${rivals[0]}!`
  if (d.pose === 'thinking' && since > 3 * MIN) return 'Deep in thought…'
  if (d.pose === 'typing' && (j?.reply?.length ?? 0) > 2000) return 'Writing a lot…'
  if (d.pose === 'cheer' && d.today >= 5) return `Done! #${d.today} today`
  return caption(d.pose)
}

/**
 * One desk per AI: the enabled ones (with Claude Duet when the Claude app is on), plus any AI that
 * worked today even if it was turned off since. Front desks first, then by name. `jobs` oldest first
 * (history order); `live` are the jobs in the current UI state, which win over history copies.
 */
export function desks(agents: { id: string; name: string }[], jobs: RoomJob[], now: number, asking: Set<string> = new Set(), liveJobs: RoomJob[] = [], ctx: RoomContext = {}): Desk[] {
  const byId = new Map<string, Desk>()
  const add = (id: string, name: string, enabled: boolean) => {
    if (!byId.has(id)) byId.set(id, { id, name, pose: 'idle', job: null, today: 0, tokens: { sent: 0, received: 0 }, enabled, say: '' })
    return byId.get(id)!
  }
  for (const a of agents) add(a.id, a.name, true)
  for (const id of Object.keys(ctx.driving ?? {})) add(id, ctx.driving![id] === 'Skydive' ? 'ChatGPT' : ctx.driving![id], false)
  const latest = new Map<string, RoomJob>()
  const merged = new Map<string, RoomJob>()
  for (const j of jobs) merged.set(j.jobId, j)
  for (const j of liveJobs) merged.set(j.jobId, { ...merged.get(j.jobId), ...j })
  for (const j of merged.values()) {
    const at = j.at ?? j.startedAt ?? now
    const today = sameDay(at, now)
    if (!byId.has(j.agentId) && !today && !live(j.status)) continue
    const d = add(j.agentId, j.agent.replace(/\s*\(web\)$/i, ''), false)
    if (today) {
      d.today++
      const t = jobTokens(j)
      d.tokens.sent += t.sent
      d.tokens.received += t.received
    }
    const prev = latest.get(j.agentId)
    // A live job always wins the desk; otherwise the newest.
    if (!prev || (live(j.status) && !live(prev.status)) || (live(j.status) === live(prev.status) && at >= (prev.at ?? prev.startedAt ?? 0))) latest.set(j.agentId, j)
  }
  // Your own coding sessions sit at their AI's desk (a desk of its own when Watson doesn't hand off to it).
  for (const c of ctx.coding ?? []) {
    const seat = CODING_DESK[c.kind]
    if (!seat) continue
    const d = add(seat.id, seat.name, false)
    ;(d.coding ??= []).push(c)
  }
  for (const d of byId.values()) {
    d.coding?.sort((a, b) => Number(b.working) - Number(a.working) || b.lastAt - a.lastAt)
    d.job = latest.get(d.id) ?? null
    d.pose = poseOf(d.job, now, asking.has(d.id))
    // A Watson hand-off in progress wins; otherwise a coding session at work shows (or just finished: a cheer).
    const c = d.coding?.[0]
    if (c && !LIVE_POSE.has(d.pose) && d.pose !== 'asking') {
      const last = c.steps?.at(-1)?.text
      if (c.working) {
        d.pose = !last || last === 'Thinking' ? 'thinking' : 'typing'
        d.fromCoding = true
      } else if (now - c.lastAt < CHEER_MS && d.pose === 'idle') {
        d.pose = 'cheer'
        d.fromCoding = true
      }
    }
    // Driving the Mac (Skydive, Claude's agent…) beats everything but a question waiting for you.
    const driver = ctx.driving?.[d.id]
    if (driver && d.pose !== 'asking') {
      d.pose = 'typing'
      d.driving = driver
    }
    if (d.pose === 'idle') d.activity = idleActivity(d, now, ctx)
  }
  // Asked together ("ask Claude and Grok"): each one races the others while they work.
  for (const d of byId.values()) {
    const g = d.job && live(d.job.status) ? d.job.groupId : undefined
    const rivals = g ? [...byId.values()].filter((o) => o !== d && o.job?.groupId === g && live(o.job.status)).map((o) => o.name) : []
    d.say = deskCaption(d, now, rivals)
  }
  const rank = (id: string) => {
    const i = FRONT_DESKS.indexOf(id)
    return i < 0 ? FRONT_DESKS.length : i
  }
  return [...byId.values()].sort((a, b) => rank(a.id) - rank(b.id) || a.name.localeCompare(b.name))
}

/** A desk's jobs, newest first. */
export function deskJobs(id: string, jobs: RoomJob[]): RoomJob[] {
  return jobs.filter((j) => j.agentId === id).sort((a, b) => (b.at ?? b.startedAt ?? 0) - (a.at ?? a.startedAt ?? 0))
}

/** The worker's look: hoodie colour and accessory, by AI (our own little characters, not mascots). */
export type Look = { hoodie: string; trim: string; hair: string; skin: string; extra: 'headset' | 'glasses' | 'cap' | 'clip' | 'beanie' | 'none'; long: boolean }

const LOOKS: Record<string, Look> = {
  'claude-duet': { hoodie: '#C8623F', trim: '#F1A27E', hair: '#3B2A22', skin: '#E9B892', extra: 'headset', long: false },
  claude: { hoodie: '#D97757', trim: '#F5C7AE', hair: '#6B4A35', skin: '#F0C7A4', extra: 'beanie', long: true },
  chatgpt: { hoodie: '#10A37F', trim: '#8EE0C8', hair: '#1F1F24', skin: '#D9A57E', extra: 'glasses', long: false },
  gemini: { hoodie: '#5B7FE8', trim: '#C9B6F2', hair: '#2B2440', skin: '#F2CFAE', extra: 'clip', long: true },
  grok: { hoodie: '#2A2A2E', trim: '#BDBDC4', hair: '#D8D8DE', skin: '#E7BE9A', extra: 'cap', long: false },
  perplexity: { hoodie: '#1C8A99', trim: '#9FE3EC', hair: '#40302A', skin: '#C99671', extra: 'glasses', long: false },
  copilot: { hoodie: '#2B78D0', trim: '#9CC8F5', hair: '#5A3B2A', skin: '#F2CBA8', extra: 'cap', long: true },
  deepseek: { hoodie: '#4D6BFE', trim: '#B9C6FF', hair: '#151A2E', skin: '#EBC19D', extra: 'none', long: false },
  'meta-ai': { hoodie: '#0467DF', trim: '#9CC4F7', hair: '#7A5233', skin: '#B9835E', extra: 'none', long: true },
  'le-chat': { hoodie: '#FA520F', trim: '#FFC2A3', hair: '#2E2420', skin: '#F0C9A6', extra: 'beanie', long: false },
}

const FALLBACK: Look[] = [
  { hoodie: '#7C6BD6', trim: '#CFC6F7', hair: '#2E2638', skin: '#EDC4A0', extra: 'none', long: false },
  { hoodie: '#D6577A', trim: '#F6B9CA', hair: '#3A2620', skin: '#D8A27C', extra: 'clip', long: true },
  { hoodie: '#3FA36B', trim: '#ABE5C3', hair: '#5E3F2A', skin: '#F1CDAA', extra: 'cap', long: false },
]

/** "Claude (web)" and the "claude" app share a worker; unknown apps get a steady pick from their name. */
export function lookOf(id: string, name = id): Look {
  const key = id.replace(/-web$/, '')
  if (LOOKS[key]) return LOOKS[key]
  const byName = Object.entries(LOOKS).find(([k]) => name.toLowerCase().replace(/\s+/g, '-').startsWith(k))
  if (byName) return byName[1]
  let h = 0
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return FALLBACK[h % FALLBACK.length]
}

/** An AI's chats as Watson knows them from its requests: newest first, with how many went into each. */
export function chatGroups(jobs: RoomJob[]): { title: string; count: number; at: number; live: boolean }[] {
  const m = new Map<string, { title: string; count: number; at: number; live: boolean }>()
  for (const j of jobs) {
    const title = j.chat?.trim()
    if (!title) continue
    const at = j.at ?? j.startedAt ?? 0
    const g = m.get(title) ?? { title, count: 0, at: 0, live: false }
    g.count++
    g.at = Math.max(g.at, at)
    g.live ||= live(j.status)
    m.set(title, g)
  }
  return [...m.values()].sort((a, b) => b.at - a.at)
}

const words = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/**
 * Worth saying which chat a request went into: not when the chat is just named after the request itself (a new
 * chat titles itself from its first message, "Make the hero headline on…").
 */
export function chatWorthShowing(chat: string | undefined, prompt: string): boolean {
  const c = words((chat ?? '').replace(/(…|\.\.\.)$/, ''))
  if (!c) return false
  const p = words(prompt)
  return !(p.startsWith(c) || c.startsWith(p.slice(0, Math.max(12, c.length))))
}

/** The watch light's list as the room sees it: desk id → the name it goes by ("Skydive"). */
export function drivingFrom(list: readonly { desk?: string; name: string }[] | undefined): Record<string, string> | undefined {
  const out: Record<string, string> = {}
  for (const w of list ?? []) if (w.desk) out[w.desk] = w.name
  return Object.keys(out).length ? out : undefined
}
