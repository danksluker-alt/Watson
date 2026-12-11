// Dates on widgets (desktop widgets mirrored from an iPhone, website widgets, a window's text) are
// what the widget shows ("Tue 3", "Nov 3", "11/03/26"), and iPhone widgets on a Mac can lag by
// weeks. The model is told today's date with every widget read, and its wording is checked here:
// "tonight" or "tomorrow" is only said when the items really are dated today or tomorrow. Pure.

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const DAY_MS = 86_400_000

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())

/** The line every widget read starts with, so dates on it can be placed. */
export function nowLine(now: Date): string {
  const day = now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
  const time = now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  return `Right now it is ${day}, ${time}.`
}

/** How the model is to read dates on a widget (kept short: it goes with each widget read). */
export const DATE_RULES =
  'Dates on it are as the widget shows them: place each against today. A bare weekday and day ("Tue 3") is the nearest such date (Tue 3 = the 3rd of this or last month). An item dated before today is past due (say "past due since Nov 3"), never "tonight" or "tomorrow"; say tonight or tomorrow only for items dated today or tomorrow. If everything on it is weeks old, say the widget looks out of date (iPhone widgets on a Mac can lag).'

/** The date a bare "Tue 3" means: the one with that weekday and day of the month nearest to today. */
export function resolveWeekdayDay(weekday: number, day: number, now: Date): Date | null {
  const today = startOfDay(now)
  let best: Date | null = null
  for (let k = -70; k <= 40; k++) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + k)
    if (d.getDate() === day && d.getDay() === weekday && (!best || Math.abs(k) < Math.abs((best.getTime() - today.getTime()) / DAY_MS))) best = d
  }
  return best
}

/** Month and day without a year: this year's, or last year's when that is far ahead. */
function monthDay(month: number, day: number, now: Date, year?: number): Date | null {
  if (month < 0 || month > 11 || day < 1 || day > 31) return null
  if (year !== undefined) return new Date(year < 100 ? 2000 + year : year, month, day)
  const d = new Date(now.getFullYear(), month, day)
  if (d.getTime() - now.getTime() > 200 * DAY_MS) d.setFullYear(d.getFullYear() - 1)
  return d
}

/** The dates written in a widget's items ("Tue 3, 11:59 PM", "Nov 3", "11/03/26", "Attendance - 11/04/26"). */
export function widgetDates(text: string, now: Date): Date[] {
  const out: Date[] = []
  // Watson's own lines that go with every widget read (today's date, the "Tue 3" example) are not the widget's dates:
  // counted, today's date switched off the out-of-date warning and let "tonight" through.
  const t = text.split(DATE_RULES).join(' ').replace(/Right now it is [^.]*?\d{4}, [^.]*?[AP]M\./g, ' ').toLowerCase()
  // "Tue 3", "Tuesday 3", "Tue, 3"
  for (const m of t.matchAll(/\b(sun|mon|tue|wed|thu|fri|sat)[a-z]*\.?,?\s+(\d{1,2})(?!\s*[:/\d])(?!\s*(?:am|pm))\b/g)) {
    const d = resolveWeekdayDay(DAYS.indexOf(m[1]), Number(m[2]), now)
    if (d) out.push(d)
  }
  // "Nov 3", "November 3, 2026"
  for (const m of t.matchAll(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?\b/g)) {
    const d = monthDay(MONTHS.indexOf(m[1]), Number(m[2]), now, m[3] ? Number(m[3]) : undefined)
    if (d) out.push(d)
  }
  // "11/03/26", "11/3"
  for (const m of t.matchAll(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/g)) {
    const d = monthDay(Number(m[1]) - 1, Number(m[2]), now, m[3] ? Number(m[3]) : undefined)
    if (d) out.push(d)
  }
  return out
}

