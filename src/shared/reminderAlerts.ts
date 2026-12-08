// Reminder notifications: a heads-up 6 hours and 1 hour before a reminder is due, while it's still open. They pile up on
// the dashboard's Notifications page for 12 hours (closing the note on the pill keeps them there); a reminder ticked off
// (or deleted) takes its notifications with it. Pure rules: main/reminderAlerts.ts reads Reminders and keeps the file.

export const LEADS = [
  { id: '6h', ms: 6 * 3600_000, words: 'in 6 hours' },
  { id: '1h', ms: 3600_000, words: 'in 1 hour' },
] as const
export type LeadId = (typeof LEADS)[number]['id']

/** How long a reminder notification stays on the Notifications page unless it's dismissed there. */
export const KEEP_MS = 12 * 3600_000

export type OpenReminder = { id: string; title: string; due?: number; list?: string }
export type ReminderNote = {
  key: string
  reminderId: string
  title: string
  list?: string
  due: number
  lead: LeadId
  at: number
  /** Put away on the Notifications page (its ×): gone from the page for good. */
  dismissed?: boolean
}

/**
 * What to announce now: the closest heads-up whose time has come (a reminder added 2 hours before it's due gets one now
 * and the 1-hour one later; one added 40 minutes before gets just one), none once it's due. Each reminder + lead + due
 * time fires once (`fired` keys), so moving the due date gives it fresh ones.
 */
export function dueNow(open: OpenReminder[], fired: Set<string>, now: number): { reminder: OpenReminder & { due: number }; lead: (typeof LEADS)[number]; key: string }[] {
  const out: { reminder: OpenReminder & { due: number }; lead: (typeof LEADS)[number]; key: string }[] = []
  for (const r of open) {
    if (!r.due || r.due <= now) continue
    const lead = [...LEADS].sort((a, b) => a.ms - b.ms).find((l) => now >= r.due! - l.ms)
    if (!lead) continue
    const key = firedKey(r.id, lead.id, r.due)
    if (fired.has(key)) continue
    out.push({ reminder: { ...r, due: r.due }, lead, key })
  }
  return out
}

export const firedKey = (id: string, lead: LeadId, due: number) => `${id}|${lead}|${Math.round(due / 60_000)}`

/** Keys every lead up to this one (so a 1-hour heads-up also counts the 6-hour one as done). */
export function firedUpTo(id: string, lead: LeadId, due: number): string[] {
  const ms = LEADS.find((l) => l.id === lead)!.ms
  return LEADS.filter((l) => l.ms >= ms).map((l) => firedKey(id, l.id, due))
}

/** The page's list: 12 hours at most, not dismissed, and only for reminders still open (when we know which are open). */
export function keptNotes(notes: ReminderNote[], now: number, openIds?: Set<string>): ReminderNote[] {
  return notes.filter((n) => now - n.at < KEEP_MS && (!openIds || openIds.has(n.reminderId)))
}

/** Newest first, one per reminder: the 1-hour note replaces that reminder's 6-hour one. */
export function addNote(notes: ReminderNote[], n: ReminderNote): ReminderNote[] {
  return [n, ...notes.filter((x) => x.reminderId !== n.reminderId)].slice(0, 60)
}

/** "Due in 1 hour · 3:00 PM": the real time left when it was sent (a date is added when it isn't that day). */
export function noteLine(n: Pick<ReminderNote, 'due' | 'at'>): string {
  const d = new Date(n.due)
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  const sameDay = new Date(n.at).toDateString() === d.toDateString()
  const when = sameDay ? time : `${d.toLocaleDateString('en-US', { weekday: 'short' })} ${time}`
  const mins = Math.max(1, Math.round((n.due - n.at) / 60_000))
  const left = mins < 55 ? `${mins} minute${mins === 1 ? '' : 's'}` : `${Math.round(mins / 60)} hour${Math.round(mins / 60) === 1 ? '' : 's'}`
  return `Due in ${left} · ${when}`
}

/** The pill's short form ("in 3 hours"), so the reminder's own words get the room. */
export function shortLine(n: Pick<ReminderNote, 'due' | 'at'>): string {
  return noteLine(n).replace(/^Due /, '').replace(/ · .*$/, '')
}
