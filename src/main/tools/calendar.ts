// Calendar and Reminders through EventKit in the native helper.
import type { CalEvent, CalendarData, EventChange, RemindersData } from '@shared/types'
import type { Helper } from '../helper'
import { calendarRange, dayTitle, eventMatches } from '@shared/calendarRange'
import { meetingLink } from '@shared/meeting'
import { batchLabel, dueTime, existingList, planReminders, type ReminderItem } from '@shared/reminderList'



/** "2026-11-28T15:00" → local Date. A bare "2026-11-28" means local midnight, not UTC. */
export function parseLocal(s: string): Date {
  const t = s.trim()
  // Only ISO dates: `new Date("Dec 12")` quietly gives December 12, 2001.
  if (!/^\d{4}-\d{2}-\d{2}(?:[T ]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/i.test(t)) throw new Error(`I couldn't understand the time "${s}".`)
  const v = t.length === 10 ? `${t}T00:00` : t.replace(' ', 'T')
  const d = new Date(v)
  if (Number.isNaN(d.getTime())) throw new Error(`I couldn't understand the time "${s}".`)
  return d
}

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** Linked calendars (Google and other iCal feeds, main/calendarFeeds.ts) join every calendar read. */
let linked: ((from: number, to: number) => Promise<CalEvent[]>) | null = null
export function setLinkedCalendars(fn: typeof linked): void {
  linked = fn
}

type RawEvent = { title: string; start: number; end: number; allDay: boolean; calendar: string; color: string; location?: string; id?: string; occ?: number; editable?: boolean; recurring?: boolean; url?: string; links?: string[]; people?: string[] }

/** The helper's event (seconds) as the app keeps it (ms); its URL and note links only become a video call's `join`. */
const fromRaw = ({ url, links, ...e }: RawEvent): CalEvent => {
  const join = meetingLink([url, e.location, ...(Array.isArray(links) ? links : [])])
  return { ...e, start: e.start * 1000, end: e.end * 1000, ...(e.occ ? { occ: e.occ * 1000 } : {}), ...(join ? { join } : {}) }
}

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
  const more = linked ? await linked(span.from.getTime(), to.getTime()).catch(() => []) : []
  const events: CalEvent[] = [...raw.map(fromRaw), ...more.map((e) => ({ ...e, editable: false }))].sort((a, b) => a.start - b.start).filter((e) => !q || eventMatches(q, e))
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

/**
 * The calendar the user named ("my Work calendar"), matched loosely among the ones that can be written to. A name
 * that matches none is an error listing them (a misheard name never becomes a new calendar).
 */
export async function namedCalendar(helper: Helper, name: string): Promise<string> {
  const all = (await calendarList(helper).catch(() => [])).filter((c) => c.editable)
  const key = (s: string) => s.toLowerCase().replace(/\bcalendar\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
  const want = key(name)
  const hit = all.find((c) => key(c.name) === want) ?? all.find((c) => key(c.name).includes(want) || (want && want.includes(key(c.name)) && key(c.name).length > 2))
  if (hit) return hit.name
  throw new Error(`There's no calendar called "${name}". The ones Watson can add to: ${[...new Set(all.map((c) => c.name))].join(', ') || 'none'}. Ask which one.`)
}

export async function addEvent(
  helper: Helper,
  e: { title: string; start: string; end?: string; allDay?: boolean; location?: string; calendar?: string },
): Promise<{ date: string; summary: string; id: string; title: string; start: number; already?: boolean }> {
  const start = parseLocal(e.start)
  // An all-day event with no end is that one calendar day (the next midnight, not 24 h later: a DST day is 23 or 25 h).
  let end = e.end ? parseLocal(e.end) : e.allDay ? new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1) : new Date(start.getTime() + 3_600_000)
  // All-day: "Dec 4 to Dec 4" is that whole day, "Dec 4 to Dec 6" three days (the end date counts).
  if (e.allDay && e.end) {
    const last = parseLocal(e.end.slice(0, 10))
    end = new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1)
  }
  if (end <= start) throw new Error('The event ends before it starts.')
  const calendar = e.calendar?.trim() ? await namedCalendar(helper, e.calendar) : undefined
  const when = e.allDay
    ? start.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })
    : `${start.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })} at ${start.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`
  // Already there (a retry after a slow save, or said twice): never a second copy.
  const day0 = new Date(start.getFullYear(), start.getMonth(), start.getDate())
  const same = await helper
    .request<RawEvent[]>('calendar.events', { from: day0.getTime() / 1000, to: day0.getTime() / 1000 + 86_400 }, 30_000)
    .then((xs) => xs.find((x) => x.title.trim().toLowerCase() === e.title.trim().toLowerCase() && Math.abs(x.start * 1000 - start.getTime()) < 60_000))
    .catch(() => undefined)
  if (same) return { date: ymd(start), summary: `"${e.title}" was already on ${when}.`, id: same.id ?? '', title: e.title, start: start.getTime(), already: true }
  const saved = await helper.request<{ id?: string; calendar?: string }>('calendar.add', {
    title: e.title,
    start: start.getTime() / 1000,
    end: end.getTime() / 1000,
    allDay: Boolean(e.allDay),
    location: e.location,
    ...(calendar ? { calendar } : {}),
  }, 60_000)
  return { date: ymd(start), summary: `Added "${e.title}" on ${when}${calendar ? ` to ${calendar}` : ''}.`, id: saved?.id ?? '', title: e.title, start: start.getTime() }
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
    // Soonest first (overdue at the top), then the ones without a date in the order Reminders gives.
    items: raw
      .map((r, i) => ({ r: { ...r, due: r.due ? r.due * 1000 : undefined }, i }))
      .sort((a, b) => (a.r.due ?? Infinity) - (b.r.due ?? Infinity) || a.i - b.i)
      .map((x) => x.r),
    highlight,
  }
}

