// Which note "my grocery note" means, among the notes whose title matched.

export type NoteCandidate = { id: string; title: string; modified: number }
export type NotePick = { note: NoteCandidate } | { several: NoteCandidate[] } | { none: true }

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')

/**
 * Reading: the exact title wins, else the most recently edited match (reading the wrong one is
 * harmless and quick to correct). Adding to a note (`strict`): the exact title, or the only match;
 * several close ones are asked about, never guessed.
 */
export function pickNote(query: string, found: NoteCandidate[], strict = false): NotePick {
  if (!found.length) return { none: true }
  const q = norm(query)
  const exact = found.filter((n) => norm(n.title) === q || norm(n.title) === `${q} note` || norm(n.title) === `${q} list`)
  const pool = exact.length ? exact : found
  const newest = [...pool].sort((a, b) => b.modified - a.modified)
  if (!strict || newest.length === 1) return { note: newest[0] }
  return { several: newest.slice(0, 6) }
}

/** Lines to add to a note, as Notes HTML (one <div> per line; an empty line stays empty). */
export function noteLinesHtml(text: string): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  return text
    .replace(/\s+$/, '')
    .split('\n')
    .map((l) => `<div>${esc(l) || '<br>'}</div>`)
    .join('')
}
