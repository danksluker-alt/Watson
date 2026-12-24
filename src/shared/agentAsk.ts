// What an AI app is waiting for, read from its window without a model call: an approval prompt
// (its own Allow / Deny buttons), a numbered choice, a yes/no question, an open question, or a
// native file dialog. Also how a spoken or typed answer maps onto it ("the second one", "deny",
// "tell it …"). Pure, so it can be unit-tested.

export type AskKind = 'approval' | 'options' | 'yesno' | 'question' | 'file'

/** One thing an agent is waiting on the user for (the "Waiting on you" list and its card). */
export type AgentAsk = {
  id: string
  jobId: string
  agentId: string
  agent: string
  kind: AskKind
  question: string
  options?: { title: string; detail?: string }[]
  multiple?: boolean
  /** Approval: the agent's own buttons, exactly as labelled, in screen order. */
  buttons?: string[]
  /** Approval: the command or tool it wants to run, when the prompt names one (`npm run build`). */
  command?: string
  /** What you asked that AI for (the hand-off's words, clipped). */
  task?: string
  /** Hash of what is on screen (approval.ts): an answer counts only for this version. */
  hash: string
  at: number
  /** The chat it is in, when known. */
  chat?: string
  /** open → sending (the answer is going in) → done / failed. */
  state: 'open' | 'sending' | 'done' | 'failed'
  /** What was sent or pressed, or why it failed. */
  note?: string
  /** One reminder at most, 10 minutes after the first alert. */
  reminded?: boolean
}

export type AskRead = { kind: AskKind; question: string; options?: { title: string; detail?: string }[]; multiple?: boolean; buttons?: string[]; command?: string; /** What it said just before asking (so the question makes sense on its own). */ context?: string; /** Its whole newest message, for "More". */ message?: string; /** One plain line: what the go-ahead does ("Wants to upload resume.pdf"). */ summary?: string; /** No question was found on the page: `question` is Watson's own words, never checked against the page. */ guessed?: boolean; /** What it would grant (Claude Duet's card): every line shown, warnings included. */ details?: import('./duetApp').AskDetails; /** The card's own words, checked again right before a press (two cards can share a headline). */ proof?: string }

const ALLOW = /^(allow|always allow|approve|allow once|allow always|allow for this (chat|session|conversation))\b/i
const DENY = /^(deny|don'?t allow|do not allow|decline|reject)\b/i
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)

/** The agent's approval buttons (Allow once, Always allow, Deny…), when it shows both kinds. */
export function approvalButtons(buttons: string[]): string[] | null {
  const labels = [...new Set(buttons.map((b) => b.replace(/\s+/g, ' ').trim()).filter((b) => b && b.length <= 40))]
  const allow = labels.filter((b) => ALLOW.test(b))
  const deny = labels.filter((b) => DENY.test(b))
  if (!allow.length || !deny.length) return null
  return labels.filter((b) => ALLOW.test(b) || DENY.test(b)).slice(0, 4)
}

/** Allow-ish or deny-ish (how a button is drawn; the label itself is what gets pressed). */
export const buttonTone = (label: string): 'allow' | 'deny' => (DENY.test(label.trim()) ? 'deny' : 'allow')

