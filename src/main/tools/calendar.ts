// Calendar and Reminders through EventKit in the native helper.
import type { CalEvent, CalendarData, RemindersData } from '@shared/types'
import type { Helper } from '../helper'
import { calendarRange, dayTitle, eventMatches } from '@shared/calendarRange'
import { dueTime, existingList } from '@shared/reminderList'

const DAY = 86_400_000


/** "2026-11-28T15:00" → local Date. A bare "2026-11-28" means local midnight, not UTC. */
export function parseLocal(s: string): Date {
  const v = /^\d{4}-\d{2}-\d{2}$/.test(s.trim()) ? `${s.trim()}T00:00` : s.trim()
  const d = new Date(v)
  if (Number.isNaN(d.getTime())) throw new Error(`I couldn't understand the time "${s}".`)
  return d
}

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

type RawEvent = { title: string; start: number; end: number; allDay: boolean; calendar: string; color: string; location?: string }

/**
 * The events of the days asked for ("today", "friday", "next week", a date or a span; see calendarRange).
 * `query`: only events whose title or place has those words ("dentist"), over the next 60 days by default.
 */
export async function getCalendar(helper: Helper, range: string, highlight?: string, query?: string): Promise<CalendarData> {
  const now = new Date()
  const q = query?.trim() || undefined
  const span = calendarRange(range, now, { search: Boolean(q) })
  const day = (i: number) => new Date(span.from.getFullYear(), span.from.getMonth(), span.from.getDate() + i)
  const to = day(span.days)
  const raw = await helper.request<RawEvent[]>('calendar.events', { from: span.from.getTime() / 1000, to: to.getTime() / 1000 }, 60_000)
  const events: CalEvent[] = raw.map((e) => ({ ...e, start: e.start * 1000, end: e.end * 1000 })).filter((e) => !q || eventMatches(q, e))
  const out: CalendarData['days'] = []
  for (let i = 0; i < span.days; i++) {
    const d = day(i)
    const next = day(i + 1).getTime()
    const list = events.filter((e) => e.start < next && e.end > d.getTime())
    // A week shows its first day even when empty; longer spans and searches only the days with events.
    if (list.length || (!q && (span.days === 1 || (i === 0 && span.days <= 7)))) out.push({ label: dayTitle(d, now), date: ymd(d), events: list })
  }
  const title = q ? `“${q}” · ${span.title}` : span.title
  return { range: range || 'today', title, days: out, highlight: highlight ?? q }
}

export async function addEvent(
  helper: Helper,
  e: { title: string; start: string; end?: string; allDay?: boolean; location?: string },
): Promise<{ date: string; summary: string; id: string; title: string; start: number }> {
  const start = parseLocal(e.start)
  let end = e.end ? parseLocal(e.end) : new Date(start.getTime() + (e.allDay ? DAY : 3_600_000))
  // All-day: "Dec 4 to Dec 4" is that whole day, "Dec 4 to Dec 6" three days (the end date counts).
  if (e.allDay && e.end) {
    const last = parseLocal(e.end.slice(0, 10))
    end = new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1)
  }
  if (end <= start) throw new Error('The event ends before it starts.')
  const saved = await helper.request<{ id?: string }>('calendar.add', {
    title: e.title,
    start: start.getTime() / 1000,
    end: end.getTime() / 1000,
    allDay: Boolean(e.allDay),
    location: e.location,
  }, 60_000)
  const when = e.allDay
    ? start.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })
    : `${start.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })} at ${start.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`
  return { date: ymd(start), summary: `Added "${e.title}" on ${when}.`, id: saved?.id ?? '', title: e.title, start: start.getTime() }
}

/**
 * Was the event really saved? Read back by its id (calendar.get), else looked for in the calendar
 * read for the widget (same title, same start). False when neither finds it.
 */
