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
  dots: { id: 'dots', name: 'Dots', maker: 'OpenAI', url: 'https://chatgpt.com/', pitch: 'OpenAI’s agent inside ChatGPT: research, plans, bookings', tint: '#10A37F', mark: 'Dots', signIn: ['chatgpt.com', 'openai.com', 'auth.openai.com', 'accounts.google.com', 'appleid.apple.com', 'login.microsoftonline.com'] },
  grok: { id: 'grok', name: 'Grok Bot', maker: 'xAI', url: 'https://grok.com/', pitch: 'xAI’s agent: fast, up to the minute on the news', tint: '#C9D1D9', mark: 'Grok Bot', signIn: ['grok.com', 'x.ai', 'accounts.x.ai', 'x.com', 'accounts.google.com', 'appleid.apple.com'] },
  muse: { id: 'muse', name: 'Muse', maker: 'Meta', url: 'https://muse.ai/', pitch: 'Meta’s agent: friendly, good with plans and people', tint: '#1E7BFF', mark: 'Muse', signIn: ['muse.ai', 'meta.com', 'meta.ai', 'facebook.com', 'instagram.com', 'accounts.google.com'] },
  chatgpt: { id: 'chatgpt', name: 'ChatGPT', maker: 'OpenAI', url: 'https://chatgpt.com/', pitch: 'Reasoning, learning, writing and visual explanations', tint: '#10A37F', mark: 'ChatGPT', signIn: ['chatgpt.com', 'openai.com', 'auth.openai.com', 'accounts.google.com', 'appleid.apple.com', 'login.microsoftonline.com'] },
  claude: { id: 'claude', name: 'Claude', maker: 'Anthropic', url: 'https://claude.ai/new', pitch: 'Careful reasoning, writing and code', tint: '#D97757', mark: 'Claude', signIn: ['claude.ai', 'anthropic.com', 'accounts.google.com', 'appleid.apple.com'] },
  gemini: { id: 'gemini', name: 'Gemini', maker: 'Google', url: 'https://gemini.google.com/app', pitch: 'Fresh information from Google', tint: '#4C8DF6', mark: 'Gemini', signIn: ['gemini.google.com', 'accounts.google.com', 'google.com'] },
  perplexity: { id: 'perplexity', name: 'Perplexity', maker: 'Perplexity', url: 'https://www.perplexity.ai/', pitch: 'Research with sources', tint: '#20B8CD', mark: 'Perplexity', signIn: ['perplexity.ai', 'www.perplexity.ai', 'accounts.google.com', 'appleid.apple.com'] },
}

/** Every agent you can pick (Dots is left out: it's ChatGPT's own website, so it's ChatGPT here). */
export const PARTNER_IDS = (Object.keys(PARTNERS) as PartnerId[]).filter((id) => id !== 'dots')

/**
 * Your agents: one ordered list (setting `partnerAgents`) used everywhere: Today's row, the typing box, the AI agents page,
 * Settings, and the keys (Option+1 is Watson, then Option+2, +3… in this order). Every agent can be on it.
 */
export const MAX_PARTNERS = 8
/** The first ones also sit beside Watson in the notch as doors (more would crowd it). */
export const MAX_DOORS = 3

/**
 * The agents the user chose, in their order (setting `partnerAgents`; the older single `partnerAgent` is read once as a
 * list of one). Unknown ids and repeats are dropped; at most MAX_PARTNERS.
 */