const CLI = /^(?:\$\s*)?((?:sudo\s+)?(?:npm|npx|pnpm|yarn|bun|node|deno|git|gh|python3?|pip3?|uv|make|cargo|go|rustc|swift|xcodebuild|docker|kubectl|brew|curl|wget|rm|mv|cp|mkdir|chmod|ls|cat|sed|grep|find|bash|sh|zsh|open|osascript|terraform|psql|sqlite3)\b[^\n]*)$/
/** The command an approval is about: `code` in the prompt, a "$ …" line, or a line that is a shell command. */
export function askCommand(lines: string[]): string | undefined {
  for (const l of [...lines].reverse()) {
    const code = /`([^`\n]{2,200})`/.exec(l)?.[1]?.trim()
    if (code && (CLI.test(code) || /\s/.test(code))) return clip(code.replace(/^\$\s*/, ''), 90)
    const t = l.trim()
    if (t.length <= 200) {
      const m = CLI.exec(t)
      if (m && (t.startsWith('$') || /\s/.test(m[1]))) return clip(m[1].trim(), 90)
    }
  }
  return undefined
}

const NUMBERED = /^\s*(?:\*\*)?(\d{1,2}|[A-H])[.)]\s+(.+?)\s*$/
const MULTI = /\b(several|multiple|any of (these|them)|all that apply|one or more|or more of)\b/i
const ASKS = /\b(which|choose|pick|select|prefer|would you like|do you want|should i|let me know)\b/i
const YESNO = /^(would you like|do you want|shall i|should i|can i|may i|want me to|is it (ok|okay|alright)|ok to|okay to|ready for me to|do you approve|are you (ok|okay|happy) (with|for)|confirm|is that (ok|okay|right|correct))\b/i

/** "Title — detail", "Title: detail", "**Title** - detail". */
function splitOption(raw: string): { title: string; detail?: string } {
  const t = raw.replace(/\*\*/g, '').trim()
  const m = /^(.{2,60}?)\s+(?:[—–-]|:)\s+(.+)$/.exec(t) ?? /^(.{2,60}?):\s+(.+)$/.exec(t)
  if (m) return { title: m[1].trim(), detail: clip(m[2].trim(), 120) }
  return { title: clip(t, 90) }
}

/** The last sentence of a line (questions come at the end of a paragraph). */
const lastSentence = (line: string) => (line.match(/[^.!?]+[.!?]*["'”’)]*\s*$/)?.[0] ?? line).trim()

/**
 * Reads what the agent is waiting for from its newest reply (lines), its buttons and whether a
 * native file dialog is open. Null: nothing for the user to answer (a finished answer, or work).
 */
export function classifyAsk(input: { lines: string[]; buttons?: string[]; dialog?: { kind: 'file'; title?: string } | null }): AskRead | null {
  const lines = input.lines.map((l) => l.trim()).filter(Boolean)
  if (input.dialog?.kind === 'file') return { kind: 'file', question: input.dialog.title ? clip(input.dialog.title, 160) : 'It is asking for a file.' }
  const buttons = approvalButtons(input.buttons ?? [])
  if (buttons) {
    const asks = (l: string) => /\b(allow|permission|approve|wants? to|would like to|access|use the|run)\b/i.test(l) && l.length <= 300
    // The prompt's own question ("Allow Claude to use Chrome?") over a line describing it.
    const asking = [...lines].reverse().find((l) => asks(l) && /\?\s*$/.test(l)) ?? [...lines].reverse().find(asks)
    const command = askCommand(lines.slice(-8))
    return { kind: 'approval', question: clip(asking ?? 'It is asking for your permission.', 200), buttons, ...(command ? { command } : {}) }
  }
  if (!lines.length) return null
  // A numbered list near the end (at most two lines after it, like "Pick one or several.").
  let end = -1
  for (let i = lines.length - 1; i >= Math.max(0, lines.length - 3); i--) {
    if (NUMBERED.test(lines[i])) {
      end = i
      break
    }
  }
  if (end >= 0) {
    let start = end
    while (start > 0 && NUMBERED.test(lines[start - 1])) start--
    const items = lines.slice(start, end + 1).map((l) => NUMBERED.exec(l)!)
    const first = items[0][1].toUpperCase()
    const after = lines.slice(end + 1).join(' ')
    const before = lines.slice(Math.max(0, start - 2), start).reverse()
    const q = before.find((l) => /\?\s*$/.test(l) || ASKS.test(l)) ?? (/\?\s*$/.test(after) || ASKS.test(after) ? after : undefined)
    if (items.length >= 2 && items.length <= 8 && (first === '1' || first === 'A') && q) {
      return {
        kind: 'options',
        question: clip(lastSentence(q), 160),
        options: items.map((m) => splitOption(m[2])),
        ...(MULTI.test(`${q} ${after}`) ? { multiple: true } : {}),
      }
    }
  }
  const last = lines[lines.length - 1]
  if (!/\?["'”’)]*\s*$/.test(last)) return null
  const q = lastSentence(last)
  // A polite offer at the end of a finished answer isn't something waiting on the user.
  if (COURTESY.test(q)) return null
  return { kind: YESNO.test(q) || /\(y(es)?\/n(o)?\)/i.test(q) ? 'yesno' : 'question', question: clip(q, 200) }
}

/** What makes two reads the same question (so it isn't raised twice). */
export const askKey = (a: AskRead) => [a.kind, a.question, ...(a.options ?? []).map((o) => o.title), ...(a.buttons ?? [])].join('␟').toLowerCase()

export type AskAnswer = { type: 'options'; picks: number[] } | { type: 'button'; label: string } | { type: 'yes' } | { type: 'no' } | { type: 'text'; text: string }

const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth']
const CARDINALS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight']
/** A whole answer is only yes or no (with a few soft words): "okay, what's on my calendar?" and "cancel my timer" aren't. */
const YES_ONLY = /^(yes|yeah|yep|yup|sure|ok(ay)?|go ahead|do it|please do|sounds good|that'?s fine|fine|approve|allow|confirm|correct|right|send it|do that)( (please|go ahead|do it|thanks|thank you|sure|yes|that'?s right|sounds good|send it|go for it))*$/i
const NO_ONLY = /^(no|nope|nah|don'?t|do not|never ?mind|cancel( that| it)?|stop( that)?|deny|reject|decline|not now|no thanks)( (thanks|thank you|please|don'?t|not now|don'?t do that|do not|leave it))*$/i
/** Polite offers that close a finished answer ("Would you like me to expand on any section?"): not a question to answer. */
const COURTESY =
  /^(?:(?:so|and|also|or)[, ]+)?(?:(?:would|do) you (?:like|want) me to (?:expand|elaborate|explain|go (?:deeper|into)|dive|provide|share|add|give|help|tweak|adjust|refine|make (?:any )?changes|summari[sz]e|clarify|break)|want me to (?:expand|elaborate|explain|go (?:deeper|into)|add|tweak|adjust|refine)|(?:is there )?anything else|(?:do you have )?any (?:other |more )?questions|(?:can|may|shall) i help (?:with )?anything|how else can i help|does (?:this|that) help|let me know|hope (?:this|that) helps|need anything else)/i
/** "tell it / them / that …" or the AI's own name; anything else ("tell me a joke", "ask ChatGPT to …") is a new request. */
const TELL = /^(?:(?:ok(?:ay)?|and|so)[, ]+)?(?:tell|say to|reply to|answer|ask) (it|them|him|her|that|[a-z][\w.-]{1,20})(?: that| to)?[,:]?\s+(.{2,})$/i
const PRONOUN = /^(it|them|him|her|that)$/i
/** Words that only shape a pick ("the second one, please"); anything else means it's another request. */
const PICK_WORDS = new Set(['the', 'a', 'option', 'options', 'number', 'numbers', 'pick', 'choose', 'go', 'with', 'i', "i'll", 'want', 'take', 'one', 'ones', 'please', "let's", 'lets', 'do', 'and', 'or', 'both', 'last', 'final', 'that', 'this', 'is', 'it', 'okay', 'ok', 'yes', 'just', 'like', 'prefer', 'id', "i'd", 'we', 'use', ...ORDINALS_LIST(), ...CARDINALS_LIST()])
function ORDINALS_LIST() {
  return ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth']
}
function CARDINALS_LIST() {
  return ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight']
}

/** Option numbers in an answer: "2", "the second one", "two and four", "number 3", "the last one". */
function picksOf(t: string, n: number): number[] {
  const out = new Set<number>()
  for (const m of t.matchAll(/\b(\d{1,2})\b/g)) out.add(Number(m[1]) - 1)
  ORDINALS.forEach((w, i) => new RegExp(`\\b${w}\\b`).test(t) && out.add(i))
  // "one" is a number only on its own or next to "number", "and", "or" ("the second one" is 2).
  CARDINALS.forEach((w, i) => (i === 0 ? /^one$|\b(number|option|and|or) one\b|\bone (and|or)\b/ : new RegExp(`\\b${w}\\b`)).test(t) && out.add(i))
  if (/\b(last|final) (one|option)\b|^(the )?last$/.test(t)) out.add(n - 1)
  return [...out].filter((i) => i >= 0 && i < n).sort((a, b) => a - b)
}

/**
 * A spoken or typed answer to a card. Null: it doesn't answer this card (likely a new request),
 * so it goes to Watson as usual.
 */
export function parseAskAnswer(text: string, ask: Pick<AgentAsk, 'kind' | 'options' | 'buttons' | 'multiple' | 'agent'>): AskAnswer | null {
  const raw = text.trim().replace(/[.!]+$/, '')
  const t = raw.toLowerCase().replace(/[,;]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (!t) return null
  const tell = TELL.exec(raw)
  if (ask.kind === 'approval') {
    const buttons = ask.buttons ?? []
    const find = (re: RegExp) => buttons.find((b) => re.test(b))
    if (t.split(' ').length > 8) return null
    if (NO_ONLY.test(t) || /^(please )?(deny|don'?t allow|reject|decline)\b/.test(t)) {
      const b = find(DENY)
      return b ? { type: 'button', label: b } : null
    }
    // Pressing a label the user said ("allow once", "always allow").
    const said = buttons.find((b) => t.includes(b.toLowerCase()))
    if (said) return { type: 'button', label: said }
    if (/\balways\b/.test(t)) {
      const b = find(/always/i)
      return b ? { type: 'button', label: b } : null
    }
    if (YES_ONLY.test(t) || /^(please )?(allow|approve)\b/.test(t)) {
      // The narrowest allow: "once" before "always".
      const b = find(/once|this (chat|session)/i) ?? buttons.find((x) => ALLOW.test(x) && !/always/i.test(x))
      return b ? { type: 'button', label: b } : null
    }
    return null
  }
  // "Tell it …" or "tell Claude …" (this AI's own name, its first word); "tell me …" is a request for Watson.
  if (tell && (PRONOUN.test(tell[1]) || tell[1].toLowerCase() === (ask.agent ?? '').split(/\s+/)[0].toLowerCase())) return { type: 'text', text: tell[2].trim() }
  if (ask.kind === 'options') {
    const n = ask.options?.length ?? 0
    if (t.split(' ').length > 10) return null
    // A pick, and nothing else: "set a timer for 2 minutes" has a number in it but isn't an answer.
    const onlyPick = t.split(' ').every((w) => PICK_WORDS.has(w.replace(/[?']/g, (c) => (c === "'" ? "'" : ''))) || /^\d{1,2}$/.test(w))
    let picks = onlyPick ? picksOf(t, n) : []
    if (!picks.length) {
      // Words from a title ("the subagent").
      const words = t.split(' ').filter((w) => w.length > 3 && !['that', 'this', 'with', 'please', 'want', 'choose', 'pick', 'option'].includes(w))
      const scored = (ask.options ?? []).map((o, i) => ({ i, s: words.filter((w) => o.title.toLowerCase().includes(w)).length }))
      const best = scored.sort((a, b) => b.s - a.s)[0]
      if (best && best.s > 0 && scored.filter((x) => x.s === best.s).length === 1) picks = [best.i]
    }
    if (!picks.length) return NO_ONLY.test(t) ? { type: 'no' } : null
    return { type: 'options', picks: ask.multiple ? picks : picks.slice(0, 1) }
  }
  if (ask.kind === 'yesno') {
    if (NO_ONLY.test(t)) return { type: 'no' }
    if (YES_ONLY.test(t)) return { type: 'yes' }
    return null
  }
  return null
}

/** The words that go back into the agent's chat for an answer. */
/**
 * An answer as it came over IPC, checked against the ask it is for: option numbers that exist (one
 * unless several may be chosen), a string label, text of a sane length. null: not an answer.
 */
export function cleanAnswer(raw: unknown, ask: Pick<AgentAsk, 'options' | 'multiple'>): AskAnswer | { type: 'file' } | { type: 'dismiss' } | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  switch (r.type) {
    case 'options': {
      const n = ask.options?.length ?? 0
      const picks = [...new Set(Array.isArray(r.picks) ? r.picks.filter((i): i is number => Number.isInteger(i) && i >= 0 && i < n) : [])]
      return picks.length ? { type: 'options', picks: ask.multiple ? picks : picks.slice(0, 1) } : null
    }
    case 'button':
      return typeof r.label === 'string' && r.label ? { type: 'button', label: r.label } : null
    case 'text': {
      const t = typeof r.text === 'string' ? r.text.trim().slice(0, 4000) : ''
      return t ? { type: 'text', text: t } : null
    }
    case 'yes':
    case 'no':
    case 'file':
    case 'dismiss':
      return { type: r.type }
    default:
      return null
  }
}

const norm = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/**
 * Right before one of an app's approval buttons is pressed: the same prompt is still on screen (its
 * question and every one of its buttons in one window). Another approval with the same "Allow"
 * button that took its place is never approved by a pick made for the first one.
 */
export function approvalStillShown(windows: { lines: string[]; buttons?: string[] }[], ask: Pick<AgentAsk, 'question' | 'buttons'>, label: string): boolean {
  const q = norm(ask.question).slice(0, 160)
  return windows.some((w) => {
    const buttons = w.buttons ?? []
    if (!buttons.includes(label) || !(ask.buttons ?? []).every((b) => buttons.includes(b))) return false
    return !q || norm(w.lines.join(' ')).includes(q)
  })
}

export function answerText(ask: Pick<AgentAsk, 'options'>, a: AskAnswer): string {
  if (a.type === 'options') {
    const chosen = a.picks.map((i) => `${i + 1}. ${ask.options?.[i]?.title ?? ''}`)
    return `${chosen.length > 1 ? 'I choose these' : 'I choose'}: ${chosen.join('; ')}.`
  }
  if (a.type === 'yes') return 'Yes, go ahead.'
  if (a.type === 'no') return "No, don't do that."
  if (a.type === 'text') return a.text
  return ''
}

/** The pill's and the notification's short line. */
export function askHeadline(a: Pick<AgentAsk, 'agent' | 'kind'>): string {
  if (a.kind === 'approval') return `${a.agent} needs your approval`
  if (a.kind === 'file') return `${a.agent} is asking for a file`
  return `${a.agent} has a question for you`
}

/** Reminders: one, after 10 minutes of no answer. */
export const REMIND_AFTER_MS = 10 * 60_000
export function needsReminder(a: Pick<AgentAsk, 'at' | 'reminded' | 'state'>, now: number): boolean {
  return a.state === 'open' && !a.reminded && now - a.at >= REMIND_AFTER_MS
}

// ---- Personal agents' web pages (Claude Duet, ChatGPT…): what they wait on you for ----
// A web agent asks with its own buttons ("Allow" / "Deny", "Continue" / "Cancel", "Upload" / "Not now", "Sign" /
// "Decline"). Both kinds must show, so a lone Send or Cancel in the page's chrome never counts.
export const WEB_ALLOW = /^(allow|always allow|allow once|approve|continue|confirm|proceed|yes|accept|agree|grant|upload|attach|submit|sign|ok|okay|go ahead|apply|take control|let claude)\b/i
export const WEB_DENY = /^(deny|don'?t allow|do not allow|decline|reject|cancel|no|not now|skip|dismiss|take over)\b/i

/** The agent's own choice buttons on a web page, when it shows both a go-ahead and a no. */
export function webApprovalButtons(buttons: string[]): string[] | null {
  const labels = [...new Set(buttons.map((b) => b.replace(/\s+/g, ' ').trim()).filter((b) => b && b.length <= 40))]
  const mine = labels.filter((b) => WEB_ALLOW.test(b) || WEB_DENY.test(b))
  if (!mine.some((b) => WEB_ALLOW.test(b)) || !mine.some((b) => WEB_DENY.test(b))) return null
  return mine.slice(0, 4)
}

/**
 * What a web agent waits on you for: its own buttons (an approval, the question being the prompt's line that asks), else a
 * question asked in words at the end of its newest message (only once it has finished: `idle`).
 */
export function classifyPageAsk(input: { lines: string[]; buttons: string[]; idle: boolean; near?: string[] }): AskRead | null {
  const buttons = webApprovalButtons(input.buttons)
  const flat = (l: string) => l.replace(/\s+/g, ' ').trim()
  const isButton = (l: string) => input.buttons.some((b) => flat(b) === l)
  // A sentence that only tells you how to answer ("Answer with one tap: Yes, No, Not now", "Tap one below"): it names the
  // buttons or a tap, never the question. Dropped from every line (it can trail the question on the same line).
  const labels = input.buttons.map((b) => flat(b).toLowerCase()).filter((b) => b.length > 1)
  const howTo = (t: string) => {
    const low = t.toLowerCase()
    return /\bsends? (?:it|this|that) as (?:your|a) (?:reply|answer|message)\b|\b(?:one|a single) tap\b|\btap (?:one|an?|the) (?:button|option|answer)|\b(?:answer|reply|respond|choose|pick)(?: below| with (?:one|a) (?:tap|click|button))\b/i.test(t) || labels.filter((b) => low.includes(b)).length >= 2
  }
  const withoutHowTo = (l: string) => {
    const kept = l.split(/(?<=[.?!])\s+(?=[A-Z])/).filter((x) => !howTo(x)).join(' ').trim()
    return kept
  }
  const lines = input.lines.map(flat).filter((l) => l && !isButton(l)).map(withoutHowTo).filter(Boolean)
  if (buttons) {
    // The words right by the buttons are often only their hints ("Sends it as your reply"): the question is looked for in
    // the agent's own message first, and the hints are used only when that has none.
    const near = (input.near ?? []).map(flat).filter((l) => l && !isButton(l)).map(withoutHowTo).filter(Boolean)
    const asks = (l: string) => /\b(allow|permission|approve|wants? to|would like to|access|upload|sign|submit|confirm|continue|proceed|share|send|pay)\b/i.test(l) && l.length <= 300
    const hint = (l: string) => near.includes(l) && l.length < 40 && !/\?\s*$/.test(l) && !asks(l)
    const own = lines.filter((l) => !hint(l))
    const qOf = (pool: string[]) => [...pool].reverse().find((l) => /\?\s*$/.test(l) && l.length <= 300) ?? [...pool].reverse().find(asks)
    // The words right by its buttons when they ask (a permission card, a dialog), else its own message's last asking line
    // before any hints there ("Sends it as your reply" was once read as a request to send).
    const q = qOf(near.filter((l) => !hint(l))) ?? qOf(own) ?? own[own.length - 1] ?? near[0]
    // What came just before the question in the same message (up to three lines, ~360 characters).
    const at = q ? own.lastIndexOf(q) : -1
    const before = at > 0 ? own.slice(Math.max(0, at - 3), at) : []
    const context = clip(before.join(' '), 360)
    const command = askCommand(lines.slice(-8))
    // The whole newest message (its lines as written), for the card's More.
    // Everything it says there: its message and the words by the buttons (never the buttons or how-to-answer hints).
    const all = lines.filter((l, i) => lines.indexOf(l) === i)
    const message = clip(all.join('\n'), 2400)
    const summary = okLine(q, buttons)
    const question = q ? clip(q, 260) : `${summary}.`
    return { kind: 'approval', question, buttons, summary, ...(q ? {} : { guessed: true }), ...(command ? { command } : {}), ...(context ? { context } : {}), ...(all.length && message !== question ? { message } : {}) }
  }
  if (!input.idle) return null
  const read = classifyAsk({ lines })
  return read && read.kind !== 'approval' && read.kind !== 'file' ? read : null
}

/**
 * One plain line saying what the agent's go-ahead does, for the card's header: from its question ("Can I upload
 * resume.pdf to jobs.acme.com?" → "Wants to upload resume.pdf to jobs.acme.com"), else from its go-ahead button
 * ("Yes, tailor it" → "Needs your OK to tailor it", "Upload" → "Needs your OK to upload", "Allow" → "Needs your permission").
 */
export function okLine(question: string | undefined, buttons: string[]): string {
  const tidy = (t: string) => clip(t.replace(/\s+/g, ' ').replace(/[\s,.;:!?]+$/, '').trim(), 90)
  const q = (question ?? '').replace(/\s+/g, ' ').trim()
  const wants = q.match(/\b(?:wants?|would like|needs?|is (?:about|trying|ready)) to ((?:[^.?!]|\.(?=\S)){3,140})/i) ?? q.match(/\b(?:may|can|could|shall|should) I ((?:[^.?!]|\.(?=\S)){3,140})\?/i) ?? q.match(/\b(?:allow|let) (?:me|it|claude|grok|chatgpt|gemini|the agent) to ((?:[^.?!]|\.(?=\S)){3,140})/i)
  if (wants) return `Wants to ${tidy(wants[1].replace(/^(?:go ahead and|please)\s+/i, '').replace(/,?\s+(?:before|after|so that|so|because|since|when|while|if|once|unless)\s+(?:I|we|it|you)\b.*$/i, ''))}`
  const go = buttons.find((b) => WEB_ALLOW.test(b)) ?? ''
  const rest = go.replace(/^(?:yes|ok(?:ay)?|sure|go ahead|confirm)\b[\s,!:-]*/i, '').trim()
  if (rest && !/^(?:allow|always allow|allow once|approve|accept|agree|grant|ok|okay)\b/i.test(rest)) return `Needs your OK to ${tidy(rest.charAt(0).toLowerCase() + rest.slice(1))}`
  if (/^(?:allow|always allow|allow once|approve|grant)\b/i.test(go)) return 'Needs your permission'
  return 'Needs your OK'
}
