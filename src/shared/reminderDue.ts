// When a reminder is due, from what was typed or said ("Call mom tomorrow at 5pm" → "Call mom", tomorrow 17:00), the
// quick picks of Today's date picker, and short labels. Pure, unit-tested (tests/reminderDue.test.ts). Local time.

/** A due date, with a time or without (a date-only reminder is set for 9:00 by `dueTime`). */
export type Due = { date: string; time?: string }

const pad = (n: number) => String(n).padStart(2, '0')
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const hm = (h: number, m: number) => `${pad(h)}:${pad(m)}`
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)

/** The form the reminder tools take: YYYY-MM-DD or YYYY-MM-DDTHH:mm. */
export const dueString = (d: Due) => (d.time ? `${d.date}T${d.time}` : d.date)

/** Back from that form (or from milliseconds, as Today's list gives). */
export function dueOf(v: string | number | undefined | null): Due | null {
  if (v == null || v === '') return null
  if (typeof v === 'number') {
    const d = new Date(v)
    return { date: ymd(d), time: hm(d.getHours(), d.getMinutes()) }
  }
  const m = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?/.exec(v)
  return m ? { date: m[1], ...(m[2] ? { time: m[2] } : {}) } : null
}

const at = (date: string, time?: string) => new Date(`${date}T${time ?? '09:00'}`)

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const DAY_RE = '(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:day|nesday|sday|urday|rsday)?'

/** The next day with that weekday after today (on a Friday, "friday" and "next friday" are a week out). */
function nextWeekday(now: Date, name: string): Date {
  const want = DAYS.findIndex((d) => d.startsWith(name.slice(0, 3)))
  let n = (want - now.getDay() + 7) % 7
  if (n === 0) n = 7
  return addDays(now, n)
}

/**
 * The words that say when, taken out of the title. Nothing found = the title as typed and no due. A title is never
 * left empty ("tomorrow" alone stays the title).
 */
