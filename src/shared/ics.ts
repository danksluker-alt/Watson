// A calendar feed in iCalendar format (RFC 5545): the "secret address in iCal format" Google Calendar gives for each
// calendar (Outlook and iCloud have the same kind of link). Pure: parse the text, expand repeating events into the
// range asked for, in the right time zone (daylight saving included). Enough of the format for real calendars:
// RRULE (DAILY/WEEKLY/MONTHLY/YEARLY with INTERVAL, COUNT, UNTIL, BYDAY, BYMONTHDAY), EXDATE, RECURRENCE-ID
// overrides, cancelled events, all-day dates, TZID and UTC times.

import { meetingLink } from './meeting.ts'

export type IcsEvent = { uid: string; title: string; start: number; end: number; allDay: boolean; location?: string; join?: { url: string; name: string } }

/** A time as written: its fields and what they're relative to (a TZID, UTC, or floating = the Mac's own zone). */
type Stamp = { y: number; mo: number; d: number; h: number; mi: number; s: number; tz: string | 'UTC' | null; dateOnly: boolean }

type Raw = {
  uid: string
  title: string
  location?: string
  /** A video call found in its URL, place or description (shared/meeting.ts). */
  join?: { url: string; name: string }
  /** Its URL and description, kept only until the event ends (to look for a call). */
  url?: string
  description?: string
  start: Stamp
  end?: Stamp
  durationMs?: number
  rrule?: Record<string, string>
  exdates: number[]
  recurrenceId?: number
  cancelled: boolean
}

/** Lines unfolded (a line starting with a space or tab continues the one before). */
function lines(text: string): string[] {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/\n[ \t]/g, '')
    .split('\n')
}

function unescape(v: string): string {
  return v
    .replace(/\\n/gi, '\n')
    .replace(/\\([,;\\])/g, '$1')
    .trim()
}

/** "DTSTART;TZID=America/Denver:20261202T090000" → name, params, value. */
function prop(line: string): { name: string; params: Record<string, string>; value: string } | null {
  const colon = line.search(/:(?=(?:[^"]*"[^"]*")*[^"]*$)/)
  if (colon < 0) return null
  const head = line.slice(0, colon).split(';')
  const params: Record<string, string> = {}
  for (const p of head.slice(1)) {
    const i = p.indexOf('=')
    if (i > 0) params[p.slice(0, i).toUpperCase()] = p.slice(i + 1).replace(/^"|"$/g, '')
  }
  return { name: head[0].toUpperCase(), params, value: line.slice(colon + 1) }
}

function stamp(value: string, params: Record<string, string>): Stamp | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(value.trim())
  if (!m) return null
  const dateOnly = params.VALUE === 'DATE' || !m[4]
  return { y: +m[1], mo: +m[2], d: +m[3], h: dateOnly ? 0 : +m[4], mi: dateOnly ? 0 : +m[5], s: dateOnly ? 0 : +(m[6] ?? 0), tz: m[7] ? 'UTC' : dateOnly ? null : (params.TZID ?? null), dateOnly }
}

/** Minutes a time zone is ahead of UTC at a moment (Intl), or null for a name it doesn't know. */
function offsetMin(ms: number, tz: string): number | null {
  try {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
    const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]))
    const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second)
    return Math.round((asUtc - Math.floor(ms / 1000) * 1000) / 60_000)
  } catch {
    return null
  }
}

/** A stamp as milliseconds. A zone Intl doesn't know (Outlook's "Pacific Standard Time") counts as the Mac's own. */
export function toMs(t: Stamp): number {
  if (t.tz === 'UTC') return Date.UTC(t.y, t.mo - 1, t.d, t.h, t.mi, t.s)
  if (t.tz) {
    const guess = Date.UTC(t.y, t.mo - 1, t.d, t.h, t.mi, t.s)
    const o1 = offsetMin(guess, t.tz)
    if (o1 !== null) {
      const first = guess - o1 * 60_000
      const o2 = offsetMin(first, t.tz) ?? o1
      return guess - o2 * 60_000
    }
  }
  return new Date(t.y, t.mo - 1, t.d, t.h, t.mi, t.s).getTime()
}

/** The same wall-clock time `n` days later (by the calendar, so a weekly class stays at 9:00 across daylight saving). */
function addDays(t: Stamp, n: number): Stamp {
  const d = new Date(Date.UTC(t.y, t.mo - 1, t.d + n))
  return { ...t, y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate() }
}

function addMonths(t: Stamp, n: number): Stamp | null {
  const total = t.mo - 1 + n
  const y = t.y + Math.floor(total / 12)
  const mo = (((total % 12) + 12) % 12) + 1
  const days = new Date(Date.UTC(y, mo, 0)).getUTCDate()
  // The 31st of a month without one is skipped (as calendars do).
  return t.d > days ? null : { ...t, y, mo }
}

