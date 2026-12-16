// Scheduled automations ("turn off my Mac at 11 pm every night"). They live in the main process,
// survive restarts (automations.json in the profile) and emit 'run' when it's time. Local only.
import { app } from 'electron'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import type { AutomationAction, AutomationItem, AutomationRepeat } from '@shared/types'
import { cleanDays, nextRun, volumeLevel } from '@shared/schedule'

const MAX = 30
const file = () => path.join(app.getPath('userData'), 'automations.json')
let seq = 0
const newId = () => `a${Date.now().toString(36)}${(++seq).toString(36)}`

export const ACTION_LABEL: Record<AutomationAction, string> = {
  shut_down: 'Shut down',
  restart: 'Restart',
  sleep: 'Sleep',
  sleep_display: 'Turn off the display',
  dark_mode: 'Dark mode',
  light_mode: 'Light mode',
  mute: 'Mute the Mac',
  volume: 'Set the volume',
  open_app: 'Open an app',
  quit_app: 'Quit an app',
  announce: 'Say something',
  ask: 'Ask Watson',
  send: 'Send a message',
  capture: 'Ask and write it up',
}

export class Automations extends EventEmitter {
  private items: AutomationItem[] = []
  private handles = new Map<string, NodeJS.Timeout>()

  restore() {
    try {
      const saved = JSON.parse(fs.readFileSync(file(), 'utf8')) as AutomationItem[]
      this.items = Array.isArray(saved) ? saved.filter((a) => a && typeof a.time === 'string') : []
    } catch {
      this.items = []
    }
    // Ones that should have run while Watson was closed don't run late (a 3 a.m. shut-down at noon
    // would be a surprise): repeating ones move to their next time, missed one-offs are turned off.
    this.catchUp()
    this.changed()
  }

  /** Missed sends/asks found before anyone listened (Watson was closed at their time). */
  private missedEarly: AutomationItem[] = []
  takeMissed(): AutomationItem[] {
    const out = this.missedEarly
    this.missedEarly = []
    return out
  }

  /** Anything whose time passed while Watson was closed or the Mac slept moves on without running. */
  catchUp() {
    for (const a of this.items) {
      // Up to 2 minutes late still runs (the timer takes it); only later ones move on.
      if (a.enabled && Date.now() - a.nextAt > 120_000) {
        // A message you approved for that time, or a request to ask then, never goes silently: you're told it didn't.
        // (Only one-offs: a daily ask missed while the lid was closed would otherwise tell you so every single day.)
        if ((a.action === 'send' || a.action === 'ask') && a.repeat === 'once') {
          // At startup nobody listens yet: kept for `takeMissed`.
          if (this.listenerCount('missed')) this.emit('missed', { ...a })
          else this.missedEarly.push({ ...a })
        }
        const n = a.repeat === 'once' ? null : nextRun(a.time, a.repeat, Date.now(), undefined, a.days)
        if (n) a.nextAt = n
        else {
          a.enabled = false
          a.missedAt = Date.now()
        }
      }
      this.schedule(a)
    }
  }

  /** After the Mac wakes: timers paused during sleep are re-armed against the real clock. */
  resume() {
    this.catchUp()
    this.changed()
  }

  list(): AutomationItem[] {
    return [...this.items].sort((a, b) => Number(b.enabled) - Number(a.enabled) || a.nextAt - b.nextAt)
  }