export function parseDueText(text: string, now = new Date()): { title: string; due: Due | null } {
  let s = ` ${text.trim()} `
  let date: Date | null = null
  let time: { h: number; m: number } | null = null
  // The part of the day named ("tonight", "in the morning"), and whether the clock time had no am/pm: "tonight at 9"
  // is 9 PM, "tomorrow morning at 6" is 6 AM.
  let part: 'morning' | 'later' | null = null
  let bare = false
  const take = (re: RegExp, f: (m: RegExpExecArray) => boolean | void) => {
    const m = re.exec(s)
    if (!m) return
    if (f(m) === false) return
    s = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length)
  }
  // In N minutes / hours / days / weeks: both the day and the time.
  // "in 1 hour and 30 minutes" / "in an hour and a half" count both parts.
  take(/\s(?:in|within)\s+(an?|\d{1,3})\s+(minute|min|hour|hr|day|week)s?(?:\s+and\s+(?:(a\s+half)|(\d{1,3})\s+(?:minute|min)s?))?\b/i, (m) => {
    const n = /^an?$/i.test(m[1]) ? 1 : Number(m[1])
    const unit = m[2].toLowerCase()
    if (unit.startsWith('min') || unit.startsWith('h')) {
      const extra = unit.startsWith('h') ? (m[3] ? 30 : Number(m[4] ?? 0)) : m[3] ? 0.5 : 0
      const d = new Date(now.getTime() + n * (unit.startsWith('min') ? 60_000 : 3_600_000) + extra * 60_000)
      date = d
      time = { h: d.getHours(), m: d.getMinutes() }
    } else date = addDays(now, n * (unit === 'week' ? 7 : 1))
  })
  // A clock time: "at 5", "5pm", "5:30 p.m.", "17:00", noon, midnight.
  take(/\s(?:at|by|@)?\s*(noon|midday|midnight)\b/i, (m) => {
    time = /midnight/i.test(m[1]) ? { h: 23, m: 59 } : { h: 12, m: 0 }
  })
  if (!time)
    take(/\s(?:at|by|@)?\s*(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)(?=\s|[,.!?]|$)/i, (m) => {
      let h = Number(m[1]) % 12
      if (/p/i.test(m[3])) h += 12
      const min = Number(m[2] ?? 0)
      if (Number(m[1]) > 12 || min > 59) return false
      time = { h, m: min }
    })
  if (!time)
    take(/\s(?:at|by|@)\s*(\d{1,2})(?::(\d{2}))?(?=\s|[,.!?]|$)/i, (m) => {
      let h = Number(m[1])
      const min = Number(m[2] ?? 0)
      if (h > 23 || min > 59) return false
      if (h >= 1 && h <= 7) h += 12 // "at 5" is five in the afternoon
      bare = Number(m[1]) <= 12
      time = { h, m: min }
    })
  // Parts of the day.
  take(/\s(?:this\s+|in\s+the\s+)?(morning|afternoon|evening)\b/i, (m) => {
    const p = m[1].toLowerCase()
    part = p === 'morning' ? 'morning' : 'later'
    if (time) return
    time = { h: p === 'morning' ? 9 : p === 'afternoon' ? 15 : 18, m: 0 }
  })
  let tonight = false
  take(/\s(tonight|tonite)\b/i, () => {
    date = date ?? now
    part = 'later'
    tonight = true
    if (!time) time = { h: 20, m: 0 }
  })
  // A bare hour takes its half of the day from the words around it.
  const clock = time as { h: number; m: number } | null
  // "tonight at 12" is midnight, never the noon already past.
  if (clock && bare && tonight && clock.h === 12) time = { h: 23, m: 59 }
  else if (clock && bare && part === 'later' && clock.h < 12) time = { h: clock.h + 12, m: clock.m }
  if (clock && bare && part === 'morning' && clock.h >= 12) time = { h: clock.h === 12 ? 0 : clock.h - 12, m: clock.m }
  // The day.
  take(/\s(?:the\s+)?day\s+after\s+tomorrow\b/i, () => {
    date = addDays(now, 2)
  })
  if (!date) take(/\s(?:by\s+|on\s+)?(today)\b/i, () => void (date = now))
  if (!date) take(/\s(?:by\s+|on\s+)?(tomorrow|tmrw|tmr)\b/i, () => void (date = addDays(now, 1)))
  if (!date)
    take(/\s(?:by\s+|on\s+)?(?:this\s+)?weekend\b/i, () => {
      const sat = (6 - now.getDay() + 7) % 7
      date = addDays(now, sat === 0 && now.getDay() === 6 ? 0 : sat)
    })
  if (!date)
    take(/\s(?:by\s+|on\s+)?next\s+week\b/i, () => {
      date = addDays(now, ((1 - now.getDay() + 7) % 7) || 7)
    })
  if (!date)
    // A full weekday anywhere; a short one ("sat", "sun", "wed") only after on/by/this/next or with a dot, so "book the
    // SAT" and "clean the sun room" stay words.
    take(new RegExp(`\\s(?:(?:by|on|this|next|coming)\\s+(?:this\\s+|next\\s+|coming\\s+)?${DAY_RE}\\.?|(sunday|monday|tuesday|wednesday|thursday|friday|saturday|(?:sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)\\.))(?=\\s|[,!?]|$)`, 'i'), (m) => {
      date = nextWeekday(now, (m[1] ?? m[2]).toLowerCase())
    })
  if (!date)
    take(/\s(?:by\s+|on\s+)?(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/i, (m) => {
      const mo = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase())
      const day = Number(m[2])
      if (day < 1 || day > 31) return false
      let d = new Date(now.getFullYear(), mo, day)
      if (d < addDays(now, 0)) d = new Date(now.getFullYear() + 1, mo, day)
      // "Feb 30" is no date (it would roll over into March).
      if (d.getMonth() !== mo) return false
      date = d
    })
  if (!date)
    take(/\s(?:by\s+|on\s+)?(\d{1,2})\/(\d{1,2})\b/, (m) => {
      const mo = Number(m[1]) - 1
      const day = Number(m[2])
      if (mo < 0 || mo > 11 || day < 1 || day > 31) return false
      let d = new Date(now.getFullYear(), mo, day)
      if (d < addDays(now, 0)) d = new Date(now.getFullYear() + 1, mo, day)
      // "Feb 30" is no date (it would roll over into March).
      if (d.getMonth() !== mo) return false
      date = d
    })
  if (!date && !time) return { title: text.trim(), due: null }
  // A time with no day: today, or tomorrow when that time has passed.
  let d: Date = date ?? now
  const t = time as { h: number; m: number } | null
  if (!date && t && (t.h < now.getHours() || (t.h === now.getHours() && t.m <= now.getMinutes()))) d = addDays(now, 1)
  const title = s
    .replace(/\s+(?:at|on|by|in|for|this|next)\s*$/i, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([,.!?])/g, '$1')
    .replace(/^[\s,]+|[\s,]+$/g, '')
  if (!title) return { title: text.trim(), due: null }
  return { title: title.charAt(0).toUpperCase() + title.slice(1), due: { date: ymd(d), ...(t ? { time: hm(t.h, t.m) } : {}) } }
}

