// Claude Duet's own Mac app, driven from the notch while it stays in the background. The app names its parts for
// assistive tools (its message box, your bubbles, "is typing", approval cards, the voice call's buttons); the helper reads
// those (`duet.read`) and this file turns them into what Watson shows. Pure (tests/duetApp.test.ts).
import type { AskRead } from './agentAsk.ts'

export const DUET_BUNDLE = 'com.anthropic.aibo.macOS'

/** What the helper sees. `d`/`v` = a message's label and value as the app gives them. */
export type DuetRaw = {
  running: boolean
  /** The message box's label ("Message Claude Duet"); '' = none (signed out, another page). */
  box: string
  /** The box is empty, so nothing of yours would be replaced. */
  empty?: boolean
  typing?: boolean
  front?: boolean
  items?: { mine: boolean; d: string; v: string }[]
  /** The newest approval card still waiting for an answer. */
  ask?: { headline: string; lines: string[]; buttons: string[] } | null
  /** The voice call: its End button is there; `muted` from its mute button. */
  call?: boolean
  muted?: boolean
}
export type DuetMessage = { mine: boolean; text: string; n?: number }

const PLACE = /,\s*(\d[\d,.]*) of (\d[\d,.]*)\s*$/
const num = (s: string) => Number(s.replace(/[,.]/g, ''))

/** "You: hello, 12 of 40" (yours) and value "I'm free Friday" labelled "Claude, 2:31 PM, 13 of 40" (Claude's). */
export function duetMessages(items: DuetRaw['items'] = []): DuetMessage[] {
  const out: DuetMessage[] = []
  for (const i of items) {
    const at = PLACE.exec(i.d)
    const text = (i.mine ? i.d.replace(PLACE, '').replace(/^You:\s*/, '') : i.v).replace(/\u00a0/g, ' ').trim()
    if (text) out.push({ mine: i.mine, text, ...(at ? { n: num(at[1]) } : {}) })
  }
  // The app gives them in no particular order: their place in the chat decides (one without a place stays put at the end).
  return out.map((m, i) => ({ m, i })).sort((a, b) => (a.m.n ?? Infinity) - (b.m.n ?? Infinity) || a.i - b.i).map((x) => x.m)
}

const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

/** Everything Claude said after your words (the newest copy of them); null = your words aren't in the chat yet. */
export function duetReply(messages: DuetMessage[], asked: string): string | null {
  const want = squash(asked).slice(0, 48)
  if (!want) return null
  let at = -1
  messages.forEach((m, i) => {
    if (m.mine && squash(m.text).startsWith(want)) at = i
  })
  if (at < 0) return null
  return messages.slice(at + 1).filter((m) => !m.mine).map((m) => m.text).join('\n\n')
}

const DENY = /^(deny|don.?t|decline|not now|no\b|cancel|stop)/i

/** An approval card as the notch asks it: the app's own headline, words and buttons (what says no comes first). */
export function duetAsk(ask: DuetRaw['ask']): AskRead | null {
  if (!ask?.headline.trim()) return null
  const buttons = [...new Set(ask.buttons.map((b) => b.trim()).filter((b) => b && b.length <= 40 && !/^(show|hide|see|more|open|report|expand|collapse|details)\b/i.test(b)))].slice(0, 4)
  if (!buttons.length) return null
  buttons.sort((a, b) => Number(DENY.test(b)) - Number(DENY.test(a)))
  const lines = ask.lines.map((l) => l.trim()).filter((l) => l && l !== ask.headline.trim() && !buttons.includes(l))
  return { kind: 'approval', question: ask.headline.trim(), buttons, ...(lines.length ? { message: lines.join('\n').slice(0, 2400) } : {}) }
}

/** The web addresses in what Claude just said, for the call bar's buttons (https only, at most 3). */
export function linksIn(text: string): string[] {
  const found = text.match(/https:\/\/[^\s<>"')\]]+/g) ?? []
  return [...new Set(found.map((u) => u.replace(/[.,;:!?]+$/, '')))].slice(0, 3)
}
