// "Plan my week": the model proposes a few blocks; this checks them before anything is shown.
// Blocks must fit around existing events (with a buffer), stay inside waking hours, be in the
// next 7 days, and there are at most a couple per day. Pure, so it can be tested.

export type BusyEvent = { title: string; start: number; end: number; allDay?: boolean }
export type PlanBlock = { id: string; title: string; start: number; end: number; why?: string }
export type PlanRules = {
  now: number
  /** Workday, hours (e.g. 9 and 18): told to the model for work blocks. */
  workStart: number
  workEnd: number
  /** Nothing earlier or later than these hours (personal blocks included). */
  earliest: number
  latest: number
  bufferMin: number
  maxPerDay: number
  days: number
}

export const DEFAULT_RULES = (now = Date.now()): PlanRules => ({ now, workStart: 9, workEnd: 18, earliest: 7, latest: 21, bufferMin: 10, maxPerDay: 2, days: 7 })

/** "2026-12-02T15:00" (local) or a number (ms). */
export function parseLocalTime(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v !== 'string') return null
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{1,2}):(\d{2})/.exec(v.trim())
  if (!m) return null
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), 0, 0).getTime()
}

/** The model's JSON: an array, or {"blocks": [...]}; code fences and chatter around it are ignored. */
export function parsePlanJson(text: string): unknown[] {
  const t = text.replace(/```(?:json)?/gi, '')
  const start = t.search(/[[{]/)
  if (start < 0) return []
  for (let end = t.length; end > start; end--) {
    const c = t[end - 1]
    if (c !== ']' && c !== '}') continue
    try {
      const v = JSON.parse(t.slice(start, end))
      if (Array.isArray(v)) return v
      if (v && Array.isArray(v.blocks)) return v.blocks
      if (v && Array.isArray(v.plan)) return v.plan
      return []
    } catch {
      /* try a shorter slice */
    }
  }
  return []
}

const dayKey = (ms: number) => new Date(ms).toDateString()
const overlaps = (a: { start: number; end: number }, b: { start: number; end: number }, pad: number) => a.start < b.end + pad && b.start < a.end + pad

/** Keeps the blocks that follow the rules; says why the others were dropped. */
export function validatePlan(raw: unknown[], busy: BusyEvent[], rules: PlanRules): { blocks: PlanBlock[]; dropped: { title: string; why: string }[] } {
  const blocks: PlanBlock[] = []
  const dropped: { title: string; why: string }[] = []
  const pad = rules.bufferMin * 60_000
  const horizon = new Date(rules.now)
  horizon.setHours(0, 0, 0, 0)
  const until = horizon.getTime() + (rules.days + 1) * 86_400_000
  const timed = busy.filter((e) => !e.allDay)
  let n = 0
  for (const r of raw) {
    const o = (r ?? {}) as Record<string, unknown>
    const title = typeof o.title === 'string' ? o.title.replace(/\s+/g, ' ').trim().slice(0, 60) : ''
    const start = parseLocalTime(o.start)
    const end = parseLocalTime(o.end)
    const why = typeof o.why === 'string' ? o.why.replace(/\s+/g, ' ').trim().slice(0, 90) : undefined
    const drop = (w: string) => dropped.push({ title: title || '(untitled)', why: w })
    if (!title || start === null || end === null) {
      drop('missing title or time')
      continue
    }
    if (end <= start || end - start < 15 * 60_000 || end - start > 4 * 3_600_000) {
      drop('length')
      continue
    }
    if (start < rules.now || start >= until) {
      drop('outside the next 7 days')
      continue
    }
    const s = new Date(start)
    const e = new Date(end)
    const startH = s.getHours() + s.getMinutes() / 60
    const endH = e.getHours() + e.getMinutes() / 60 + (dayKey(end) !== dayKey(start) ? 24 : 0)
    if (startH < rules.earliest || endH > rules.latest) {
      drop('outside waking hours')
      continue
    }
    const slot = { start, end }
    if (timed.some((b) => overlaps(slot, b, pad))) {
      drop('clashes with an event')
      continue
    }
    if (blocks.some((b) => overlaps(slot, b, pad))) {
      drop('clashes with another block')
      continue
    }
    if (blocks.filter((b) => dayKey(b.start) === dayKey(start)).length >= rules.maxPerDay) {
      drop('too many that day')
      continue
    }
    blocks.push({ id: `p${++n}`, title, start, end, ...(why ? { why } : {}) })
  }
  return { blocks: blocks.sort((a, b) => a.start - b.start), dropped }
}