export async function eventSaved(helper: Helper, added: { id: string; title: string; start: number }, shown?: CalendarData): Promise<boolean> {
  if (added.id) {
    const got = await helper.request<{ id?: string; title?: string } | null>('calendar.get', { eventId: added.id }, 15_000).catch(() => undefined)
    if (got !== undefined) return Boolean(got?.id)
  }
  const near = (e: CalEvent) => e.title === added.title && Math.abs(e.start - added.start) < 60_000
  return Boolean(shown?.days.some((d) => d.events.some(near)))
}

export function calendarForModel(c: CalendarData) {
  const time = (ms: number) => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  const found = c.days.reduce((n, d) => n + d.events.length, 0)
  return {
    title: c.title,
    ...(c.days.length === 0 ? { found: 0, note: 'no matching events in this range' } : { found }),
    days: c.days.map((d) => ({
      day: d.label,
      events: d.events.length ? d.events.map((e) => `${e.allDay ? 'all day' : `${time(e.start)}–${time(e.end)}`} ${e.title}${e.location ? ` @ ${e.location}` : ''}`) : ['nothing scheduled'],
    })),
    widget: 'shown to the user already',
  }
}

type RawReminder = { id: string; title: string; due?: number; list: string; color: string; priority: number }

export async function getReminders(helper: Helper, list?: string, highlight?: string): Promise<RemindersData> {
  const raw = await helper.request<RawReminder[]>('reminders.list', { list }, 60_000)
  return {
    list,
    title: list ? list : 'Reminders',
    items: raw.map((r) => ({ ...r, due: r.due ? r.due * 1000 : undefined })),
    highlight,
  }
}

/** Adds each title to one list (the named one, made if missing, else the default). */
/** Adds each title; later items go to the exact list the first one landed in. One that fails doesn't
 *  stop the rest, and the result says which went in, so a retry never duplicates the ones that did. */
export async function addReminders(helper: Helper, r: { titles: string[]; due?: string; list?: string }): Promise<{ text: string; list: string; added: string[]; failed: string[] }> {
  const due = r.due ? parseLocal(dueTime(r.due)) : undefined
  let list = r.list
  // "grocery" goes to the user's "Groceries" (lists that have open reminders), not into a new list beside it.
  if (list) {
    const open = await helper.request<RawReminder[]>('reminders.list', {}, 30_000).catch(() => [] as RawReminder[])
    list = existingList(list, open.map((x) => x.list)) ?? list
  }
  let listId: string | undefined
  let made = false
  const added: string[] = []
  const failed: string[] = []
  let why = ''
  for (const title of r.titles) {
    try {
      const res = await helper.request<{ title: string; list: string; listId?: string; created?: boolean }>('reminders.add', { title, due: due ? due.getTime() / 1000 : undefined, list, listId }, 60_000)
      list = res.list
      listId = res.listId ?? listId
      made ||= Boolean(res.created)
      added.push(title)
    } catch (e) {
      failed.push(title)
      why ||= e instanceof Error ? e.message : String(e)
    }
  }
  if (!added.length) throw new Error(why || 'Reminders didn’t take them.')
  const when = due ? ` for ${due.toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' })}` : ''
  const what = added.length === 1 ? `"${added[0]}"` : `${added.length} reminders (${added.join(', ')})`
  const missed = failed.length ? ` Couldn't add ${failed.join(', ')}: ${why.replace(/[.\s]+$/, '')}. Say which didn't go in; never add the others again.` : ''
  return { list: list ?? 'Reminders', added, failed, text: `Added ${what} to ${made ? 'a new list called ' : ''}${list}${when}.${missed}` }
}

export async function completeReminder(helper: Helper, title: string): Promise<string> {
  const res = await helper.request<{ title: string; list: string }>('reminders.complete', { title }, 60_000)
  return `Checked off "${res.title}" in ${res.list}.`
}

export function remindersForModel(r: RemindersData) {
  return {
    count: r.items.length,
    items: r.items.slice(0, 12).map((i) => `${i.title}${i.due ? ` (due ${new Date(i.due).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' })})` : ''}`),
    widget: 'shown to the user already',
  }
}
