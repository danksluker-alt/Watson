// A personal agent beside Watson in the notch (setting `partnerAgent`). Two doors: Watson's face opens Watson's own chat,
// the agent's logo opens the agent's real web app in a phone-sized panel hanging from the notch. Both can be open side by
// side, and text moves between them only when the user presses a button (nothing is ever sent by itself).
// Pure rules, unit-tested (tests/partner.test.ts).

export type PartnerId = 'duet' | 'dots' | 'grok' | 'muse' | 'chatgpt' | 'claude' | 'gemini' | 'perplexity'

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
  chatgpt: { id: 'chatgpt', name: 'ChatGPT', maker: 'OpenAI', url: 'https://chatgpt.com/', pitch: 'Reasoning, learning, writing and visual explanations', tint: '#10A37F', mark: 'ChatGPT', signIn: ['chatgpt.com', 'openai.com', 'auth.openai.com', 'accounts.google.com', 'appleid.apple.com', 'login.microsoftonline.com'] },
  claude: { id: 'claude', name: 'Claude', maker: 'Anthropic', url: 'https://claude.ai/new', pitch: 'Careful reasoning, writing and code', tint: '#D97757', mark: 'Claude', signIn: ['claude.ai', 'anthropic.com', 'accounts.google.com', 'appleid.apple.com'] },
  gemini: { id: 'gemini', name: 'Gemini', maker: 'Google', url: 'https://gemini.google.com/app', pitch: 'Fresh information from Google', tint: '#4C8DF6', mark: 'Gemini', signIn: ['gemini.google.com', 'accounts.google.com', 'google.com'] },
  perplexity: { id: 'perplexity', name: 'Perplexity', maker: 'Perplexity', url: 'https://www.perplexity.ai/', pitch: 'Research with sources', tint: '#20B8CD', mark: 'Perplexity', signIn: ['perplexity.ai', 'www.perplexity.ai', 'accounts.google.com', 'appleid.apple.com'] },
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

/** Which AI app's account an agent lives in: it uses that app's connectors (Claude Duet = Claude's Gmail, and so on). */
export const PARTNER_HOME: Record<PartnerId, string> = { duet: 'claude', dots: 'chatgpt', grok: 'grok', muse: 'meta-ai', chatgpt: 'chatgpt', claude: 'claude', gemini: 'gemini', perplexity: 'perplexity' }

/** A few words each for the Connections map: what to hand to whom. */
export const PARTNER_BEST: Record<PartnerId, string[]> = {
  duet: ['Email', 'Writing', 'Research'],
  dots: ['Research', 'Plans', 'Bookings'],
  grok: ['News', 'Quick answers', 'Trends'],
  muse: ['Plans', 'People', 'Ideas'],
  chatgpt: ['Learning', 'Writing', 'Problems'],
  claude: ['Reasoning', 'Writing', 'Code'],
  gemini: ['Recent info', 'Google'],
  perplexity: ['Research', 'Sources'],
}
export const WATSON_BEST = ['Your screen', 'Reminders', 'Calendar', 'Messages', 'Files']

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
  return `${who}, one click away beside you in the notch. They are better than you at ${PARTNER_DOES.slice(0, 4).join(', ')}: hand those to ${list.length === 1 ? 'it' : 'the one the user names (else the first)'} with hand_to_agent (after the user's OK on a Send card it goes into the agent's own chat in the background, and the answer comes back in the notch) and say so in one short line, instead of doing them yourself. When the user names one of them, use hand_to_agent, never delegate (delegate is for the AI apps on the Mac). You stay best at everything on this Mac: ${WATSON_DOES.slice(0, 4).join('; ')}.`
}

/** The text that goes into the agent's message box: the user's words, else Watson's latest answer, trimmed. */
export function handText(typed: string, lastAnswer: string | undefined): string {
  const t = typed.trim()
  if (t) return t.slice(0, 8000)
  return (lastAnswer ?? '').trim().slice(0, 8000)
}

/**
 * Talking to an agent by name ("Hey Claude", "Hey Duet"): the words after "hey" that wake each one. Lower-case; the helper
 * adds them to its "Hey Watson" phrase and says which one it heard.
 */
export const WAKE_NAMES: Record<PartnerId, string[]> = {
  duet: ['claude duet', 'claude', 'duet', 'do it', 'claude do it'],
  dots: ['dots', 'dot'],
  grok: ['grok bot', 'grok', 'grock'],
  muse: ['muse'],
  chatgpt: ['chatgpt', 'chat gpt'],
  claude: [],
  gemini: ['gemini'],
  perplexity: ['perplexity'],
}

/** The wake names of the agents the user chose (sent with `wake.start`). */
export function wakeNamesFor(ids: readonly string[]): string[] {
  return ids.flatMap((id) => WAKE_NAMES[id as PartnerId] ?? [])
}

/** Which chosen agent a heard wake name belongs to ('' or Watson's own name = none). */
export function partnerForWake(name: string | undefined, ids: readonly string[]): PartnerId | null {
  const said = (name ?? '').toLowerCase().replace(/[,\s]+/g, ' ').trim()
  if (!said) return null
  for (const id of ids) if (WAKE_NAMES[id as PartnerId]?.includes(said)) return id as PartnerId
  return null
}

