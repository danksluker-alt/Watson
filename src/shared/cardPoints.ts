// A card's text, made easy to scan. The model sometimes writes a card's body as one long run-on list ("Open apps, files
// and websites; control volume, mute, dark or light mode; read the screen…"). Short bodies stay a sentence; a long body
// that is really a list becomes its items, each starting with a capital, without the trailing "and"/full stop.

const MAX_POINTS = 8

const tidy = (s: string) => {
  const t = s
    .trim()
    .replace(/^(and|or|plus)\s+/i, '')
    .replace(/[.;,\s]+$/, '')
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : ''
}

/** The body's items when it reads as a list, else null (keep it as a sentence). */
export function cardPoints(body: string | undefined): string[] | null {
  const text = (body ?? '').trim()
  if (!text) return null
  // Lines or bullets the model already wrote.
  const lines = text
    .split(/\n+/)
    .map((l) => l.replace(/^\s*(?:[-•*·]|\d+[.)])\s+/, ''))
    .filter((l) => l.trim())
  if (lines.length >= 2) return lines.map(tidy).filter(Boolean).slice(0, MAX_POINTS)
  // Semicolons or middle dots separate items.
  const parts = text.split(/\s*[;·]\s*/).filter((p) => p.trim())
  if (parts.length >= 3 || (parts.length === 2 && text.length > 90)) return parts.map(tidy).filter(Boolean).slice(0, MAX_POINTS)
  // A long comma list with no full stops inside reads better as items too.
  if (text.length > 110 && !/[.!?]\s/.test(text.replace(/[.!?]$/, ''))) {
    const commas = text.split(/\s*,\s*/).filter((p) => p.trim())
    if (commas.length >= 4 && commas.every((c) => c.split(/\s+/).length <= 8)) return commas.map(tidy).filter(Boolean).slice(0, MAX_POINTS)
  }
  return null
}
