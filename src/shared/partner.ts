// A personal agent beside Watson in the notch (setting `partnerAgent`). Two doors: Watson's face opens Watson's own chat,
// the agent's logo opens the agent's real web app in a phone-sized panel hanging from the notch. Both can be open side by
// side, and text moves between them only when the user presses a button (nothing is ever sent by itself).
// Pure rules, unit-tested (tests/partner.test.ts).

export type PartnerId = 'duet' | 'dots' | 'grok' | 'muse'

export interface Partner {
  id: PartnerId
  /** What the user calls it. */
  name: string
  /** Who makes it (shown under the name). */
  maker: string
  /** Its web app: at a phone's width the site lays itself out like the phone app. */
  url: string
  /** One line on what it's like (setup, Settings). */
  pitch: string
  /** Its brand colour: the door's ring and glow, the panel bar's tint. */
  tint: string
  /** The name `AgentMark` draws (the maker's logo). */
  mark: string
  /** Sites its sign-in may pass through (those open inside the panel; any other link opens in the browser). */
  signIn: string[]
}

export const PARTNERS: Record<PartnerId, Partner> = {
  duet: { id: 'duet', name: 'Claude Duet', maker: 'Anthropic', url: 'https://claude.ai/messages', pitch: 'Anthropic’s agent: careful, great with writing and email', tint: '#D97757', mark: 'Claude Duet', signIn: ['claude.ai', 'anthropic.com', 'accounts.google.com', 'appleid.apple.com'] },
  dots: { id: 'dots', name: 'Dots', maker: 'OpenAI', url: 'https://chatgpt.com/', pitch: 'OpenAI’s agent inside ChatGPT: research, plans, bookings', tint: '#E8E8E8', mark: 'OpenAI', signIn: ['chatgpt.com', 'openai.com', 'auth.openai.com', 'accounts.google.com', 'appleid.apple.com', 'login.microsoftonline.com'] },
  grok: { id: 'grok', name: 'Grok Bot', maker: 'xAI', url: 'https://grok.com/', pitch: 'xAI’s agent: fast, up to the minute on the news', tint: '#C9D1D9', mark: 'Grok Bot', signIn: ['grok.com', 'x.ai', 'accounts.x.ai', 'x.com', 'accounts.google.com', 'appleid.apple.com'] },
  muse: { id: 'muse', name: 'Muse', maker: 'Meta', url: 'https://muse.ai/', pitch: 'Meta’s agent: friendly, good with plans and people', tint: '#1E7BFF', mark: 'Muse', signIn: ['muse.ai', 'meta.com', 'meta.ai', 'facebook.com', 'instagram.com', 'accounts.google.com'] },
}

export const PARTNER_IDS = Object.keys(PARTNERS) as PartnerId[]

/** Up to three agents can sit beside Watson (more would crowd the notch). */
export const MAX_PARTNERS = 3

/**
 * The agents the user chose, in their order (setting `partnerAgents`; the older single `partnerAgent` is read once as a
 * list of one). Unknown ids and repeats are dropped; at most MAX_PARTNERS.
 */
export function chosenPartners(s: { partnerAgents?: unknown; partnerAgent?: unknown }): PartnerId[] {
  const raw = Array.isArray(s.partnerAgents) ? s.partnerAgents : s.partnerAgent && s.partnerAgent !== 'none' ? [s.partnerAgent] : []
  const out: PartnerId[] = []
  for (const id of raw) if (typeof id === 'string' && id in PARTNERS && !out.includes(id as PartnerId)) out.push(id as PartnerId)
  return out.slice(0, MAX_PARTNERS)
}

/** Adds an agent at the end, or takes it away if it's there; a fourth is refused (the list stays as it was). */
export function togglePartner(list: PartnerId[], id: PartnerId): PartnerId[] {
  if (list.includes(id)) return list.filter((x) => x !== id)
  return list.length >= MAX_PARTNERS ? list : [...list, id]
}

export function partnerOf(id: string | null | undefined): Partner | null {
  return id && id in PARTNERS ? PARTNERS[id as PartnerId] : null
}

