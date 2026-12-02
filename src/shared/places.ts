// Where "add this to my quote notes" goes. The first time a place is named, Watson finds the notes and Reminders lists
// that fit and, unless one clearly does, asks with a card (with a "new note" option); the pick is remembered under the
// place's key ("quote"), so "add this to my quote book" later goes straight there. Pure, unit-tested.

export type Place = { kind: 'note'; id: string; title: string } | { kind: 'list'; name: string }
/** An option on the card: an existing note or list, or one to make. */
export type PlaceOption = { kind: 'note'; id: string; title: string } | { kind: 'list'; name: string } | { kind: 'newNote'; title: string } | { kind: 'newList'; name: string } | { kind: 'browse' }

const FILLER = new Set(['my', 'the', 'a', 'an', 'to', 'in', 'into', 'on', 'of', 'for', 'this', 'that', 'apple', 'note', 'notes', 'list', 'lists', 'book', 'file', 'page', 'doc', 'document', 'app', 'reminder', 'reminders', 'collection', 'journal'])

/** One word, singular: "quotes" → "quote", "groceries" → "grocery", "boxes" → "box". */
export function singular(w: string): string {
  if (w.length > 4 && w.endsWith('ies')) return `${w.slice(0, -3)}y`
  if (/(s|x|ch|sh)es$/.test(w) && w.length > 4) return w.slice(0, -2)
  if (w.endsWith('s') && !w.endsWith('ss') && w.length > 3) return w.slice(0, -1)
  return w
}

/** What a place is called underneath its wrapping: "my quote notes" / "quote book" / "Quotes" → "quote"; "shopping list" → "shopping". */
export function placeKey(phrase: string): string {
  const words = phrase
    .toLowerCase()
    .replace(/[^\p{L}\p{N}' ]+/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
  const kept = words.filter((w) => !FILLER.has(w)).map(singular)
  // All wrapping ("my notes"): the wrapping word itself is the name.
  return (kept.length ? kept : words.filter((w) => !/^(my|the|a|an|to|in|into|on|of|for|this|that)$/.test(w)).map(singular)).join(' ').trim()
}

/** Whether a note title or list name fits the key ("Quotes", "Quote book", "Favourite quotes" all fit "quote"). */
export function fits(name: string, key: string): boolean {
  const have = placeKey(name).split(' ')
  return key.split(' ').every((k) => have.includes(k) || have.some((h) => h.startsWith(k) || k.startsWith(h)))
}

/** A title for a new note or list: "quote" → "Quotes", "shopping" → "Shopping list", "thought" → "Thoughts". */
export function newTitle(key: string, kind: 'note' | 'list'): string {
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
  if (/ing$/.test(key)) return cap(`${key} list`)
  const last = key.split(' ').pop() ?? key
  const plural = /(s|x|ch|sh)$/.test(last) ? `${key}es` : /[^aeiou]y$/.test(last) ? `${key.slice(0, -1)}ies` : `${key}s`
  return cap(kind === 'list' ? plural : plural)
}

/** Lists are what Reminders is for: shopping, groceries, to-dos, packing. A quote or a thought goes in a note. */
export const LISTY = /\b(shop|shopping|grocer|grocery|to ?do|todo|packing|errand|buy|supplies|checklist|list)\b/i

/**
 * What the card offers: the notes and lists that fit, then a new note (and a new list for list-like places),
 * the likelier kind first. `auto`: one clear fit, used without asking.
 */
export function placeOptions(
  phrase: string,
  notes: { id: string; title: string }[],
  lists: string[],
  want: 'note' | 'list' | 'any',
): { key: string; auto?: Place; options: PlaceOption[] } {
  const key = placeKey(phrase)
  const listy = want === 'list' || (want === 'any' && LISTY.test(phrase))
  const n = want === 'list' ? [] : notes.filter((x) => fits(x.title, key)).slice(0, 4)
  const l = want === 'note' ? [] : [...new Set(lists)].filter((x) => fits(x, key)).slice(0, 3)
  // One clear place: the only note that fits, with no list competing (or the only list, for a list).
  if (n.length === 1 && !l.length) return { key, auto: { kind: 'note', id: n[0].id, title: n[0].title }, options: [] }
  if (l.length === 1 && !n.length) return { key, auto: { kind: 'list', name: l[0] }, options: [] }
  const found: PlaceOption[] = listy
    ? [...l.map((name) => ({ kind: 'list' as const, name })), ...n.map((x) => ({ kind: 'note' as const, id: x.id, title: x.title }))]
    : [...n.map((x) => ({ kind: 'note' as const, id: x.id, title: x.title })), ...l.map((name) => ({ kind: 'list' as const, name }))]
  const make: PlaceOption[] = []
  if (want !== 'list') make.push({ kind: 'newNote', title: newTitle(key, 'note') })
  if (want === 'list' || listy) make[listy ? 'unshift' : 'push']({ kind: 'newList', name: newTitle(key, 'list') })
  // Their quotes may live in a note called something else ("Words to live by"): one more row lists recent notes.
  const browse: PlaceOption[] = want === 'list' ? [] : [{ kind: 'browse' }]
  return { key, options: [...found, ...make, ...browse] }
}

/** The card's row for an option: a title and a short detail. */
export function optionLabel(o: PlaceOption): { title: string; detail: string; app: 'notes' | 'reminders' } {
  if (o.kind === 'note') return { title: o.title, detail: 'Note in Apple Notes', app: 'notes' }
  if (o.kind === 'list') return { title: o.name, detail: 'Reminders list', app: 'reminders' }
  if (o.kind === 'newNote') return { title: `New note: ${o.title}`, detail: 'Make it in Apple Notes', app: 'notes' }
  if (o.kind === 'browse') return { title: 'Another note…', detail: 'Pick from your recent notes', app: 'notes' }
  return { title: `New list: ${o.name}`, detail: 'Make it in Reminders', app: 'reminders' }
}

/** What goes into a note: the text as given, or the items one per line with a bullet. */
export function noteText(text: string | undefined, items: string[] | undefined): string {
  const lines = (items ?? []).map((i) => i.trim()).filter(Boolean)
  if (lines.length) return lines.map((l) => (/^[-•*]\s/.test(l) ? l.replace(/^[-*]\s/, '• ') : `• ${l}`)).join('\n')
  return (text ?? '').trim()
}

/** What goes into a list: the items, or the text split into lines (or commas, for a spoken list). */
export function listItems(text: string | undefined, items: string[] | undefined): string[] {
  const given = (items ?? []).map((i) => i.trim()).filter(Boolean)
  if (given.length) return given
  const t = (text ?? '').trim()
  if (!t) return []
  const lines = t.split('\n').map((l) => l.replace(/^[-•*]\s*/, '').trim()).filter(Boolean)
  return lines.length > 1 ? lines : t.split(/,\s*|\s+and\s+/).map((x) => x.trim()).filter(Boolean)
}