const weekday = (t: Stamp) => new Date(Date.UTC(t.y, t.mo - 1, t.d)).getUTCDay()
const DAYS: Record<string, number> = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 }

function duration(v: string): number | undefined {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(v.trim())
  if (!m) return undefined
  const ms = ((+(m[2] ?? 0) * 7 + +(m[3] ?? 0)) * 86_400 + +(m[4] ?? 0) * 3600 + +(m[5] ?? 0) * 60 + +(m[6] ?? 0)) * 1000
  return m[1] === '-' ? -ms : ms
}

export function parseIcs(text: string): Raw[] {
  const out: Raw[] = []
  let cur: (Partial<Raw> & { exdates: number[] }) | null = null
  let depth = 0
  for (const line of lines(text)) {
    if (/^BEGIN:VEVENT$/i.test(line)) {
      cur = { exdates: [], cancelled: false }
      depth = 0
      continue
    }
    if (!cur) continue
    // Alarms and other parts inside an event aren't the event's own properties.
    if (/^BEGIN:/i.test(line)) {
      depth++
      continue
    }
    if (/^END:/i.test(line) && depth > 0) {
      depth--
      continue
    }
    if (/^END:VEVENT$/i.test(line)) {
      if (cur.start)
        out.push({
          uid: cur.uid ?? `${out.length}`,
          title: cur.title || '(No title)',
          exdates: cur.exdates,
          cancelled: Boolean(cur.cancelled),
          start: cur.start,
          ...(cur.end ? { end: cur.end } : {}),
          ...(cur.durationMs !== undefined ? { durationMs: cur.durationMs } : {}),
          ...(cur.rrule ? { rrule: cur.rrule } : {}),
          ...(cur.location ? { location: cur.location } : {}),
          ...((): { join?: { url: string; name: string } } => {
            const join = meetingLink([cur!.url, cur!.location, cur!.description])
            return join ? { join } : {}
          })(),
          ...(cur.recurrenceId !== undefined ? { recurrenceId: cur.recurrenceId } : {}),
        })
      cur = null
      continue
    }
    if (depth > 0) continue
    const p = prop(line)
    if (!p) continue
    switch (p.name) {
      case 'UID':
        cur.uid = p.value.trim()
        break
      case 'SUMMARY':
        cur.title = unescape(p.value).slice(0, 200)
        break
      case 'URL':
        cur.url = p.value.trim()
        break
      case 'DESCRIPTION':
        cur.description = unescape(p.value).slice(0, 4000)
        break
      case 'LOCATION':
        cur.location = unescape(p.value).slice(0, 200) || undefined
        break
      case 'DTSTART':
        cur.start = stamp(p.value, p.params) ?? undefined
        break
      case 'DTEND':
        cur.end = stamp(p.value, p.params) ?? undefined
        break
      case 'DURATION':
        cur.durationMs = duration(p.value)
        break
      case 'STATUS':
        cur.cancelled = /^CANCELLED$/i.test(p.value.trim())
        break
      case 'RRULE':
        cur.rrule = Object.fromEntries(
          p.value
            .split(';')
            .map((kv) => kv.split('='))
            .filter((kv) => kv.length === 2)
            .map(([k, v]) => [k.toUpperCase(), v.toUpperCase()]),
        )
        break
      case 'EXDATE':
        for (const v of p.value.split(',')) {
          const t = stamp(v, p.params)
          if (t) cur.exdates.push(toMs(t))
        }
        break
      case 'RECURRENCE-ID': {
        const t = stamp(p.value, p.params)
        if (t) cur.recurrenceId = toMs(t)
        break
      }
    }
  }
  return out
}

/** The calendar's name, when the feed carries one (Google's X-WR-CALNAME). */
export function icsName(text: string): string | null {
  const m = /^X-WR-CALNAME:(.+)$/im.exec(text.replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, ''))
  return m ? unescape(m[1]).slice(0, 60) || null : null
}