const RELATIVE = /\b(tonight|tomorrow|this evening|later today|due today)\b/i
const sentences = (t: string) => (t.match(/[^.!?]+(?:[.!?]+["'”’)]*|$)/g) ?? []).map((s) => s.trim()).filter(Boolean)
const short = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

/**
 * The reply as it may be said, given the dates on the widget's items: sentences that call them
 * "tonight" or "tomorrow" when none is dated today or tomorrow are replaced by what the dates say.
 * Returns the reply unchanged when there is nothing to check.
 */
export function holdWidgetDates(reply: string, dates: Date[], now: Date, warnStale = true): string {
  reply = fixWeekdays(reply, now)
  const today0 = startOfDay(now).getTime()
  // Every item weeks old: the widget itself hasn't refreshed (seen: a Canvas widget still showing November in December).
  const stale = warnStale && dates.length > 0 && dates.every((d) => today0 - startOfDay(d).getTime() >= 14 * DAY_MS)
  // "No homework is due today" next to a stale widget is kept (the warning goes first); "tonight"/"tomorrow" claims are fixed.
  const fixed = stale && !/\b(tonight|tomorrow|this evening|later today)\b/i.test(reply) ? reply : relativeFixed(reply, dates, now)
  // Said first, so "No homework is due today" isn't taken as the truth.
  return stale && !/out of date/i.test(fixed) ? `Heads up: this widget hasn't refreshed since about ${short(dates.reduce((a, b) => (a > b ? a : b)))}, so it's out of date. ${fixed}` : fixed
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/**
 * "due this Monday, the 9th" when Monday the 9th was last month: the weekday and day are placed on the real calendar
 * (the nearest date with both); one that has passed is said with its month and as past ("Monday, Nov 9, already past").
 */
export function fixWeekdays(reply: string, now: Date): string {
  const today = startOfDay(now).getTime()
  return reply.replace(
    /\b(?:(this|next|on|coming)\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday),?\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?\b(?!\s*[:/])/gi,
    (all, lead: string | undefined, wd: string, n: string) => {
      const d = resolveWeekdayDay(WEEKDAYS.findIndex((w) => w.toLowerCase() === wd.toLowerCase()), Number(n), now)
      if (!d || startOfDay(d).getTime() >= today) return all
      const name = WEEKDAYS[d.getDay()]
      return `${lead && lead.toLowerCase() === 'on' ? 'on ' : ''}${name}, ${short(d)}, already past`
    },
  )
}

function relativeFixed(reply: string, dates: Date[], now: Date): string {
  if (!dates.length || !RELATIVE.test(reply)) return reply
  const today = startOfDay(now).getTime()
  const near = dates.some((d) => {
    const k = Math.round((startOfDay(d).getTime() - today) / DAY_MS)
    return k === 0 || k === 1
  })
  if (near) return reply
  const parts = sentences(reply)
  const uniq = [...new Map(dates.map((d) => [startOfDay(d).getTime(), d])).values()].sort((a, b) => a.getTime() - b.getTime())
  const named = uniq.slice(0, 3).map(short).join(', ')
  const past = uniq.every((d) => startOfDay(d).getTime() < today)
  const old = uniq.every((d) => today - startOfDay(d).getTime() >= 14 * DAY_MS)
  const fix = past
    ? `Those items are dated ${named}, so they're past due, not coming up.${old ? ' The widget looks out of date; widgets from an iPhone can lag on the Mac.' : ''}`
    : `Those items are dated ${named}.`
  // The first wrong sentence keeps what it said before the wrong part ("Your To-do lists two
  // items, one due tonight…" → "Your To-do lists two items.") and the dates follow; later wrong ones go.
  let fixed = false
  return parts
    .map((p) => {
      if (!RELATIVE.test(p)) return p
      if (fixed) return ''
      fixed = true
      const clauses = p.split(/,\s+|;\s+|\s+and\s+|\s+—\s+/)
      const head: string[] = []
      for (const c of clauses) {
        if (RELATIVE.test(c) || /^(one|the other|another|both)\b/i.test(c)) break
        head.push(c)
      }
      const lead = head.join(', ').replace(/[.!?:]+$/, '').trim()
      return lead && lead.split(/\s+/).length >= 3 ? `${lead}. ${fix}` : fix
    })
    .filter(Boolean)
    .join(' ')
}
