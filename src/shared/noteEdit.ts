// Editing a note from its widget (pure, unit-tested). Only plain notes are edited in place: any checklist, picture,
// table, link or styled text would be lost when the text is written back, so those stay add-a-line only.

/** Tags a plain note is made of (Notes writes a title as <h1> and each line as a <div>). */
const PLAIN_TAGS = new Set(['div', 'br', 'h1', 'h2', 'h3', 'p', 'span', 'html', 'head', 'body', 'meta'])

/** Whether writing the note back as text loses nothing: only plain tags, no attachments or styles. */
export function plainNote(html: string): boolean {
  if (/<(img|object|table|a|ul|ol|li|input|attachment)\b/i.test(html)) return false
  if (/style="[^"]*(font-weight|text-decoration|color|font-style)/i.test(html)) return false
  for (const m of html.matchAll(/<\/?([a-z0-9]+)/gi)) if (!PLAIN_TAGS.has(m[1].toLowerCase())) return false
  return true
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * The note's HTML from its text: the first line is the title (a heading if it was one before), each other line a
 * <div>, empty lines kept.
 */
export function noteHtml(text: string, headingTitle: boolean): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const title = lines.shift() ?? ''
  const head = headingTitle ? `<div><h1>${esc(title)}</h1></div>` : `<div>${esc(title) || '<br>'}</div>`
  return head + lines.map((l) => `<div>${esc(l) || '<br>'}</div>`).join('')
}

/** Whether the note's title is written as a heading (kept that way when it's saved). */
export const titleIsHeading = (html: string) => /^\s*(<[^>]+>\s*)*<h1\b/i.test(html.replace(/<(html|head|body|meta)[^>]*>/gi, ''))