/** Start times of a repeating event from its first one, up to `to` (at most 2000 tried). */
function occurrences(r: Raw, to: number): Stamp[] {
  const rule = r.rrule!
  const freq = rule.FREQ
  const interval = Math.max(1, parseInt(rule.INTERVAL ?? '1', 10) || 1)
  const count = rule.COUNT ? parseInt(rule.COUNT, 10) : Infinity
  const untilStamp = rule.UNTIL ? stamp(rule.UNTIL, {}) : null
  const until = untilStamp ? (untilStamp.dateOnly ? toMs({ ...untilStamp, h: 23, mi: 59, s: 59, tz: r.start.tz }) : toMs(untilStamp)) : Infinity
  const byDay = (rule.BYDAY ?? '')
    .split(',')
    .map((x) => DAYS[x.replace(/^[+-]?\d+/, '')])
    .filter((x) => x !== undefined)
  const byMonthDay = (rule.BYMONTHDAY ?? '')
    .split(',')
    .map((x) => parseInt(x, 10))
    .filter((x) => x > 0)
  const out: Stamp[] = []
  const push = (t: Stamp) => {
    const ms = toMs(t)
    if (ms < toMs(r.start) || ms > until || ms > to || out.length >= count) return false
    out.push(t)
    return true
  }
  const done = (t: Stamp) => out.length >= count || toMs(t) > Math.min(until, to)
  let guard = 0
  if (freq === 'DAILY') {
    for (let t = r.start; !done(t) && guard++ < 2000; t = addDays(t, interval)) if (!byDay.length || byDay.includes(weekday(t))) push(t)
  } else if (freq === 'WEEKLY') {
    const days = byDay.length ? [...byDay].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)) : [weekday(r.start)]
    // Weeks start on Monday (WKST default).
    const monday = addDays(r.start, -((weekday(r.start) + 6) % 7))
    for (let w = monday; guard++ < 2000; w = addDays(w, 7 * interval)) {
      if (done(w) && toMs(w) > Math.min(until, to)) break
      for (const day of days) {
        const t = addDays(w, (day + 6) % 7)
        if (toMs(t) < toMs(r.start)) continue
        if (done(t)) break
        push(t)
      }
      if (out.length >= count) break
    }
  } else if (freq === 'MONTHLY') {
    for (let i = 0; guard++ < 2000; i += interval) {
      const base = addMonths({ ...r.start, d: 1 }, i)
      if (!base || toMs(base) > Math.min(until, to)) break
      const days = byMonthDay.length ? byMonthDay : [r.start.d]
      for (const d of days) {
        const t = addMonths({ ...r.start, d }, i)
        if (t && !done(t)) push(t)
      }
      if (out.length >= count) break
    }
  } else if (freq === 'YEARLY') {
    for (let i = 0; guard++ < 200; i += interval) {
      const t = addMonths(r.start, i * 12)
      if (t && done(t)) break
      if (t) push(t)
    }
  } else push(r.start)
  return out
}

/** Every event (and occurrence of a repeating one) that overlaps [from, to), soonest first. */
export function eventsBetween(text: string, from: number, to: number): IcsEvent[] {
  const raws = parseIcs(text)
  const overrides = new Map<string, Raw>()
  for (const r of raws) if (r.recurrenceId !== undefined) overrides.set(`${r.uid}|${r.recurrenceId}`, r)
  const out: IcsEvent[] = []
  const add = (r: Raw, start: Stamp) => {
    const s = toMs(start)
    const len = r.end ? toMs(r.end) - toMs(r.start) : (r.durationMs ?? (r.start.dateOnly ? 86_400_000 : 0))
    // An all-day event ends at midnight of its last day, by the calendar (not 24 h, across daylight saving).
    const e = r.start.dateOnly && r.end ? toMs(addDays(start, Math.max(1, Math.round(len / 86_400_000)))) : s + Math.max(0, len)
    if (r.cancelled || e <= from || s >= to) return
    out.push({ uid: r.uid, title: r.title, start: s, end: Math.max(e, s), allDay: r.start.dateOnly, ...(r.location ? { location: r.location } : {}), ...(r.join ? { join: r.join } : {}) })
  }
  for (const r of raws) {
    if (r.recurrenceId !== undefined) {
      add(r, r.start)
      continue
    }
    if (!r.rrule) {
      add(r, r.start)
      continue
    }
    for (const t of occurrences(r, to)) {
      const ms = toMs(t)
      if (r.exdates.includes(ms) || overrides.has(`${r.uid}|${ms}`)) continue
      add(r, t)
    }
  }
  return out.sort((a, b) => a.start - b.start)
}

/** A feed address people can paste: https (or webcal, which is https), never a file or a local address. */
export function feedUrl(input: string): string | null {
  const t = input.trim().replace(/^webcals?:\/\//i, 'https://')
  try {
    const u = new URL(t)
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && /^(127\.0\.0\.1|localhost)$/.test(u.hostname) && /^\d+$/.test(u.port))) return null
    return u.toString()
  } catch {
    return null
  }
}

/** Where a feed comes from, by its address (for its icon and name). */
export function feedSource(url: string): 'google' | 'outlook' | 'icloud' | 'other' {
  if (/calendar\.google\.com/i.test(url)) return 'google'
  if (/outlook\.(live|office|office365)\.com/i.test(url)) return 'outlook'
  if (/icloud\.com/i.test(url)) return 'icloud'
  return 'other'
}