/** The picker's quick choices for this moment (only those still ahead). */
export function quickDues(now = new Date()): { id: string; label: string; due: Due }[] {
  const out: { id: string; label: string; due: Due }[] = []
  const later = new Date(now.getTime() + 3 * 3_600_000)
  later.setMinutes(0, 0, 0)
  if (ymd(later) === ymd(now) && later.getHours() <= 21) out.push({ id: 'later', label: 'Later today', due: { date: ymd(now), time: hm(later.getHours(), 0) } })
  if (now.getHours() < 19) out.push({ id: 'tonight', label: 'Tonight', due: { date: ymd(now), time: '20:00' } })
  out.push({ id: 'tomorrow', label: 'Tomorrow', due: { date: ymd(addDays(now, 1)), time: '09:00' } })
  const dow = now.getDay()
  if (dow >= 1 && dow <= 4) out.push({ id: 'weekend', label: 'This weekend', due: { date: ymd(addDays(now, 6 - dow)), time: '09:00' } })
  out.push({ id: 'nextweek', label: 'Next week', due: { date: ymd(addDays(now, ((1 - dow + 7) % 7) || 7)), time: '09:00' } })
  return out
}

/** "5 PM", "5:30 PM". */
export function clockLabel(time: string): string {
  const [h, m] = time.split(':').map(Number)
  const ap = h >= 12 ? 'PM' : 'AM'
  const h12 = h % 12 || 12
  return m ? `${h12}:${pad(m)} ${ap}` : `${h12} ${ap}`
}

/** "Today 5 PM", "Tomorrow", "Fri 9 AM", "Dec 12". */
export function dueLabel(d: Due, now = new Date()): string {
  const day = at(d.date)
  const diff = Math.round((new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000)
  const name =
    diff === 0
      ? 'Today'
      : diff === 1
        ? 'Tomorrow'
        : diff === -1
          ? 'Yesterday'
          : diff > 1 && diff < 7
            ? day.toLocaleDateString('en-US', { weekday: 'short' })
            : day.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(day.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) })
  return d.time ? `${name} ${clockLabel(d.time)}` : name
}

/**
 * "Remind me to call mom tomorrow at 5" → a reminder with no model call. Only a plain one with a day or time Watson
 * understood: a list, a place ("when I get home"), a repeat ("every Monday") or no date at all goes to the model.
 */
export function matchRemind(text: string, now = new Date()): { title: string; due: Due } | null {
  const m = /^\s*(?:(?:hey|ok|okay)[ ,]+watson[ ,]+)?(?:please\s+|can you\s+|could you\s+)?(?:remind me|set (?:a|me a) reminder|add a reminder|make a reminder)\s+(?:to\s+|that\s+|about\s+|for\s+)?(.+?)[.!?]*\s*$/i.exec(text)
  if (!m) return null
  const rest = m[1]
  if (/\b(list|on my|in my|to my|when i|when we|where|once i|after i|every|each|daily|weekly|monthly|weekdays|weekends)\b/i.test(rest)) return null
  const p = parseDueText(rest, now)
  if (!p.due || p.title.length < 2) return null
  // "Remind me in 10 minutes to stretch": the words were "to stretch" once the time came out.
  const title = p.title.replace(/^(?:to|that|about)\s+/i, '')
  return { title: title.charAt(0).toUpperCase() + title.slice(1), due: p.due }
}

/** Said aloud: "tomorrow at 5 PM", "on Saturday", "today at 8 PM", "on December 20". */
export function spokenWhen(d: Due, now = new Date()): string {
  const day = new Date(`${d.date}T00:00`)
  const diff = Math.round((day.getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000)
  const name = diff === 0 ? 'today' : diff === 1 ? 'tomorrow' : diff > 1 && diff < 7 ? `on ${day.toLocaleDateString('en-US', { weekday: 'long' })}` : `on ${day.toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}`
  return d.time ? `${name} at ${clockLabel(d.time)}` : name
}
