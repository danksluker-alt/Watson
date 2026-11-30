// The word book: words Watson always spells your way, replacements and snippets, applied to what you
// dictate (on this Mac, no API call). Pure, so it runs in the unit tests as it is.
//
// Ported from Coucou's FlowText (github.com/Louis-CFM/coucou, NotchBuddy/Sources/App/FlowText.swift),
// MIT License, Copyright (c) 2026 Louis Raillé. See THIRD_PARTY_NOTICES.md.

/** A phrase written another way: "cloud code" → "Claude Code". */
export type Replacement = { from: string; to: string }
/** Say the trigger, get the whole text: "my signature" → "Best,\nDan". */
export type Snippet = { trigger: string; text: string }
export type Wordbook = { words: string[]; replacements: Replacement[]; snippets: Snippet[] }

export const emptyWordbook = (): Wordbook => ({ words: [], replacements: [], snippets: [] })

/**
 * A dictation ready to use, its snippets still set aside: each trigger heard became a mark (⟦1⟧) so
 * nothing else (replacements, the dictionary, spoken commands) touches the snippet's own text;
 * `finishSnippets` puts the texts in at the very end.
 */
export type Prepared = { text: string; snippets: Record<string, string> }

const LETTER = /[\p{L}\p{N}]/u
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The letters-and-digits runs of a phrase: "Rendez-vous !" → ["Rendez", "vous"]. */
export function tokens(s: string): string[] {
  return s.match(/[\p{L}\p{N}]+/gu) ?? []
}

/** Every occurrence of `phrase` as whole words, ignoring case and what separates its words. */
function pattern(phrase: string): RegExp | null {
  const parts = tokens(phrase)
  if (!parts.length) return null
  const body = parts.map(escape).join('[^\\p{L}\\p{N}]+')
  return new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, 'giu')
}

/** `phrase` replaced by `replacement` wherever it appears as whole words ("art" never matches in "party"). */
export function replacing(phrase: string, replacement: string, text: string): string {
  const re = pattern(phrase)
  return re ? text.replace(re, () => replacement) : text
}

/** Whether `phrase` appears in `text` as whole words. */
export function containsPhrase(phrase: string, text: string): boolean {
  return pattern(phrase)?.test(text) ?? false
}

/** Only words of letters, digits, spaces, hyphens and apostrophes get their spelling fixed ("C++" would match every lone "c"). */
export function isPlainWord(word: string): boolean {
  const letters = [...word].filter((c) => LETTER.test(c)).length
  return letters >= 2 && /^[\p{L}\p{N} '’-]+$/u.test(word)
}

/** Snippet triggers set aside first (said as is), then the replacements, then the dictionary's spellings. */
export function prepareText(text: string, book: Wordbook, opts: { snippets?: boolean } = {}): Prepared {
  let out = text
  const marks: Record<string, string> = {}
  if (opts.snippets !== false) {
    book.snippets.forEach((s, i) => {
      if (!s.text || !tokens(s.trigger).length) return
      const mark = `⟦${i + 1}⟧`
      const next = replacing(s.trigger, mark, out)
      if (next !== out) {
        marks[mark] = s.text
        out = next
      }
    })
  }
  for (const r of book.replacements) if (r.to.trim()) out = replacing(r.from, r.to, out)
  for (const w of book.words) if (isPlainWord(w)) out = replacing(w, w, out)
  return { text: out, snippets: marks }
}

/** The marks replaced by their snippets' text. */
export function finishSnippets(text: string, snippets: Record<string, string>): string {
  let out = text
  for (const [mark, body] of Object.entries(snippets)) out = out.split(mark).join(body)
  return out
}

/** Everything at once: snippets (unless off), replacements and the dictionary. */
export function applyWordbook(text: string, book: Wordbook, opts: { snippets?: boolean } = {}): string {
  const p = prepareText(text, book, opts)
  return finishSnippets(p.text, p.snippets)
}

/** Words the recognizer should expect: the dictionary, what replacements write, and snippet triggers. */
export function wordbookVocabulary(book: Wordbook): string[] {
  const all = [...book.words.filter(isPlainWord), ...book.replacements.map((r) => r.to).filter(isPlainWord), ...book.snippets.map((s) => s.trigger)]
  return [...new Set(all.map((x) => x.trim()).filter((x) => x && x.length <= 40))].slice(0, 100)
}

/** A word book as saved: trimmed, empty rows dropped, sizes capped (it rides along with every dictation). */
export function cleanWordbook(b: Partial<Wordbook> | undefined): Wordbook {
  const str = (x: unknown, n: number) => (typeof x === 'string' ? x.trim().slice(0, n) : '')
  const words = [...new Set((Array.isArray(b?.words) ? b.words : []).map((w) => str(w, 60)).filter(Boolean))].slice(0, 300)
  const replacements = (Array.isArray(b?.replacements) ? b.replacements : [])
    .map((r) => ({ from: str(r?.from, 80), to: str(r?.to, 200) }))
    .filter((r) => tokens(r.from).length && r.to)
    .slice(0, 200)
  const snippets = (Array.isArray(b?.snippets) ? b.snippets : [])
    .map((s) => ({ trigger: str(s?.trigger, 80), text: typeof s?.text === 'string' ? s.text.slice(0, 4000) : '' }))
    .filter((s) => tokens(s.trigger).length && s.text.trim())
    .slice(0, 100)
  return { words, replacements, snippets }
}