export function chosenPartners(s: { partnerAgents?: unknown; partnerAgent?: unknown }): PartnerId[] {
  const raw = Array.isArray(s.partnerAgents) ? s.partnerAgents : s.partnerAgent && s.partnerAgent !== 'none' ? [s.partnerAgent] : []
  const out: PartnerId[] = []
  for (const raw1 of raw) {
    // Dots was ChatGPT's own website: an old pick of it is ChatGPT.
    const id = raw1 === 'dots' ? 'chatgpt' : raw1
    if (typeof id === 'string' && id in PARTNERS && !out.includes(id as PartnerId)) out.push(id as PartnerId)
  }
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

/** Words that mark an identity provider's page (a school's or company's single sign-on: CAS, Okta, Duo, ADFS, Shibboleth…). */
const IDP = /(^|[./-])(sso|saml|cas|idp|okta|duo|adfs|shib(boleth)?|login|signin|sign-in|auth|oauth|oidc|accounts?|identity|microsoftonline|onelogin|pingone|ping|auth0)([./-]|$)/i

/**
 * A step of a sign-in that should stay where it started (the agent's own sign-in window), not jump to your browser:
 * school and work accounts (ChatGPT Edu with BYU, a company's Okta) send you through their own sign-in sites, which aren't
 * in the agent's list. In your browser that page lacks the half-done sign-in and refuses (BYU showed "403 Access
 * Forbidden"), and the account would end up signed in there instead of in Watson. So: from any page that isn't the agent's
 * own chat or is its login page (you're already in a sign-in), every https step stays. From a chat itself nothing changes:
 * a connector's sign-in tab and links in answers still go to your browser.
 */
export function signInStep(chatUrl: string, fromUrl: string, toUrl: string): boolean {
  let to: URL
  try {
    to = new URL(toUrl)
  } catch {
    return false
  }
  if (to.protocol !== 'https:') return false
  let from: URL | null = null
  try {
    from = new URL(fromUrl)
  } catch {
    /* a fresh window: judged by where it goes */
  }
  let chatHost = ''
  try {
    chatHost = new URL(chatUrl).hostname.toLowerCase()
  } catch {
    /* none */
  }
  if (!from || from.protocol !== 'https:') return false
  // Already in a sign-in: a page off the chat's own site (the AI's login site, the school's chooser, the school's login),
  // or the chat site's own login page (claude.ai/login → your company's sign-in).
  return (Boolean(chatHost) && from.hostname.toLowerCase() !== chatHost) || IDP.test(from.pathname)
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

/** Claude Duet's Mac app won't go narrower than this. */
export const APP_W = 640
/**
 * Where an agent's own Mac app hangs under the notch: the same place and height as an agent's chat, as wide as the app needs;
 * with Watson's chat open too, the two sit side by side, centred together (on a small screen both stay on it).
 */
export function hangApp(notch: Rect, work: Rect, withWatson: boolean): { app: Rect; watson?: Rect } {
  const one = hangRects(notch, work, { watson: true, partner: false }).watson!
  const cx = notch.x + notch.width / 2
  const w = Math.round(Math.min(APP_W, work.width - 2 * GAP))
  const fit = (x: number, width: number) => Math.round(Math.max(work.x + GAP, Math.min(work.x + work.width - width - GAP, x)))
  if (!withWatson) return { app: { x: fit(cx - w / 2, w), y: one.y, width: w, height: one.height } }
  const side = Math.min(one.width, Math.max(320, work.width - w - 3 * GAP))
  const x = fit(cx - (side + GAP + w) / 2, side + GAP + w)
  return { watson: { x, y: one.y, width: side, height: one.height }, app: { x: x + side + GAP, y: one.y, width: w, height: one.height } }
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
  return `${who}, one click away beside you in the notch. They are better than you at ${PARTNER_DOES.slice(0, 4).join(', ')}: hand those to ${list.length === 1 ? 'it' : 'the one the user names (else the first)'} with hand_to_agent (after the user's OK on a Send card it goes into the agent's own chat in the background, and the answer comes back in the notch) and say so in one short line, instead of doing them yourself. When the user asks one of them something in their own words ("ask ChatGPT …", "show Claude my screen"), use connect_agent: it sends their words (and a picture of their window when they ask to show it); hand_to_agent is for text you wrote. Never delegate to them (delegate is for the AI apps on the Mac). You stay best at everything on this Mac: ${WATSON_DOES.slice(0, 4).join('; ')}.`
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
  claude: ['claude', 'claude ai'],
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
  /^\s*(?:(?:um|uh|so|oh|and)[ ,]+)?(?:hey|hi|okay|ok|hello|he|hay|a)[ ,.]+(?:claude(?:[ ,]+(?:duet|do it))?|claud|cloud|clawed|clod|duet|do it|due it|dots?|grok(?:[ ,]+bot)?|grock|grog|muse|mews|chat ?gpt|gemini|perplexity)\b[\s,.!?]*/i

/** The words after an agent's wake phrase at the start ('' when that was all). */
export function withoutAgentWake(text: string): string {
  const rest = text.replace(AGENT_WAKE, '')
  if (rest === text) return text
  return rest.charAt(0).toUpperCase() + rest.slice(1)
}

/** Lines of the agent's page that are its own buttons and notes, never part of an answer. */
const CHROME = /^((?:gemini|chatgpt|claude|grok|perplexity|you) said|sign (?:in|up)\b.*|log ?in\b.*|try (?:gemini|chatgpt|claude) .*|get the app|download the app|copy|copied|retry|edit|share|regenerate|like|dislike|good response|bad response|read aloud|more|show more|show less|stop|send|attach|search|tools|thinking|thought for .*|reasoned for .*|\d+\/\d+|.* can make mistakes.*|please double-check.*|message .*|ask anything.*|ask grok.*|reply to .*|what can i help.*|how can i help.*|new chat|upgrade.*|show thinking|hide thinking|searched (?:the web|\d+ (?:sites|pages|sources))|searching( the web)?…?|reading .* sources?|\d+ (?:sources|sites|citations)|sources|worked for .*|analy[sz](?:ed|ing)|done|is this conversation helpful.*|thanks for (?:the|your) feedback.*|(?:was|is) this (?:response|answer) (?:better|helpful).*|\d{1,2}:\d{2}( ?[ap]m)?|just now|\d+ (sec|min|hour)s? ago|.{1,40} is typing…?\.{0,3}|.{0,40}\d+ (?:need|needs) (?:input|your input|you).*|press (?:space|enter|tab|escape)\b.*|new|chat|tasks?|make)$/i
/** Where the page's message box starts: nothing after it is the answer. */
const BOX = /^(message .*|ask anything.*|ask (?:grok|gemini|perplexity|chatgpt|claude)\b.*|reply to .*|reply…|reply\.\.\.|ask (?:a )?follow-?up.*|related|related questions|people also ask|write a message.*|type a message.*)$/i

const squash = (t: string) => t.toLowerCase().replace(/\s+/g, ' ').trim()

/**
 * The agent's answer on its page: the text after the last place the user's words appear, without the page's buttons,
 * labels and message box. '' = no answer yet (or the words weren't found: never a guess at another message).
 */
export function replyAfterPrompt(pageText: string, prompt: string): string {
  // Trailing spaces go; a code line keeps its indent (the answer is Markdown now).
  const lines = pageText.split('\n').map((l) => (/^\s{2,}\S/.test(l) ? l.replace(/\s+$/, '') : l.replace(/\s+/g, ' ').trim()))
  const want = squash(prompt)
  if (!want) return ''
  const head = want.slice(0, 48)
  const hits: number[] = []
  for (let i = 0; i < lines.length; i++) {
    const l = squash(lines[i])
    if (l && (l.includes(head) || (l.length >= 12 && want.startsWith(l)))) hits.push(i)
  }
  // The newest place the words appear with an answer after it (up to the next place they appear). A page can show the
  // words again after the conversation (a side list's preview with "is typing" under it): that copy has no answer.
  for (let h = hits.length - 1; h >= 0; h--) {
    const got = answerFrom(lines, hits[h], h + 1 < hits.length ? hits[h + 1] : lines.length, want)
    if (got) return got
  }
  return ''
}

function answerFrom(lines: string[], at: number, until: number, want: string): string {
  // The rest of a long request shown over several lines is still the request.
  let i = at + 1
  while (i < until && (!lines[i] || (squash(lines[i]).length >= 4 && want.includes(squash(lines[i]))))) i++
  const out: string[] = []
  for (; i < until; i++) {
    const l = lines[i]
    // The page is read as Markdown: a label like "### ChatGPT said:" is still a label.
    const bare = l.trim().replace(/^#{1,3}\s+/, '').replace(/\*\*/g, '').replace(/[:：]$/, '').trim()
    if (BOX.test(bare)) break
    if (!l) {
      if (out.length && out[out.length - 1] !== '') out.push('')
      continue
    }
    if (CHROME.test(bare) || l.length <= 1) continue
    out.push(l)
  }
  while (out.length && out[out.length - 1] === '') out.pop()
  return out.join('\n').slice(0, 8000).trim()
}

/** The first words of an answer for the notch's note (one line). */
export function replyGist(reply: string, max = 90): string {
  const one = withoutCharts(reply).replace(/[#*_`>]+/g, '').replace(/\s+/g, ' ').trim()
  if (one.length <= max) return one
  const cut = one.slice(0, max)
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 12)).replace(/[,;:.\s]+$/, '')}…`
}

/** Each agent's key by its place in your list: Option+2 for the first, +3… (Option+1 is Watson); up to Option+9. */
export const agentKey = (i: number) => `Alt+${i + 2}`
/** The same, as the Mac writes it (tooltips, badges). */
export const agentKeyLabel = (i: number) => `⌥${i + 2}`
/** A live voice call with the same agent: Option+Shift+its number (pressed again during the call: hang up). */
export const agentCallKey = (i: number) => `Alt+Shift+${i + 1}`
export const agentCallKeyLabel = (i: number) => `⌥⇧${i + 1}`

/** Every agent that can be on your list, in the order a new list starts from. */
export const HUB_AGENTS: PartnerId[] = ['chatgpt', 'claude', 'duet', 'gemini', 'grok', 'perplexity', 'muse']

/** One short line under each name (Claude vs Claude Duet: the chat and Claude's agent). */
export const PARTNER_KIND: Record<PartnerId, string> = {
  chatgpt: 'OpenAI',
  dots: 'OpenAI',
  claude: 'Anthropic',
  duet: 'Claude’s agent',
  gemini: 'Google',
  grok: 'xAI · agent',
  perplexity: 'Research with sources',
  muse: 'Meta · agent',
}

/** What each agent is best at, for Watson's hand-offs (one line in the system prompt; built from constants only). */
export const HUB_ROLES: Partial<Record<PartnerId, string>> = {
  chatgpt: 'general reasoning, learning, writing, problem-solving, math, analysis and visual explanations',
  dots: 'ChatGPT’s agent: tasks on the web, plans and bookings',
  muse: 'plans, people and ideas',
  duet: 'email and Gmail, online accounts, bookings, Google Calendar and Drive, research, long personal-agent tasks, and jobs that need control of the Mac\'s apps or Chrome (done in its app)',
  claude: 'careful reasoning, long writing and coding',
  gemini: 'finding recent information and anything Google',
  grok: 'news, what is happening right now, and personal-agent tasks',
  perplexity: 'web research with sources and evidence',
}

/** The AI agents page's desk for each agent (Claude Duet is a mode of Claude, Dots of ChatGPT, Muse is Meta AI). */
export const DESK_OF: Record<PartnerId, string> = { chatgpt: 'chatgpt', dots: 'chatgpt', claude: 'claude', duet: 'claude-duet', gemini: 'gemini', grok: 'grok', perplexity: 'perplexity', muse: 'meta-ai' }

/** A new list from what you had: the agents beside Watson first, then the AIs shown on your AI agents page. */
export function seedAgents(chosen: readonly string[], team: readonly { id: string }[], hidden: readonly string[]): PartnerId[] {
  const out: PartnerId[] = chosen.filter((id): id is PartnerId => (HUB_AGENTS as readonly string[]).includes(id))
  for (const id of HUB_AGENTS) {
    if (out.includes(id) || id === 'dots' || id === 'muse') continue
    if (team.some((a) => a.id === DESK_OF[id] && !hidden.includes(a.id))) out.push(id)
  }
  return out.slice(0, MAX_PARTNERS)
}

/** `id` moved to place `to` (the others shift; drag to reorder). */
export function moveAgent(list: readonly PartnerId[], id: PartnerId, to: number): PartnerId[] {
  const rest = list.filter((x) => x !== id)
  if (rest.length === list.length) return [...list]
  rest.splice(Math.max(0, Math.min(to, rest.length)), 0, id)
  return rest
}

/** Agents on the same site share one sign-in: plain Claude uses Claude Duet's (claude.ai), Dots uses ChatGPT's. */
const SAME_SITE: Record<string, string> = { claude: 'duet', dots: 'chatgpt' }
/** The private browser partition an agent's page (and its desk's computer) signs in with. */
export const partitionOf = (id: string) => `persist:partner-${SAME_SITE[id] ?? id}`

/** A chart in an agent's answer is a line "[[chart N]]" (N = its number on the page); its picture comes separately. */
export const CHART_LINE = /^\[\[chart (\d{1,3})\]\]$/
export function chartNumbers(reply: string): number[] {
  const out: number[] = []
  for (const line of reply.split('\n')) {
    const m = CHART_LINE.exec(line.trim())
    if (m && !out.includes(Number(m[1]))) out.push(Number(m[1]))
  }
  return out
}
/** The answer without its chart lines: for speaking it, a gist, or anywhere the pictures can't go. */
export const withoutCharts = (reply: string) => reply.split('\n').filter((l) => !CHART_LINE.test(l.trim())).join('\n').replace(/\n{3,}/g, '\n\n').trim()

/**
 * The words ask the agent to see the screen ("show ChatGPT my screen", "look at my screen", "what's on my screen",
 * "here's a screenshot"): a picture of the window the user is in goes along. Nothing else ever sends one.
 */
export function wantsScreen(text: string): boolean {
  const t = text.toLowerCase()
  return (
    /\b(screen ?shots?|screen ?grab|screen ?cap(ture)?)\b/.test(t) ||
    /\b(show|send|share|give)\b.{0,30}\b(my|the|this) (screen|window|page|tab)\b/.test(t) ||
    /\b(look at|see|check|read|on) (my|the|this) (screen|window)\b/.test(t) ||
    /\bwhat('?s| is) on (my|the) screen\b/.test(t)
  )
}

/**
 * Who plans the week (and study time): the agent of yours whose AI app reaches a calendar (its connectors), else Claude
 * Duet, then Claude, then ChatGPT, then your first agent. null = none chosen (Watson's own plan_week then).
 * `links` = connector links by AI app id (Connections), e.g. { agentId: 'claude', service: 'Google Calendar' }.
 */
export function plannerAgent(chosen: readonly PartnerId[], links: readonly { agentId: string; service: string }[]): PartnerId | null {
  if (!chosen.length) return null
  const hasCalendar = (id: PartnerId) => links.some((l) => l.agentId === PARTNER_HOME[id] && /calendar/i.test(l.service))
  const withCal = chosen.find(hasCalendar)
  if (withCal) return withCal
  for (const id of ['duet', 'claude', 'chatgpt'] as PartnerId[]) if (chosen.includes(id)) return id
  return chosen[0]
}

/** "Plan my week", "help me plan my study time", "organize my week": planning that needs the calendar and some thinking. */
export const PLAN_WEEK = /\b(plan|organi[sz]e|schedule|map out)\b.{0,20}\b(my|the|this|next)\s+(week|study time|days)\b|\bplan (some )?study time\b/i

/** What goes to the planner with the user's own words: what a good week plan covers, so it doesn't stop to ask. */
export function planRequest(words: string): string {
  return `${words.trim().replace(/[.!?]*$/, '.')} Look at my calendar for the next 7 days (and my tasks or reminders if you can reach them). Suggest focused blocks around what's already there, point out busy days, clashes and deadlines, and keep it short. Ask before adding anything to my calendar.`
}

/**
 * A job that needs hands on this Mac or the browser ("in Chrome, find…", "organize the files on my computer", "set up X
 * in my settings"): for Duet's app, which can reach them, not its web page.
 */
export function macControlAsk(text: string): boolean {
  const t = text.toLowerCase()
  return /\b(on|in|of|from) (my|the|this) (mac|computer|laptop|desktop)\b/.test(t) ||
    /\b(google chrome|chrome|safari|my browser|browser tabs?|my tabs)\b/.test(t) ||
    /\b(control|use|operate) (my|the) (mac|computer|laptop)\b/.test(t)
}
