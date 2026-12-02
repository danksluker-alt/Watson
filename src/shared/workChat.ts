// Work chat on the pill: a Google Chat message (the Google Chat app, or chat.google.com open in a browser, whose
// banners come from the browser) becomes a small note with the Chat logo, who wrote and the first words. At work
// (a work Focus, the Work view, or a work event on now) it stays a little longer. Pure, tested in tests/workChat.test.ts.

export type BannerNote = { app: string; title: string; body: string }
export type ChatMessage = { from: string; text: string; space?: string }

const BROWSERS = /^(google chrome|chrome|safari|arc|microsoft edge|brave browser|firefox|opera|vivaldi|orion|dia)$/i
const CHAT_SITE = /\bchat\.google\.com\b|\bmail\.google\.com\/chat\b/i

/** A Google Chat message from a banner, or null. Browser banners carry the site ("chat.google.com") as a subtitle,
 *  which parseBanner puts before the body ("chat.google.com · Thanks!"). */
export function workChatOf(n: BannerNote): ChatMessage | null {
  const app = n.app.trim()
  const fromApp = /^google chat$/i.test(app)
  const fromSite = BROWSERS.test(app) && (CHAT_SITE.test(n.body) || CHAT_SITE.test(n.title) || /\bgoogle chat\b/i.test(n.title))
  if (!fromApp && !fromSite) return null
  // Drop the site and any "Google Chat" label; what's left is the message.
  const parts = n.body
    .split(/\s+·\s+/)
    .map((x) => x.trim())
    .filter((x) => x && !CHAT_SITE.test(x) && !/^google chat$/i.test(x))
  let from = n.title.replace(/\s*[-–|]\s*google chat$/i, '').trim()
  let space: string | undefined
  // A space's banner: "Mick Smith in 02-A Portuguese" or the space as title and "Mick Smith: text" as body.
  const inSpace = /^(.+?)\s+in\s+(.+)$/.exec(from)
  if (inSpace) [from, space] = [inSpace[1], inSpace[2]]
  let text = parts.join(' · ')
  // "Sender: message" in the body: the title was the space (or just "Google Chat").
  const said = /^([^:.!?\n]{2,40}):\s+(.+)$/s.exec(text)
  if (said) {
    if (from && from !== said[1] && !/^google chat$/i.test(from)) space ??= from
    from = said[1].trim()
    text = said[2]
  }
  if (!from || /^google chat$/i.test(from)) from = 'Google Chat'
  text = text.replace(/\s+/g, ' ').trim()
  if (!text && from === 'Google Chat') return null
  return { from, text, ...(space ? { space } : {}) }
}

/** Whether you look to be at work: a Focus that means work, Today on its Work view, or a work event on now. */
export function atWork(c: { focus?: string | null; view?: string | null; workEventNow?: boolean }): boolean {
  if (c.focus && /\b(work|office|job|shift|meeting)\b/i.test(c.focus)) return true
  if (c.view === 'work') return true
  return Boolean(c.workEventNow)
}

/** How long the note stays: at work a little longer, else a short glance. */
export const chatNoteMs = (work: boolean) => (work ? 9000 : 5500)

/** The pill's words: "Mick Smith" and the message's first words. */
export function chatLine(m: ChatMessage, max = 34): { text: string; sub: string } {
  const text = m.from.length > 22 ? `${m.from.slice(0, 21)}…` : m.from
  const sub = m.text.length > max ? `${m.text.slice(0, max - 1)}…` : m.text
  return { text, sub }
}
