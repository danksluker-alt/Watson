import fs from 'node:fs'
import path from 'node:path'
import { addNote, dueNow, firedUpTo, keptNotes, type OpenReminder, type ReminderNote } from '../shared/reminderAlerts'

/**
 * Reminder heads-ups (6 h and 1 h before, rules in shared/reminderAlerts.ts). Keeps what fired and the notes for the
 * Notifications page in userData/reminder-alerts.json (titles only, 0600), so a restart neither repeats a heads-up nor
 * loses the page's list. Watson's own log never gets a title.
 */
export class ReminderAlerts {
  private fired = new Set<string>()
  private notes: ReminderNote[] = []
  private file: string

  constructor(dir: string) {
    this.file = path.join(dir, 'reminder-alerts.json')
    try {
      const d = JSON.parse(fs.readFileSync(this.file, 'utf8')) as { fired?: string[]; notes?: ReminderNote[] }
      this.fired = new Set((d.fired ?? []).slice(-400))
      this.notes = Array.isArray(d.notes) ? d.notes : []
    } catch {
      /* first run */
    }
  }

  private save() {
    try {
      fs.writeFileSync(this.file, JSON.stringify({ fired: [...this.fired].slice(-400), notes: this.notes }), { mode: 0o600 })
    } catch (e) {
      console.warn(`[watson] reminder alerts not saved: ${(e as Error).message}`)
    }
  }

  /** With the open reminders just read: the heads-ups to show now (already recorded), and notes of finished ones dropped. */
  check(open: OpenReminder[], now = Date.now()): ReminderNote[] {
    const openIds = new Set(open.map((r) => r.id))
    const before = this.notes.length
    this.notes = keptNotes(this.notes, now, openIds)
    const fresh: ReminderNote[] = []
    for (const f of dueNow(open, this.fired, now)) {
      for (const k of firedUpTo(f.reminder.id, f.lead.id, f.reminder.due)) this.fired.add(k)
      const n: ReminderNote = { key: `rem:${f.key}`, reminderId: f.reminder.id, title: f.reminder.title, list: f.reminder.list, due: f.reminder.due, lead: f.lead.id, at: now }
      this.notes = addNote(this.notes, n)
      fresh.push(n)
    }
    if (fresh.length || this.notes.length !== before) this.save()
    return fresh
  }

  /** The page's list (dismissed ones left out). */
  list(now = Date.now()): ReminderNote[] {
    return keptNotes(this.notes, now).filter((n) => !n.dismissed)
  }

  /** Its × on the Notifications page: gone from the page (it never fires again either). */
  dismiss(key: string): boolean {
    const n = this.notes.find((x) => x.key === key)
    if (!n) return false
    n.dismissed = true
    this.save()
    return true
  }

  /** The reminder was ticked off: its notes go at once. */
  done(reminderId: string): boolean {
    const before = this.notes.length
    this.notes = this.notes.filter((n) => n.reminderId !== reminderId)
    if (this.notes.length === before) return false
    this.save()
    return true
  }

  noteFor(key: string): ReminderNote | undefined {
    return this.notes.find((n) => n.key === key)
  }
}
