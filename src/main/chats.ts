// Which chat a hand-off goes into, and what Watson may read or capture from the screen.
// Kept free of Electron so it can be unit-tested.

/** How a hand-off picks its chat. 'auto' is the dictation box's rule (see decideAuto). */
export type ChatMode = 'new' | 'current' | 'ask' | 'auto'

/** What the helper's `ax.chats` read from an agent's window (read-only). */
export type ChatRead = {
  /** Title of the chat open now, if it could be read. */
  current: string | null
  /** A website's address in the front tab (only read when it's the agent's own site). */
  url?: string
  /** Recent chats in the sidebar, top first. */
  chats: { title: string; current?: boolean }[]
  /** The app's selected mode ("Claude" or "Code" in the Claude app), if it has one. */
  mode?: string | null
}

/** The chat Watson last used with an agent. */
/** `url`: a website's own address for that conversation (grok.com/chat/…), so it can be opened again exactly. */
export type RememberedChat = { title: string; at: number; url?: string }

/** A picked chat: start a new one, or open (and check) the one with this title. */
export type ChatPick = { kind: 'new' } | { kind: 'open'; title: string }

/** Within this long, a hand-off to the same agent counts as recent. */
export const RECENT_CHAT_MS = 30 * 60_000

const GENERIC = /^(claude|claude code|chatgpt|grok|gemini|perplexity|copilot|new chat|new conversation|new session|untitled|home)$/i

export function normTitle(t: string): string {
  return t
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .replace(/(…|\.\.\.)$/, '')
    .trim()
}

/** A title worth showing: not empty, and not just the app's name or "New chat". */
export function usableTitle(t: string | null | undefined): string | null {
  const s = (t ?? '').replace(/\s+/g, ' ').trim()
  return s && !GENERIC.test(s) && s.length <= 160 ? s : null
}

/**
 * The same chat? Titles are compared loosely: case and spacing don't matter, a title cut short
 * with "…" matches its full version, and a window title may carry the app's name ("Plan - Claude").
 */
export function sameChatTitle(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false
  const cut = (s: string) => /(…|\.\.\.)\s*$/.test(s.trim())
  const x = normTitle(a)
  const y = normTitle(b)
  if (!x || !y) return false
  if (x === y) return true
  for (const [long, short, raw] of [[x, y, b], [y, x, a]] as const) {
    if (long.startsWith(`${short} - `) || long.startsWith(`${short} – `) || long.startsWith(`${short} | `)) return true
    if (cut(raw) && short.length >= 8 && long.startsWith(short)) return true
  }
  return false
}

/** The open chat's title from a read, if it's a real one and the app is in its chat view. */
export function currentChat(read: ChatRead | null, chatMode?: string): string | null {
  if (!read || !inChatView(read, chatMode)) return null
  return usableTitle(read.chats.find((c) => c.current)?.title) ?? usableTitle(read.current)
}

/** The Claude app also has a Code view; its sidebar lists coding sessions, not chats. */
function inChatView(read: ChatRead, chatMode?: string): boolean {
  return !read.mode || !chatMode || read.mode.trim().toLowerCase() === chatMode.trim().toLowerCase()
}

/**
 * The options of the "which chat?" card: New chat, the open chat, the one Watson used last, then
 * recent ones. `picks[i]` is what option i does.
 */
export function chatOptions(
  read: ChatRead | null,
  opts: { chatMode?: string; remembered?: string | null; max?: number } = {},
): { options: { title: string; detail?: string }[]; picks: ChatPick[] } {
  const options: { title: string; detail?: string }[] = [{ title: 'New chat', detail: 'Start a fresh conversation' }]
  const picks: ChatPick[] = [{ kind: 'new' }]
  const current = currentChat(read, opts.chatMode)
  const taken: string[] = []
  const add = (title: string, label: string, detail: string) => {
    if (taken.some((t) => sameChatTitle(t, title))) return
    taken.push(title)
    options.push({ title: label, detail })
    picks.push({ kind: 'open', title })
  }
  if (current) add(current, `Current chat: ${current}`, 'The one open now')
  const remembered = usableTitle(opts.remembered)
  if (remembered) add(remembered, remembered, 'Where Watson sent your last request')
  const list = read && inChatView(read, opts.chatMode) ? read.chats : []
  const max = opts.max ?? 6
  let recent = 0
  for (const c of list) {
    const title = usableTitle(c.title)
    if (!title || recent >= max) continue
    const before = options.length
    add(title, title, 'Recent')
    if (options.length > before) recent++
  }
  return { options, picks }
}

/**
 * The dictation box's rule: the open chat if Watson used it with this agent in the last
 * half hour, otherwise ask when there are chats to choose from, otherwise a new chat.
 */