/**
 * Adds a batch in one go: each item with its own due date (homework from a class page), repeats dropped and
 * anything already open in that list skipped (`planReminders`). One short line back, never every title.
 */
export async function addReminders(helper: Helper, r: { items: ReminderItem[]; list?: string }): Promise<{ text: string; list: string; added: string[]; failed: string[]; skipped: string[]; label: string }> {
  let list = r.list
  // Every open reminder (not the 40 soonest): the list's real name and what's already there must both be seen.
  const open = await helper.request<RawReminder[]>('reminders.list', { limit: 0 }, 30_000).catch(() => [] as RawReminder[])
  // "grocery" goes to the user's "Groceries" (lists that have open reminders), not into a new list beside it.
  if (list) list = existingList(list, open.map((x) => x.list)) ?? list
  const { add, skipped } = planReminders(r.items, open, list)
  if (!add.length) {
    const where = list ?? 'Reminders'
    return { list: where, added: [], failed: [], skipped, label: 'nothing new', text: skipped.length ? `All ${skipped.length === 1 ? 'of it was' : `${skipped.length} were`} already in ${where}: nothing added. Say so in one short line.` : 'Nothing to add.' }
  }
  let listId: string | undefined
  let made = false
  const added: ReminderItem[] = []
  const failed: string[] = []
  let why = ''
  for (const item of add) {
    try {
      // One item's bad date fails that item only (the ones before it are already saved).
      const due = item.due ? parseLocal(dueTime(item.due)) : undefined
      const res = await helper.request<{ title: string; list: string; listId?: string; created?: boolean }>('reminders.add', { title: item.title, due: due ? due.getTime() / 1000 : undefined, list, listId, ...(item.notes ? { notes: item.notes } : {}) }, 60_000)
      list = res.list
      listId = res.listId ?? listId
      made ||= Boolean(res.created)
      added.push(item)
    } catch (e) {
      failed.push(item.title)
      why ||= e instanceof Error ? e.message : String(e)
    }
  }
  if (!added.length) throw new Error(why || 'Reminders didn’t take them.')
  const label = batchLabel(added)
  const already = skipped.length ? ` ${skipped.length} ${skipped.length === 1 ? 'was' : 'were'} already there and skipped.` : ''
  const missed = failed.length ? ` Couldn't add ${failed.slice(0, 5).join(', ')}${failed.length > 5 ? ` and ${failed.length - 5} more` : ''}: ${why.replace(/[.\s]+$/, '')}. Say which didn't go in; never add the others again.` : ''
  const one = added.length === 1 && added[0].due ? ` for ${parseLocal(dueTime(added[0].due)).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' })}` : ''
  return {
    list: list ?? 'Reminders',
    added: added.map((i) => i.title),
    failed,
    skipped,
    label,
    text: `Added ${label}${one} to ${made ? 'a new list called ' : ''}${list ?? 'Reminders'}.${already}${missed} ${added.length > 5 ? ' The list is on screen: confirm in one short sentence (how many, which list), never read the titles out.' : ''}`,
  }
}