/** A link inside the panel stays there only on the agent's own sites and its sign-in pages (https only). */
export function staysInPanel(p: Partner, url: string): boolean {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return false
  }
  if (u.protocol !== 'https:') return false
  const host = u.hostname.toLowerCase()
  return p.signIn.some((d) => host === d || host.endsWith(`.${d}`))
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export const PANEL_W = 400
const GAP = 10

/**
 * Where the two panels hang under the notch: one open = centred under it; both = Watson on the left, the agent on the
 * right, the seam under the notch's centre. Phone proportions, never taller than the screen allows.
 */
export function hangRects(notch: Rect, work: Rect, open: { watson: boolean; partner: boolean }): { watson?: Rect; partner?: Rect } {
  const cx = notch.x + notch.width / 2
  const top = Math.max(work.y + 6, notch.y + notch.height + 6)
  const height = Math.round(Math.max(360, Math.min(780, work.y + work.height - top - 14)))
  const w = Math.round(Math.min(PANEL_W, (work.width - 3 * GAP) / (open.watson && open.partner ? 2 : 1)))
  const clampX = (x: number) => Math.round(Math.max(work.x + GAP, Math.min(work.x + work.width - w - GAP, x)))
  if (open.watson && open.partner) {
    return {
      watson: { x: clampX(cx - w - GAP / 2), y: top, width: w, height },
      partner: { x: clampX(cx + GAP / 2), y: top, width: w, height },
    }
  }
  const one = { x: clampX(cx - w / 2), y: top, width: w, height }
  return { ...(open.watson ? { watson: one } : {}), ...(open.partner ? { partner: one } : {}) }
}

/**
 * Who does it best (the system prompt's split, also shown in Settings). Watson: the Mac itself. The personal agent: the
 * internet: inbox triage and replies, research, bookings, its own connected accounts, long jobs that run while you're away.
 */
export const WATSON_DOES = [
  'your screen and the app in front',
  'Apple Reminders, Notes, Calendar, Contacts and Messages',
  'files, folders, windows and menus on this Mac',
  'music, timers, recordings and your dashboard',
  'handing a subject to your AI apps and reporting back',
]

export const PARTNER_DOES = ['reading and sorting your email', 'research on the web', 'bookings and shopping (with your OK)', 'your online accounts it connects to', 'long jobs while you’re away']

/** One line for Watson's system prompt (built only from settings, so the prompt cache holds). */
/**
 * Where a personal agent's news goes, by the same rules as other notifications (the door's dot always updates):
 * notifications off or a quiet Focus = only the dot; Watson hidden = one Mac notification (the island can't show it);
 * Watson busy talking, listening or waiting on a card = held until it's free; else the island.
 */
export type AgentNoteWhere = 'island' | 'mac' | 'hold' | 'dot'
export function agentNoteWhere(c: { alerts: 'on' | 'off'; quiet: boolean; hidden: boolean; busy: boolean }): AgentNoteWhere {
  if (c.alerts === 'off' || c.quiet) return 'dot'
  if (c.hidden) return 'mac'
  return c.busy ? 'hold' : 'island'
}

export function partnerLine(ids: string | string[] | null | undefined): string {
  const list = (Array.isArray(ids) ? ids : [ids]).map(partnerOf).filter((p): p is Partner => Boolean(p))
  if (!list.length) return ''
  const names = list.map((p) => `${p.name} (${p.maker}, id ${p.id})`).join(', ')
  const who = list.length === 1 ? `The user's personal agent is ${names}` : `The user's personal agents are ${names}`
  return `${who}, one click away beside you in the notch. They are better than you at ${PARTNER_DOES.slice(0, 4).join(', ')}: hand those to ${list.length === 1 ? 'it' : 'the one the user names (else the first)'} with hand_to_agent (it opens beside the notch with the request typed in; the user presses Send there) and say so in one short line, instead of doing them yourself. When the user names one of them, use hand_to_agent, never delegate (delegate is for the AI apps on the Mac). You stay best at everything on this Mac: ${WATSON_DOES.slice(0, 4).join('; ')}.`
}

/** The text that goes into the agent's message box: the user's words, else Watson's latest answer, trimmed. */
export function handText(typed: string, lastAnswer: string | undefined): string {
  const t = typed.trim()
  if (t) return t.slice(0, 8000)
  return (lastAnswer ?? '').trim().slice(0, 8000)
}
