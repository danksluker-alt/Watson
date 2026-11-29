// "Plan my week": the next 7 days of events and dated reminders are read on this Mac, one model call
// proposes a few blocks (JSON), validatePlan keeps the ones that fit, and the user picks which to add
// (nothing is pre-selected). Added blocks go to a "Watson" calendar so they're easy to spot; "undo
// that" removes exactly those. The plan never goes to another AI app or a free website.
import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import type { Settings, WeekBlock, WeekData } from '@shared/types'
import { DEFAULT_RULES, parseLocalTime, parsePlanJson, validatePlan, type BusyEvent, type PlanRules } from '@shared/weekPlan'
import type { Helper } from './helper'
import { getCalendar, getReminders } from './tools/calendar'

export const WATSON_CALENDAR = 'Watson'
const undoFile = () => path.join(app.getPath('userData'), 'week-undo.json')

type Plan = { data: WeekData; busy: BusyEvent[]; rules: PlanRules; blocks: WeekBlock[] }
let current: Plan | null = null
export const currentPlan = () => current

const local = (ms: number) => {
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}
const dayName = (ms: number) => new Date(ms).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
const hm = (ms: number) => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })

/** The prompt for the one planning call: small and structured. */
export function planPrompt(goals: string, busy: BusyEvent[], due: { title: string; due: number }[], rules: PlanRules): string {
  const ev = busy.map((e) => (e.allDay ? `${dayName(e.start)} all day: ${e.title}` : `${local(e.start)}–${hm(e.end)} ${e.title}`)).join('\n') || '(none)'
  const rem = due.map((r) => `${r.title} (due ${local(r.due)})`).join('\n') || '(none)'
  return [
    `Now: ${local(rules.now)} (${new Date(rules.now).toLocaleDateString('en-US', { weekday: 'long' })}). Plan the next ${rules.days} days.`,
    `<busy>\n${ev}\n</busy>`,
    `<deadlines>\n${rem}\n</deadlines>`,
    `<goals>${goals.trim() || '(none given: only prep for meetings that clearly need it and time for the deadlines)'}</goals>`,
    `Rules: work blocks ${rules.workStart}:00–${rules.workEnd}:00; personal ones (gym, errands) may be ${rules.earliest}:00–${rules.latest}:00, never later. Leave ${rules.bufferMin}+ minutes around existing events. At most ${rules.maxPerDay} new blocks a day, often fewer; no filler. Group similar work. Put deadline work before the due time. Prep only for meetings that likely need it (reviews, interviews, presentations), right before them.`,
    'Reply with JSON only: [{"title": "short", "start": "YYYY-MM-DDTHH:mm", "end": "YYYY-MM-DDTHH:mm", "why": "a few words"}]',
  ].join('\n\n')
}

function toData(id: string, busy: BusyEvent[], blocks: WeekBlock[], rules: PlanRules, note?: string): WeekData {
  const start = new Date(rules.now)
  start.setHours(0, 0, 0, 0)
  const days: WeekData['days'] = []
  for (let i = 0; i < rules.days; i++) {
    const d0 = start.getTime() + i * 86_400_000
    const d1 = d0 + 86_400_000
    const events = busy.filter((e) => e.start < d1 && e.end > d0).map((e) => ({ title: e.title, start: e.start, end: e.end, allDay: e.allDay }))
    const bs = blocks.filter((b) => b.start >= d0 && b.start < d1)
    days.push({ date: new Date(d0).toISOString().slice(0, 10), label: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : new Date(d0).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }), events, blocks: bs })
  }
  return { id, state: 'proposed', days, ...(note ? { note } : {}) }
}

export type PlannerDeps = { helper: Helper; settings: Settings; ask: (prompt: string) => Promise<string> }

export async function planWeek(goals: string, d: PlannerDeps): Promise<Plan> {
  const rules: PlanRules = { ...DEFAULT_RULES(), workStart: d.settings.workdayStart ?? 9, workEnd: d.settings.workdayEnd ?? 18 }
  const cal = await getCalendar(d.helper, 'week')
  const busy: BusyEvent[] = cal.days.flatMap((x) => x.events).map((e) => ({ title: e.title, start: e.start, end: e.end, allDay: e.allDay }))
  const uniq = busy.filter((e, i) => busy.findIndex((x) => x.title === e.title && x.start === e.start) === i)
  const horizon = rules.now + 8 * 86_400_000
  const reminders = await getReminders(d.helper).catch(() => ({ items: [] as { title: string; due?: number }[] }))
  const due = reminders.items.filter((r) => r.due && r.due < horizon).map((r) => ({ title: r.title, due: r.due! }))
  const raw = parsePlanJson(await d.ask(planPrompt(goals, uniq, due, rules)))
  const { blocks, dropped } = validatePlan(raw, uniq, rules)
  if (dropped.length) console.log(`[watson] week plan: kept ${blocks.length}, dropped ${dropped.length}`)
  const id = `w${Date.now().toString(36)}`
  current = { data: toData(id, uniq, blocks, rules), busy: uniq, rules, blocks }
  return current
}

