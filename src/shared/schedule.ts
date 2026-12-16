// When a scheduled automation runs next. Pure, so it can be tested without Electron.
import type { AutomationRepeat } from './types'

const DAY = 86_400_000

/** The next time "HH:mm" (local) comes round after `from`, on a day the repeat allows. */
export function nextRun(time: string, repeat: AutomationRepeat, from = Date.now(), date?: string, days?: readonly number[]): number | null {
  const m = time.match(/^(\d{1,2}):(\d{2})$/)
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  if (h > 23 || min > 59) return null
  if (repeat === 'once' && date) {
    const d = date.match(/^(\d{4})-(\d{2})-(\d{2})$/)
    if (!d) return null
    const at = new Date(Number(d[1]), Number(d[2]) - 1, Number(d[3]), h, min, 0, 0).getTime()
    return at > from ? at : null
  }
  if (repeat === 'days' && !cleanDays(days).length) return null
  const start = new Date(from)
  for (let i = 0; i < 8; i++) {
    const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i, h, min, 0, 0)
    if (day.getTime() <= from) continue
    const wd = day.getDay()
    const weekend = wd === 0 || wd === 6
    if (repeat === 'weekdays' && weekend) continue
    if (repeat === 'weekends' && !weekend) continue
    if (repeat === 'days' && !days!.includes(wd)) continue
    return day.getTime()
  }
  return from + DAY // not reached
}

/** Weekday numbers, cleaned: 0–6, each once, in week order. */
export function cleanDays(days: readonly unknown[] | undefined): number[] {
  return [...new Set((days ?? []).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort((a, b) => a - b)
}

export const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const DAY_LONG = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays']

/** "Every day at 11:00 PM", "Weekdays at 7:30 AM", "Mondays at 9:00 AM", "Tue, Thu at 6:00 PM", "Fri Dec 4 at 9:00 PM". */
export function describeSchedule(_time: string, repeat: AutomationRepeat, nextAt: number, days?: readonly number[]): string {
  const at = new Date(nextAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  if (repeat === 'days') {
    const d = cleanDays(days)
    if (d.length === 7) return `Every day at ${at}`
    return `${d.length === 1 ? DAY_LONG[d[0]] : d.map((x) => DAY_SHORT[x]).join(', ')} at ${at}`
  }
  if (repeat === 'daily') return `Every day at ${at}`
  if (repeat === 'weekdays') return `Weekdays at ${at}`
  if (repeat === 'weekends') return `Weekends at ${at}`
  const d = new Date(nextAt)
  const today = new Date()
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1)
  const day =
    d.toDateString() === today.toDateString() ? 'Today' : d.toDateString() === tomorrow.toDateString() ? 'Tomorrow' : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
  return `${day} at ${at}`
}

/** A volume automation's level: "50", "50%", "volume 30" → 0–100; anything else is no level (never a quiet guess). */
export function volumeLevel(value: string | undefined): number | undefined {
  const m = /^\D*?(\d{1,3})\s*%?\s*$/.exec((value ?? '').trim())
  if (!m) return undefined
  const n = Number(m[1])
  return n >= 0 && n <= 100 ? n : undefined
}
