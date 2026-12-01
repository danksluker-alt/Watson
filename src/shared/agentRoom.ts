// The AI agents room on the dashboard: one desk per AI, a little worker at each, posed by what its
// latest hand-off is doing. Pure (no Electron, no DOM) so the poses, desks and token estimates are
// unit-tested. Token counts are estimates from the text Watson typed and read back: the AI apps
// don't show their own counts.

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
}

/** The ones the owner uses most get the front desks; everything else follows by name. */
export const FRONT_DESKS = ['claude-duet', 'claude', 'chatgpt', 'gemini']

const CHEER_MS = 8_000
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

/**
 * One desk per AI: the enabled ones (with Claude Duet when the Claude app is on), plus any AI that
 * worked today even if it was turned off since. Front desks first, then by name. `jobs` oldest first
 * (history order); `live` are the jobs in the current UI state, which win over history copies.
 */
export function desks(agents: { id: string; name: string }[], jobs: RoomJob[], now: number, asking: Set<string> = new Set(), liveJobs: RoomJob[] = []): Desk[] {
  const byId = new Map<string, Desk>()
  const add = (id: string, name: string, enabled: boolean) => {
    if (!byId.has(id)) byId.set(id, { id, name, pose: 'idle', job: null, today: 0, tokens: { sent: 0, received: 0 }, enabled })
    return byId.get(id)!
  }
  for (const a of agents) add(a.id, a.name, true)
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
  for (const d of byId.values()) {
    d.job = latest.get(d.id) ?? null
    d.pose = poseOf(d.job, now, asking.has(d.id))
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