/** "Move the gym to Thursday": changed times or removed blocks, checked again by the same rules. */
export function editPlan(changes: { id: string; start?: string; end?: string; title?: string; remove?: boolean }[]): { plan: Plan; problems: string[] } {
  const p = current
  if (!p) throw new Error('There is no week plan yet. Make one first.')
  const problems: string[] = []
  let next = p.blocks.map((b) => ({ ...b }))
  for (const c of changes) {
    const b = next.find((x) => x.id === c.id || x.title.toLowerCase() === (c.id ?? '').toLowerCase())
    if (!b) {
      problems.push(`no block ${c.id}`)
      continue
    }
    if (c.remove) {
      next = next.filter((x) => x !== b)
      continue
    }
    const len = b.end - b.start
    const s = c.start ? parseLocalTime(c.start) : null
    const e = c.end ? parseLocalTime(c.end) : null
    if (s !== null) {
      b.start = s
      b.end = e ?? s + len
    } else if (e !== null) b.end = e
    if (c.title) b.title = c.title.slice(0, 60)
  }
  // The changed plan follows the same rules; anything that no longer fits is said, not kept.
  const keep = validatePlan(next.map((b) => ({ ...b, start: b.start, end: b.end })), p.busy, { ...p.rules, now: Date.now() })
  for (const x of keep.dropped) problems.push(`${x.title}: ${x.why}`)
  const ids = new Map(next.map((b) => [`${b.title}|${b.start}`, b.id]))
  const blocks = keep.blocks.map((b) => ({ ...b, id: ids.get(`${b.title}|${b.start}`) ?? b.id }))
  current = { ...p, blocks, data: { ...toData(p.data.id, p.busy, blocks, p.rules), note: problems.length ? `Not changed: ${problems.join('; ')}` : undefined } }
  return { plan: current, problems }
}

export function planForModel(p: Plan): string {
  return JSON.stringify({
    proposed: p.blocks.map((b) => `${b.id}: ${b.title}, ${dayName(b.start)} ${hm(b.start)}–${hm(b.end)}${b.why ? ` (${b.why})` : ''}`),
    widget: 'The user sees the week card and picks blocks (nothing is added yet). In one or two sentences say how many blocks you suggest and the gist; they can tap, say "add all", or ask to change one.',
  })
}

/** Adds the picked blocks to the Watson calendar (after the caller's confirmation); remembers them for undo. */
export async function addBlocks(helper: Helper, ids: string[] | 'all'): Promise<{ added: WeekBlock[]; calendar: string }> {
  const p = current
  if (!p) throw new Error('There is no week plan yet.')
  // A block already in the calendar isn't added twice ("add all" again, a second tap).
  const already = new Set(p.data.added ?? [])
  const picked = p.blocks.filter((b) => (ids === 'all' || ids.includes(b.id)) && !already.has(b.id))
  const added: WeekBlock[] = []
  // Undo covers every add of this plan, and whatever was added before a failure part-way.
  let prior: string[] = []
  try {
    const saved = JSON.parse(fs.readFileSync(undoFile(), 'utf8')) as { planId?: string; ids?: string[] }
    if (saved.planId === p.data.id && Array.isArray(saved.ids)) prior = saved.ids
  } catch {
    /* none yet */
  }
  const eventIds: string[] = [...prior]
  let calendar = p.data.calendar ?? WATSON_CALENDAR
  try {
    for (const b of picked) {
      const r = await helper.request<{ id?: string; calendar?: string }>('calendar.add', { title: b.title, start: b.start / 1000, end: b.end / 1000, allDay: false, calendar: WATSON_CALENDAR, notes: b.why ? `Planned by Watson: ${b.why}` : 'Planned by Watson' }, 60_000)
      if (r?.id) eventIds.push(r.id)
      if (r?.calendar) calendar = r.calendar
      added.push(b)
    }
  } finally {
    if (eventIds.length) {
      fs.mkdirSync(path.dirname(undoFile()), { recursive: true })
      fs.writeFileSync(undoFile(), JSON.stringify({ planId: p.data.id, ids: eventIds, at: Date.now() }))
    }
    if (added.length) p.data = { ...p.data, state: 'added', added: [...already, ...added.map((b) => b.id)], calendar }
  }
  return { added, calendar }
}

/** Removes the events the last "add" put in the calendar. */
export async function undoAdded(helper: Helper): Promise<number> {
  let saved: { planId: string; ids: string[] } | null = null
  try {
    saved = JSON.parse(fs.readFileSync(undoFile(), 'utf8'))
  } catch {
    /* nothing to undo */
  }
  if (!saved?.ids?.length) return 0
  const r = await helper.request<{ removed: number }>('calendar.remove', { ids: saved.ids }, 60_000)
  fs.rmSync(undoFile(), { force: true })
  if (current && current.data.id === saved.planId) current.data = { ...current.data, state: 'undone', added: [] }
  return r?.removed ?? 0
}