/** `id`: the exact reminder (from a list Watson showed), so two with the same title in different lists aren't a puzzle. */
export async function completeReminder(helper: Helper, title: string, id?: string): Promise<string> {
  const res = await helper.request<{ title: string; list: string }>('reminders.complete', { title, ...(id ? { reminderId: id } : {}) }, 60_000)
  return `Checked off "${res.title}" in ${res.list}.`
}

export function remindersForModel(r: RemindersData) {
  return {
    count: r.items.length,
    // A title that's in two lists says which list each is in (so "the one in Work" can be checked off).
    items: r.items.slice(0, 12).map((i) => `${i.title}${r.items.filter((x) => x.title === i.title).length > 1 ? ` [${i.list}]` : ''}${i.due ? ` (due ${new Date(i.due).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' })})` : ''}`),
    widget: 'shown to the user already',
  }
}

/** The Mac's calendars: name, colour, whether its events can be changed, and the account. */
export async function calendarList(helper: Helper): Promise<{ name: string; color: string; editable: boolean; account: string }[]> {
  return helper.request('calendar.list', {}, 30_000)
}

const sec = (ms?: number) => (typeof ms === 'number' ? ms / 1000 : undefined)

/** Changes one event in the Mac's Calendar (where it lives: iCloud, Google, Exchange…) and returns it as saved. */
export async function updateEvent(helper: Helper, e: Pick<CalEvent, 'id' | 'occ'>, change: EventChange): Promise<CalEvent> {
  if (!e.id) throw new Error('That event is on a linked calendar Watson can only read.')
  if (change.start !== undefined && change.end !== undefined && change.end <= change.start) throw new Error('The event would end before it starts.')
  const saved = await helper.request<RawEvent>(
    'calendar.update',
    { eventId: e.id, occ: sec(e.occ), title: change.title, start: sec(change.start), end: sec(change.end), allDay: change.allDay, location: change.location, calendar: change.calendar, span: change.span === 'future' ? 'future' : 'this' },
    30_000,
  )
  return fromRaw(saved)
}

export async function deleteEvent(helper: Helper, e: Pick<CalEvent, 'id' | 'occ'>, span: 'this' | 'future' = 'this'): Promise<boolean> {
  if (!e.id) throw new Error('That event is on a linked calendar Watson can only read.')
  const r = await helper.request<{ removed: boolean; gone?: boolean }>('calendar.delete', { eventId: e.id, occ: sec(e.occ), span }, 30_000)
  return r.removed || Boolean(r.gone)
}

/**
 * The events a request means ("the dentist", on a day or in the next 60 days): words from the title or place.
 * Only the Mac's own events (with an id); linked feeds are read-only.
 */
export async function findEvents(helper: Helper, find: string, on?: string): Promise<CalEvent[]> {
  const c = await getCalendar(helper, on?.trim() || '', undefined, find)
  const seen = new Set<string>()
  return c.days
    .flatMap((d) => d.events)
    .filter((e) => {
      const k = `${e.id ?? e.title}|${e.start}`
      if (seen.has(k)) return false
      seen.add(k)
      return true
    })
}

/** A new event at an exact time (Today's double-click): saved in the default calendar and returned as shown. */
export async function addEventAt(helper: Helper, title: string, start: number, end: number): Promise<CalEvent> {
  if (end <= start) throw new Error('The event ends before it starts.')
  const raw = await helper.request<RawEvent>('calendar.add', { title, start: start / 1000, end: end / 1000, allDay: false }, 30_000)
  return { ...fromRaw(raw), occ: raw.start * 1000, editable: true }
}
