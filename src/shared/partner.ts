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
  /** The name `AgentMark` draws (the maker's logo). */
  mark: string
  /** Sites its sign-in may pass through (those open inside the panel; any other link opens in the browser). */
  signIn: string[]
}

export const PARTNERS: Record<PartnerId, Partner> = {
  duet: { id: 'duet', name: 'Claude Duet', maker: 'Anthropic', url: 'https://claude.ai/messages', mark: 'Claude', signIn: ['claude.ai', 'anthropic.com', 'accounts.google.com', 'appleid.apple.com'] },
  dots: { id: 'dots', name: 'Dots', maker: 'OpenAI', url: 'https://chatgpt.com/', mark: 'ChatGPT', signIn: ['chatgpt.com', 'openai.com', 'auth.openai.com', 'accounts.google.com', 'appleid.apple.com', 'login.microsoftonline.com'] },
  grok: { id: 'grok', name: 'Grok', maker: 'xAI', url: 'https://grok.com/', mark: 'Grok', signIn: ['grok.com', 'x.ai', 'accounts.x.ai', 'x.com', 'accounts.google.com', 'appleid.apple.com'] },
  muse: { id: 'muse', name: 'Muse', maker: 'Meta', url: 'https://muse.ai/', mark: 'Meta', signIn: ['muse.ai', 'meta.com', 'meta.ai', 'facebook.com', 'instagram.com', 'accounts.google.com'] },
}

export const PARTNER_IDS = Object.keys(PARTNERS) as PartnerId[]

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
export function partnerLine(id: string | null | undefined): string {
  const p = partnerOf(id)
  if (!p) return ''
  return `The user's personal agent is ${p.name} (${p.maker}), one click away beside you in the notch. It is better than you at ${PARTNER_DOES.slice(0, 4).join(', ')}: for those, say so in one short line and offer to hand it over (the user can also press "Hand to ${p.name}"). You stay best at everything on this Mac: ${WATSON_DOES.slice(0, 4).join('; ')}.`
}

/** The text that goes into the agent's message box: the user's words, else Watson's latest answer, trimmed. */
export function handText(typed: string, lastAnswer: string | undefined): string {
  const t = typed.trim()
  if (t) return t.slice(0, 8000)
  return (lastAnswer ?? '').trim().slice(0, 8000)
}