export function decideAuto(remembered: RememberedChat | undefined, read: ChatRead | null, now: number, chatMode?: string): 'current' | 'ask' | 'new' {
  if (remembered && now - remembered.at < RECENT_CHAT_MS && sameChatTitle(currentChat(read, chatMode), remembered.title)) return 'current'
  return chatOptions(read, { chatMode, remembered: remembered?.title }).options.length > 1 ? 'ask' : 'new'
}

const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth']
const CARDINALS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight']
const STOP = new Set(['the', 'one', 'chat', 'about', 'please', 'that', 'with', 'use', 'send', 'put', 'into', 'it'])

/**
 * A spoken or typed answer to the "which chat?" card ("2", "the second one", "new chat",
 * "the current one", or words from a title). Returns the option's index, or null.
 */
export function pickFromAnswer(text: string, options: { title: string }[]): number | null {
  const t = normTitle(text).replace(/[.!?,]+$/g, '')
  if (!t) return null
  const num = /^(?:number |option |#)?(\d{1,2})$/.exec(t)
  if (num) {
    const i = Number(num[1]) - 1
    return i >= 0 && i < options.length ? i : null
  }
  // Short answers only: a long sentence is a new request, not a pick.
  if (t.split(' ').length > 8) return null
  if (/^(a |the )?new( one| chat| conversation)?( please)?$|^start (a )?new/.test(t)) return 0
  if (/\b(current|same|that|this|open) (one|chat|conversation)\b|^(the )?current$/.test(t)) {
    const i = options.findIndex((o) => o.title.startsWith('Current chat'))
    if (i >= 0) return i
  }
  const card = /^(?:number |option )?(\w+)$/.exec(t)?.[1]
  const n = card ? CARDINALS.indexOf(card) + 1 : 0
  if (n > 0) return n <= options.length ? n - 1 : null
  if (t.split(' ').length <= 4) {
    const o = ORDINALS.findIndex((w) => new RegExp(`\\b${w}\\b`).test(t)) + 1
    if (o > 0) return o <= options.length ? o - 1 : null
  }
  const words = t.split(' ').filter((w) => w.length > 2 && !STOP.has(w))
  if (!words.length) return null
  let best = -1
  let bestScore = 0
  options.forEach((o, i) => {
    const title = normTitle(o.title.replace(/^Current chat: /, ''))
    const score = words.filter((w) => title.includes(w)).length / words.length
    if (score > bestScore) {
      best = i
      bestScore = score
    }
  })
  return bestScore >= 0.6 ? best : null
}

// ---------------- Looking at the screen ----------------

/** The user asked Watson to look at or picture the screen (so a screenshot is allowed). */
export function asksToSee(text: string): boolean {
  return /\b(look(ing)?( at)?|see|seeing|screen ?shot|screen ?grab|take a (look|peek)|glance|what do you see|picture of|image of)\b/i.test(text)
}

/** The user asked for a screenshot to be sent along ("send a screenshot of this to Claude"). */
export function asksForScreenshot(text: string): boolean {
  return /\b(screen ?shots?|screen ?grab|screen ?cap(ture)?|(picture|image|snapshot|capture) of (my|the|this) (screen|window|app|page))\b/i.test(text)
}

const SCREEN_TEXT_MAX = 7000
/** A whole page (every assignment on a class page, scrolled parts too): ~15k tokens at most, read once. */
export const WHOLE_PAGE_MAX = 60_000

/**
 * The user wants everything on the page, not an answer about what's in view: "put all my homework from this
 * page in reminders", "every assignment", "the whole list". Then the page is read in full, without a picture.
 */
export function wantsWholePage(text: string): boolean {
  const t = text.toLowerCase()
  if (/\b(whole|entire|full)\s+(page|list|semester|schedule|syllabus|table)\b/.test(t)) return true
  // "all/every … assignments" only when they're to be put somewhere or listed out, not a question about the view.
  const everything = /\b(all|every|everything)\b[^.?!]{0,40}\b(tasks?|assignments?|homework|due dates?|deadlines?|quizz?(es)?|exams?|readings?|events|classes|courses)\b/.test(t)
  return everything && /\b(reminders?|calendar|add|put|copy|list (them|all|every)|make (a )?list|save)\b/.test(t)
}

/** The window's text for the model: duplicates dropped, clipped to a sensible size. */
export function clipScreenText(lines: string[], max = SCREEN_TEXT_MAX): { text: string; clipped: boolean } {
  const out: string[] = []
  let size = 0
  let clipped = false
  for (const raw of lines) {
    const line = raw.replace(/\s+/g, ' ').trim()
    if (!line || line === out[out.length - 1]) continue
    if (size + line.length + 1 > max) {
      clipped = true
      break
    }
    out.push(line)
    size += line.length + 1
  }
  return { text: out.join('\n'), clipped }
}

/** Too little readable text to answer from (a canvas, a chart, an image): a screenshot is needed. */
export function textTooThin(text: string): boolean {
  const letters = text.replace(/[^\p{L}\p{N}]/gu, '').length
  return letters < 80 || text.split('\n').length < 3
}
