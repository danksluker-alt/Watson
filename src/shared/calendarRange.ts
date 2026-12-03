// Which days a calendar request means: "today", "friday", "next week", "2026-12-04..2026-12-10".
// Anything it can't read is an error the model sees (and corrects), never a silent "today".

export type CalRange = { from: Date; days: number; title: string }

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const MAX_DAYS = 92
/** A search with no range looks this far ahead ("when is my dentist appointment?"). */
export const SEARCH_DAYS = 60

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/

function parseDate(s: string): Date | null {
  const m = DATE.exec(s.trim())
  if (!m) return null
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return d.getMonth() === Number(m[2]) - 1 ? d : null
}

/** Whole days from a to b (both at local midnight), safe across daylight-saving changes. */
const daysBetween = (a: Date, b: Date) => Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86_400_000)

const short = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

export function dayTitle(d: Date, now: Date): string {
  const n = daysBetween(startOfDay(now), d)
  if (n === 0) return 'Today'
  if (n === 1) return 'Tomorrow'
  return d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })
}

export function calendarRange(range: string | undefined, now: Date, opts: { search?: boolean } = {}): CalRange {
  const today = startOfDay(now)
  const r = (range ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
  const one = (d: Date): CalRange => ({ from: d, days: 1, title: dayTitle(d, now) })
  if (!r) return opts.search ? { from: today, days: SEARCH_DAYS, title: `Next ${SEARCH_DAYS} days` } : one(today)
  if (r === 'today') return one(today)
  if (r === 'tomorrow') return one(addDays(today, 1))
  if (r === 'yesterday') return one(addDays(today, -1))
  if (['week', 'this week', 'next 7 days', '7 days'].includes(r)) return { from: today, days: 7, title: 'Next 7 days' }
  if (r === 'next week') {
    // Monday to Sunday of the coming week.
    const monday = addDays(today, ((8 - today.getDay()) % 7) || 7)
    return { from: monday, days: 7, title: `Next week · ${short(monday)} – ${short(addDays(monday, 6))}` }
  }
  if (r === 'weekend' || r === 'this weekend') {
    const sat = today.getDay() === 0 ? addDays(today, -1) : addDays(today, (6 - today.getDay() + 7) % 7)
    const from = sat < today ? today : sat
    return { from, days: daysBetween(from, addDays(sat, 2)), title: 'This weekend' }
  }
  if (['month', 'this month', 'next 30 days', '30 days'].includes(r)) return { from: today, days: 30, title: 'Next 30 days' }
  // "friday", "this friday": the next one from today (today itself if it is that day). "next friday" said on a Friday
  // is a week away, never today.
  const wd = /^(this |next |on )?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)$/.exec(r)
  if (wd) {
    const ahead = (WEEKDAYS.indexOf(wd[2]) - today.getDay() + 7) % 7
    return one(addDays(today, ahead === 0 && wd[1] === 'next ' ? 7 : ahead))
  }
  const date = parseDate(r)
  if (date) return one(date)
  const span = /^(\d{4}-\d{2}-\d{2})\s*(?:\.\.|to|–|—|-(?=\s))\s*(\d{4}-\d{2}-\d{2})$/.exec(r)
  if (span) {
    const a = parseDate(span[1])
    const b = parseDate(span[2])
    if (a && b && b >= a) {
      const days = Math.min(MAX_DAYS, daysBetween(a, b) + 1)
      return { from: a, days, title: days === 1 ? dayTitle(a, now) : `${short(a)} – ${short(addDays(a, days - 1))}` }
    }
  }
  throw new Error(`I can't read the date range "${range}". Use today, tomorrow, week, next week, weekend, a weekday name, YYYY-MM-DD, or YYYY-MM-DD..YYYY-MM-DD.`)
}

/** Whether an event matches a search: every word of the query in its title or place, any case. */
export function eventMatches(query: string, e: { title: string; location?: string }): boolean {
  const hay = `${e.title} ${e.location ?? ''}`.toLowerCase()
  const words = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  return words.length > 0 && words.every((w) => hay.includes(w))
}

/** The same events asked for twice in one request (a model filling both `events` and the top-level fields) count once. */
export function dedupeEvents<T extends { title: string; start: string }>(list: T[]): T[] {
  const seen = new Set<string>()
  return list.filter((e) => {
    const key = `${e.title.trim().toLowerCase()}|${e.start.trim()}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