// "Hey Claude, what's…" carried on into the request: the agent's name (or how the recognizer revised it a moment later:
// "Hey cloud", "Hey clawed", "Hey do it") is never part of what's sent to the agent.
const AGENT_WAKE =
  /^\s*(?:(?:um|uh|so|oh|and)[ ,]+)?(?:hey|hi|okay|ok|hello|he|hay|a)[ ,.]+(?:claude(?:[ ,]+(?:duet|do it))?|claud|cloud|clawed|clod|duet|do it|due it|dots?|grok(?:[ ,]+bot)?|grock|grog|muse|mews)\b[\s,.!?]*/i

/** The words after an agent's wake phrase at the start ('' when that was all). */
export function withoutAgentWake(text: string): string {
  const rest = text.replace(AGENT_WAKE, '')
  if (rest === text) return text
  return rest.charAt(0).toUpperCase() + rest.slice(1)
}

/** Lines of the agent's page that are its own buttons and notes, never part of an answer. */
const CHROME = /^(copy|copied|retry|edit|share|regenerate|like|dislike|good response|bad response|read aloud|more|show more|show less|stop|send|attach|search|tools|thinking|thought for .*|reasoned for .*|\d+\/\d+|.* can make mistakes.*|please double-check.*|message .*|ask anything.*|ask grok.*|reply to .*|what can i help.*|how can i help.*|new chat|upgrade.*|\d{1,2}:\d{2}( ?[ap]m)?|just now|\d+ (sec|min|hour)s? ago)$/i
/** Where the page's message box starts: nothing after it is the answer. */
const BOX = /^(message .*|ask anything.*|ask grok.*|reply to .*|reply…|reply\.\.\.|write a message.*|type a message.*)$/i

const squash = (t: string) => t.toLowerCase().replace(/\s+/g, ' ').trim()

/**
 * The agent's answer on its page: the text after the last place the user's words appear, without the page's buttons,
 * labels and message box. '' = no answer yet (or the words weren't found: never a guess at another message).
 */
export function replyAfterPrompt(pageText: string, prompt: string): string {
  const lines = pageText.split('\n').map((l) => l.replace(/\s+/g, ' ').trim())
  const want = squash(prompt)
  if (!want) return ''
  const head = want.slice(0, 48)
  let at = -1
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = squash(lines[i])
    if (l && (l.includes(head) || (l.length >= 12 && want.startsWith(l)))) {
      at = i
      break
    }
  }
  if (at < 0) return ''
  // The rest of a long request shown over several lines is still the request.
  let i = at + 1
  while (i < lines.length && (!lines[i] || (squash(lines[i]).length >= 4 && want.includes(squash(lines[i]))))) i++
  const out: string[] = []
  for (; i < lines.length; i++) {
    const l = lines[i]
    if (BOX.test(l)) break
    if (!l) {
      if (out.length && out[out.length - 1] !== '') out.push('')
      continue
    }
    if (CHROME.test(l) || l.length <= 1) continue
    out.push(l)
  }
  while (out.length && out[out.length - 1] === '') out.pop()
  return out.join('\n').slice(0, 8000).trim()
}

/** The first words of an answer for the notch's note (one line). */
export function replyGist(reply: string, max = 90): string {
  const one = reply.replace(/[#*_`>]+/g, '').replace(/\s+/g, ' ').trim()
  if (one.length <= max) return one
  const cut = one.slice(0, max)
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 12)).replace(/[,;:.\s]+$/, '')}…`
}

/** Each agent's own talk shortcut, by its place beside Watson: Option+1, Option+2, Option+3 (Watson keeps Option+Space). */
export const agentKey = (i: number) => `Alt+${i + 1}`
/** The same, as the Mac writes it (tooltips). */
export const agentKeyLabel = (i: number) => `⌥${i + 1}`
/** A live voice call with the same agent: Option+Shift+its number (pressed again during the call: hang up). */
export const agentCallKey = (i: number) => `Alt+Shift+${i + 1}`
export const agentCallKeyLabel = (i: number) => `⌥⇧${i + 1}`

/**
 * The hub: one key per agent, Option + its number (1 is Watson). A press calls that agent in the notch (its own site's
 * voice mode, hidden); pressed again during that call, it hangs up. Fixed places, whatever agents sit beside Watson.
 */
export const HUB: readonly { key: number; id: 'watson' | PartnerId }[] = [
  { key: 1, id: 'watson' },
  { key: 2, id: 'chatgpt' },
  { key: 3, id: 'duet' },
  { key: 4, id: 'gemini' },
  { key: 5, id: 'grok' },
  { key: 6, id: 'perplexity' },
]
export const HUB_AGENTS: PartnerId[] = ['chatgpt', 'duet', 'claude', 'gemini', 'grok', 'perplexity']
export const hubKey = (n: number) => `Alt+${n}`
export const hubKeyLabel = (n: number) => `⌥${n}`
/** The hub key of an agent ('' when it has none). */
export const hubKeyOf = (id: string) => {
  const h = HUB.find((x) => x.id === id)
  return h ? hubKeyLabel(h.key) : ''
}

/** What each agent is best at, for Watson's hand-offs (one line in the system prompt; built from constants only). */
export const HUB_ROLES: Partial<Record<PartnerId, string>> = {
  chatgpt: 'general reasoning, learning, writing, problem-solving, math, analysis and visual explanations',
  duet: 'email and Gmail, online accounts, bookings, Google Calendar and Drive, research and long personal-agent tasks',
  claude: 'careful reasoning, long writing and coding',
  gemini: 'finding recent information and anything Google',
  grok: 'news, what is happening right now, and personal-agent tasks',
  perplexity: 'web research with sources and evidence',
}
