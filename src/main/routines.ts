// Routines live in routines.json in the profile, next to automations.json. A fresh profile gets the
// Daily brief. A routine with a schedule emits 'run' at its time (missed runs never run late, like
// automations).
import { app } from 'electron'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import type { Routine } from '@shared/types'
import { nextRun } from '@shared/schedule'
import { cleanRoutine, defaultBrief, newId } from '@shared/routines'

const MAX = 12
const file = () => path.join(app.getPath('userData'), 'routines.json')

export class Routines extends EventEmitter {
  private items: Routine[] = []
  private handles = new Map<string, NodeJS.Timeout>()

  restore() {
    try {
      const saved = JSON.parse(fs.readFileSync(file(), 'utf8')) as Routine[]
      this.items = Array.isArray(saved) ? saved.map((r) => cleanRoutine(r, newId('r'))) : [defaultBrief()]
    } catch {
      this.items = [defaultBrief()]
    }
    this.rearm()
    this.changed()
  }

  list(): Routine[] {
    return [...this.items]
  }

  get(id: string): Routine | undefined {
    return this.items.find((r) => r.id === id)
  }

  /** Adds or replaces (by id). */
  save(input: Partial<Routine>): Routine {
    const r = cleanRoutine(input, newId('r'))
    const i = this.items.findIndex((x) => x.id === r.id)
    if (i < 0 && this.items.length >= MAX) throw new Error(`You already have ${MAX} routines.`)
    if (this.items.some((x) => x.id !== r.id && x.name.toLowerCase() === r.name.toLowerCase())) throw new Error(`There is already a routine called ${r.name}.`)
    r.nextAt = undefined
    if (i >= 0) {
      r.lastRunAt = this.items[i].lastRunAt
      this.items[i] = r
    } else this.items.push(r)
    this.arm(r)
    this.changed()
    return r
  }

  remove(id: string): Routine | undefined {
    const r = this.get(id)
    if (!r) return undefined
    this.items = this.items.filter((x) => x.id !== id)
    this.disarm(id)
    this.changed()
    return r
  }

  markRun(id: string) {
    const r = this.get(id)
    if (!r) return
    r.lastRunAt = Date.now()
    this.changed()
  }

  /** After the Mac wakes: re-armed against the real clock (missed ones wait for their next time). */
  rearm() {
    for (const r of this.items) this.arm(r)
  }

  private disarm(id: string) {
    const h = this.handles.get(id)
    if (h) clearTimeout(h)
    this.handles.delete(id)
  }

  private arm(r: Routine) {
    this.disarm(r.id)
    if (!r.schedule.enabled) {
      r.nextAt = undefined
      return
    }
    const next = nextRun(r.schedule.time, r.schedule.repeat === 'once' ? 'daily' : r.schedule.repeat, Date.now())
    r.nextAt = next ?? undefined
    if (!next) return
    const wait = Math.min(Math.max(0, next - Date.now()), 2 ** 31 - 1)
    this.handles.set(
      r.id,
      setTimeout(() => {
        if (Date.now() < next - 50) return this.arm(r)
        const late = Date.now() - next > 120_000
        if (r.schedule.repeat === 'once') r.schedule.enabled = false
        this.arm(r)
        this.changed()
        if (late) return console.log('[watson] routine skipped (late after sleep)')
        this.emit('run', r)
      }, wait),
    )
  }

  private changed() {
    try {
      fs.mkdirSync(path.dirname(file()), { recursive: true })
      fs.writeFileSync(file(), JSON.stringify(this.items))
    } catch (e) {
      console.warn('[watson] could not save routines:', e instanceof Error ? e.message : e)
    }
    this.emit('change', this.list())
  }
}

export const routines = new Routines()
