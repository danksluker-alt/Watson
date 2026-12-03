// Editing one calendar event on Today (pure, unit-tested): the form's fields from an event, and back to only what changed.
import type { CalEvent, EventChange } from './types'

export type EventDraft = { title: string; date: string; start: string; end: string; endDate: string; allDay: boolean; location: string; calendar: string }

const pad = (n: number) => String(n).padStart(2, '0')
export const dateInput = (ms: number) => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
export const timeInput = (ms: number) => {
  const d = new Date(ms)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** "2026-12-04" + "14:30" → local ms (NaN when either can't be read). */
export function fromInputs(date: string, time = '00:00'): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim())
  const t = /^(\d{1,2}):(\d{2})$/.exec(time.trim())
  if (!m || !t) return NaN
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(t[1]), Number(t[2])).getTime()
}

export function draftOf(e: CalEvent): EventDraft {
  // An all-day event's end is the next midnight: the form shows the last day it covers.
  const lastDay = e.allDay ? e.end - 1 : e.end
  return { title: e.title, date: dateInput(e.start), start: timeInput(e.start), end: timeInput(e.end), endDate: dateInput(lastDay), allDay: e.allDay, location: e.location ?? '', calendar: e.calendar }
}

/** Whole local days since the epoch (a calendar day, whatever the time or a daylight-saving change). */
const dayIndex = (ms: number) => {
  const d = new Date(ms)
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000)
}

/** Only what changed, or why it can't be saved. Nothing changed = an empty change. */
export function changeOf(e: CalEvent, d: EventDraft): { change: EventChange; error?: string } {
  const change: EventChange = {}
  const title = d.title.trim()
  if (!title) return { change, error: 'Give it a title.' }
  if (title !== e.title) change.title = title
  let start: number
  let end: number
  if (d.allDay) {
    start = fromInputs(d.date)
    const last = fromInputs(d.endDate || d.date)
    end = Number.isNaN(last) ? NaN : new Date(new Date(last).getFullYear(), new Date(last).getMonth(), new Date(last).getDate() + 1).getTime()
  } else {
    start = fromInputs(d.date, d.start)
    end = fromInputs(d.date, d.end)
    // A timed event over several days (a conference Mon 9:00 – Wed 17:00) keeps its days: the form has one date, so
    // the end stays as many days after the start as it was.
    const days = e.allDay ? 0 : dayIndex(e.end) - dayIndex(e.start)
    if (!Number.isNaN(end) && days > 0) {
      const x = new Date(end)
      x.setDate(x.getDate() + days)
      end = x.getTime()
    }
    // 11 PM to 1 AM: it ends the next day.
    if (!Number.isNaN(end) && end <= start && d.end < d.start) end = new Date(new Date(end).setDate(new Date(end).getDate() + 1)).getTime()
  }
  if (Number.isNaN(start) || Number.isNaN(end)) return { change, error: 'That date or time can’t be read.' }
  if (end <= start) return { change, error: 'It ends before it starts.' }
  if (d.allDay !== e.allDay) change.allDay = d.allDay
  if (start !== e.start) change.start = start
  if (end !== e.end) change.end = end
  if (d.location.trim() !== (e.location ?? '')) change.location = d.location.trim()
  if (d.calendar && d.calendar !== e.calendar) change.calendar = d.calendar
  return { change }
}

export const changed = (c: EventChange) => Object.keys(c).some((k) => k !== 'span')

/** How an event reads in a row: "9:30 – 10:00 AM", "All day". */
export function timeRange(e: Pick<CalEvent, 'start' | 'end' | 'allDay'>): string {
  if (e.allDay) return 'All day'
  const a = new Date(e.start)
  const b = new Date(e.end)
  const ap = (d: Date) => (d.getHours() < 12 ? 'AM' : 'PM')
  const t = (d: Date) => `${d.getHours() % 12 || 12}${d.getMinutes() ? `:${pad(d.getMinutes())}` : ''}`
  return ap(a) === ap(b) && a.toDateString() === b.toDateString() ? `${t(a)} – ${t(b)} ${ap(b)}` : `${t(a)} ${ap(a)} – ${t(b)} ${ap(b)}`
}

/** "now", "in 20 min", "in 2 h", or nothing (past, or later than 6 h). */
export function whenLabel(e: Pick<CalEvent, 'start' | 'end'>, now: number): string {
  if (e.start <= now && e.end > now) return 'now'
  const mins = Math.round((e.start - now) / 60_000)
  if (mins <= 0) return ''
  if (mins < 60) return `in ${mins} min`
  if (mins < 360) return `in ${Math.round(mins / 60)} h`
  return ''
}

/**
 * Side-by-side columns for overlapping events (like Calendar's day view): events that overlap share a group and each
 * takes a column; `cols` is how many columns its group needs.
 */
export function dayColumns<T extends { start: number; end: number }>(events: T[]): { e: T; col: number; cols: number }[] {
  const sorted = [...events].sort((a, b) => a.start - b.start || b.end - a.end)
  const out: { e: T; col: number; cols: number }[] = []
  let group: { e: T; col: number; cols: number }[] = []
  let groupEnd = -Infinity
  let colEnds: number[] = []
  const close = () => {
    const n = Math.max(1, colEnds.length)
    for (const g of group) g.cols = n
    out.push(...group)
    group = []
    colEnds = []
  }
  for (const e of sorted) {
    if (e.start >= groupEnd && group.length) close()
    let col = colEnds.findIndex((end) => end <= e.start)
    if (col < 0) col = colEnds.length
    colEnds[col] = e.end
    group.push({ e, col, cols: 1 })
    groupEnd = group.length === 1 ? e.end : Math.max(groupEnd, e.end)
  }
  if (group.length) close()
  return out
}

/** A drag on the day grid: minutes moved, snapped to 15. */
export const snapMinutes = (dyPx: number, hourPx: number, step = 15) => Math.round((dyPx / hourPx) * 60 / step) * step
