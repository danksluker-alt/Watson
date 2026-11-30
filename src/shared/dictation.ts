// Dictating into the app you're in: what you say is typed at the cursor, and a few spoken commands
// are handled here, on this Mac (no API call): "comma", "period", "question mark", "new line",
// "new paragraph", "scratch that" (removes the last dictated phrase), "capitalize that", "all caps that".
// Pure: the session remembers the phrases it typed, and each utterance becomes one edit
// (backspaces, then text), so the helper makes a single round trip.

/** What this dictation session typed, phrase by phrase (each with its own leading space or none). */
export type DictationState = { phrases: string[] }
/** Press Backspace `deleteCount` times, then type `text`. */
export type DictationEdit = { deleteCount: number; text: string }

export const emptyDictation = (): DictationState => ({ phrases: [] })

type Piece = { kind: 'word'; text: string } | { kind: 'mark'; text: string } | { kind: 'break'; text: string }
type Command = { kind: 'piece'; piece: Piece } | { kind: 'scratch' } | { kind: 'capitalize' } | { kind: 'caps' }

// Longest first, so "new paragraph" wins over "new".
const COMMANDS: [string[], Command][] = [
  [['all', 'caps', 'that'], { kind: 'caps' }],
  [['capitalize', 'that'], { kind: 'capitalize' }],
  [['scratch', 'that'], { kind: 'scratch' }],
  [['question', 'mark'], { kind: 'piece', piece: { kind: 'mark', text: '?' } }],
  [['exclamation', 'mark'], { kind: 'piece', piece: { kind: 'mark', text: '!' } }],
  [['exclamation', 'point'], { kind: 'piece', piece: { kind: 'mark', text: '!' } }],
  [['full', 'stop'], { kind: 'piece', piece: { kind: 'mark', text: '.' } }],
  [['new', 'paragraph'], { kind: 'piece', piece: { kind: 'break', text: '\n\n' } }],
  [['new', 'line'], { kind: 'piece', piece: { kind: 'break', text: '\n' } }],
  [['comma'], { kind: 'piece', piece: { kind: 'mark', text: ',' } }],
  [['period'], { kind: 'piece', piece: { kind: 'mark', text: '.' } }],
  [['colon'], { kind: 'piece', piece: { kind: 'mark', text: ':' } }],
  [['semicolon'], { kind: 'piece', piece: { kind: 'mark', text: ';' } }],
]

/** A word as a command would match it: lower case, without the punctuation a recognizer adds. */
const bare = (w: string) => w.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')

/** The utterance as words, marks and commands, in order. */
export function parseUtterance(text: string): Command[] {
  const words = text.trim().split(/\s+/).filter(Boolean)
  const out: Command[] = []
  for (let i = 0; i < words.length; ) {
    const hit = COMMANDS.find(([ws]) => ws.every((w, k) => bare(words[i + k] ?? '') === w))
    if (hit) {
      out.push(hit[1])
      i += hit[0].length
      continue
    }
    const w = words[i++]
    out.push({ kind: 'piece', piece: /^[,.;:!?]+$/.test(w) ? { kind: 'mark', text: w } : { kind: 'word', text: w } })
  }
  return out
}

const sentenceEnd = (s: string) => s === '' || /[.!?]["'”’)]*\s*$/.test(s) || /\n$/.test(s)
const cap = (w: string) => w.replace(/^(\P{L}*)(\p{Ll})/u, (_m, a: string, b: string) => a + b.toUpperCase())

/** Types the pieces after the text already there: spaces between words, none before marks, capitals after a sentence. */
function render(pieces: Piece[], before: string): string {
  let out = ''
  let start = sentenceEnd(before)
  let space = before !== '' && !/\s$/.test(before)
  for (const p of pieces) {
    if (p.kind === 'word') {
      const w = start ? cap(p.text) : p.text
      out += (space ? ' ' : '') + w
      space = true
      start = /[.!?]$/.test(w)
    } else if (p.kind === 'mark') {
      out += p.text
      space = true
      start = /[.!?]$/.test(p.text)
    } else {
      out += p.text
      space = false
      start = true
    }
  }
  return out
}

const titleCase = (s: string) => s.replace(/(^|\s)(\p{Ll})/gu, (_m, a: string, b: string) => a + b.toUpperCase())

/** Characters as Backspace removes them (an emoji or an accented letter is one press). */
export function graphemes(s: string): number {
  if (!s) return 0
  const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment: (s: string) => Iterable<unknown> } }).Segmenter
  return Seg ? [...new Seg(undefined, { granularity: 'grapheme' }).segment(s)].length : [...s].length
}

/** The snippet marks (⟦1⟧, from the word book's `prepareText`) replaced by their text. */
const withSnippets = (s: string, snippets: Record<string, string>) => Object.entries(snippets).reduce((out, [mark, body]) => out.split(mark).join(body), s)

/**
 * Applies one utterance: the new session and the one edit that gets the app's text there.
 * `snippets`: marks left in the utterance by the word book, filled in once the phrase is laid out
 * (so spoken commands and capitals never touch a snippet's own text).
 */
export function applyDictation(state: DictationState, utterance: string, snippets: Record<string, string> = {}): { state: DictationState; edit: DictationEdit } {
  const old = state.phrases
  const phrases = [...old]
  let pending: Piece[] = []
  const flush = () => {
    if (!pending.length) return
    phrases.push(withSnippets(render(pending, phrases.join('')), snippets))
    pending = []
  }
  for (const c of parseUtterance(utterance)) {
    if (c.kind === 'piece') {
      pending.push(c.piece)
      continue
    }
    flush()
    if (c.kind === 'scratch') phrases.pop()
    else if (phrases.length) phrases[phrases.length - 1] = c.kind === 'caps' ? phrases[phrases.length - 1].toUpperCase() : titleCase(phrases[phrases.length - 1])
  }
  flush()
  // Only the end changes: remove what differs from the old text, then type the new end.
  let k = 0
  while (k < old.length && k < phrases.length && old[k] === phrases[k]) k++
  const kept = phrases.slice(-60)
  return { state: { phrases: kept }, edit: { deleteCount: graphemes(old.slice(k).join('')), text: phrases.slice(k).join('') } }
}
