/**
 * Requests the user makes again and again, spotted on this Mac with no model call: the same words (after
 * dropping "hey Watson", "can you", "please") at least 5 times on 3+ different days in the last 30 days.
 * The grouping idea is from Coucou's brain/src/recurrences.ts; this is new code.
 */

export type Repeat = { text: string; count: number; days: number; hour: number }

const FILLER = /^(?:(?:hey|hi|ok|okay) watson\s*,?\s*|(?:can|could|would|will) you\s+|please\s+|just\s+|tell me\s+)+/
/** The words that make two requests "the same". */
export function normalizeRequest(text: string): string {
  return text
    .toLowerCase()
    .replace(/[.,!?;:"“”]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(FILLER, '')
    .replace(/\s+(?:please|for me|now|thanks)$/, '')
    .trim()
}

export function repeatedRequests(turns: { you: string; at: number }[], now: number, minCount = 5, minDays = 3): Repeat[] {
  const since = now - 30 * 86_400_000
  const groups = new Map<string, { text: string; ats: number[] }>()
  for (const t of turns) {
    if (t.at < since || !t.you.trim()) continue
    const key = normalizeRequest(t.you)
    const words = key.split(' ').length
    if (words < 2 || words > 12) continue
    const g = groups.get(key) ?? { text: t.you.trim(), ats: [] }
    g.ats.push(t.at)
    groups.set(key, g)
  }
  const out: Repeat[] = []
  for (const g of groups.values()) {
    const days = new Set(g.ats.map((a) => new Date(a).toDateString())).size
    if (g.ats.length < minCount || days < minDays) continue
    const hours = g.ats.map((a) => new Date(a).getHours() + new Date(a).getMinutes() / 60)
    out.push({ text: g.text.replace(/[?.!]+$/, ''), count: g.ats.length, days, hour: Math.round(hours.reduce((a, b) => a + b, 0) / hours.length) })
  }
  return out.sort((a, b) => b.count - a.count)
}

/** "You've asked “weather in Provo” 7 times, usually around 8 am. Want it in your daily brief?" */
export function repeatSuggestion(r: Repeat): string {
  const h = r.hour % 24
  const when = h < 11 ? ` usually around ${h === 0 ? 12 : h > 12 ? h - 12 : h} ${h < 12 ? 'am' : 'pm'}` : ''
  return h < 11
    ? `You've asked “${r.text}” ${r.count} times,${when}. Want it in your daily brief?`
    : `You've asked “${r.text}” ${r.count} times lately. Want a routine that does it with one phrase?`
}