  add(a: { action: AutomationAction; value?: string; time: string; date?: string; repeat: AutomationRepeat; days?: number[]; label?: string }): AutomationItem {
    if (this.items.length >= MAX) throw new Error(`You already have ${MAX} automations. Delete some in the dashboard first.`)
    const days = a.repeat === 'days' ? cleanDays(a.days) : undefined
    if (a.repeat === 'days' && !days?.length) throw new Error('Say which days of the week it should run.')
    const next = nextRun(a.time, a.repeat, Date.now(), a.date, days)
    if (!next) throw new Error("I couldn't understand that time. Use a time like 23:00, and a date in the future for a one-off.")
    if (a.action === 'volume' && volumeLevel(a.value) === undefined) throw new Error('Say the volume as a number from 0 to 100.')
    if (['open_app', 'quit_app', 'announce', 'ask', 'send', 'capture'].includes(a.action) && !a.value?.trim()) throw new Error(a.action === 'ask' ? 'Say what Watson should do then.' : 'That automation needs an app name or the words to say.')
    const item: AutomationItem = {
      id: newId(),
      label: a.label?.trim() || ACTION_LABEL[a.action] + (a.value && a.action !== 'announce' && a.action !== 'ask' && a.action !== 'send' && a.action !== 'capture' ? ` ${a.value}` : ''),
      action: a.action,
      value: a.action === 'volume' ? String(volumeLevel(a.value)) : a.value?.trim() || undefined,
      time: a.time,
      // A one-off remembers its day, so a missed one is never moved to the next day.
      date: a.repeat === 'once' ? (a.date ?? localDate(next)) : undefined,
      repeat: a.repeat,
      ...(days ? { days } : {}),
      enabled: true,
      nextAt: next,
      createdAt: Date.now(),
    }
    this.items.push(item)
    this.schedule(item)
    this.changed()
    return item
  }

  /** Which automations a delete would remove: by id, or by words in the label (3+ letters); "all" is every one. */
  match(target: string): AutomationItem[] {
    const t = target.trim().toLowerCase()
    if (t === 'all') return [...this.items]
    const byId = this.items.filter((a) => a.id === target.trim())
    if (byId.length) return byId
    if (t.length < 3) return []
    const exact = this.items.filter((a) => a.label.toLowerCase() === t)
    if (exact.length) return exact
    return this.items.filter((a) => a.label.toLowerCase().includes(t) || a.action.replace(/_/g, ' ').includes(t))
  }

  remove(target: string): AutomationItem[] {
    const ids = new Set(this.match(target).map((a) => a.id))
    const gone = this.items.filter((a) => ids.has(a.id))
    for (const g of gone) {
      const h = this.handles.get(g.id)
      if (h) clearTimeout(h)
      this.handles.delete(g.id)
    }
    this.items = this.items.filter((a) => !gone.includes(a))
    if (gone.length) this.changed()
    return gone
  }

  /** On or off. A one-off whose time has passed can't come back on: the reason says so (undefined = done). */
  setEnabled(id: string, enabled: boolean): string | undefined {
    const a = this.items.find((x) => x.id === id)
    if (!a) return 'That automation is gone.'
    let why: string | undefined
    a.enabled = enabled
    if (enabled && a.nextAt <= Date.now()) {
      const n = nextRun(a.time, a.repeat, Date.now(), a.date, a.days)
      if (!n) {
        a.enabled = false
        why = 'Its time has passed. Make a new one for another day.'
      } else {
        a.nextAt = n
        delete a.missedAt
      }
    }
    this.schedule(a)
    this.changed()
    return why
  }

  private schedule(a: AutomationItem) {
    const old = this.handles.get(a.id)
    if (old) clearTimeout(old)
    this.handles.delete(a.id)
    if (!a.enabled) return
    const wait = Math.min(Math.max(0, a.nextAt - Date.now()), 2 ** 31 - 1)
    this.handles.set(
      a.id,
      setTimeout(() => {
        if (Date.now() < a.nextAt - 50) return this.schedule(a)
        // Timers pause while the Mac sleeps: a run more than 2 minutes late is skipped, not done late.
        if (Date.now() - a.nextAt > 120_000) {
          console.log(`[watson] automation skipped (late after sleep): ${a.action}`)
          return this.resume()
        }
        a.lastRunAt = Date.now()
        const n = a.repeat === 'once' ? null : nextRun(a.time, a.repeat, Date.now() + 1000, undefined, a.days)
        if (n) a.nextAt = n
        else a.enabled = false
        this.schedule(a)
        this.changed()
        this.emit('run', a)
      }, wait),
    )
  }

  private changed() {
    try {
      fs.mkdirSync(path.dirname(file()), { recursive: true })
      fs.writeFileSync(file(), JSON.stringify(this.items))
    } catch (e) {
      console.warn('[watson] could not save automations:', e instanceof Error ? e.message : e)
    }
    this.emit('change', this.list())
  }
}

const localDate = (ms: number) => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export const automations = new Automations()
