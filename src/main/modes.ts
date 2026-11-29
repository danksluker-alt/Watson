// Modes on this Mac: your own modes and which one is on, in modes.json (shared/modes.ts has the
// starters, the prompt line and the file format). Switching is local: no API call.
import { app } from 'electron'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import { BUILTIN_MODES, customMode, importMode, isBuiltin, type Mode } from '@shared/modes'

type Saved = { custom: Mode[]; active: string | null }

class Modes extends EventEmitter {
  private data: Saved | null = null

  private file() {
    return path.join(app.getPath('userData'), 'modes.json')
  }

  private load(): Saved {
    if (this.data) return this.data
    try {
      const raw = JSON.parse(fs.readFileSync(this.file(), 'utf8')) as Partial<Saved>
      this.data = { custom: Array.isArray(raw.custom) ? raw.custom.filter((m) => m && typeof m.id === 'string' && typeof m.prompt === 'string') : [], active: typeof raw.active === 'string' ? raw.active : null }
    } catch {
      this.data = { custom: [], active: null }
    }
    return this.data
  }

  private save() {
    fs.mkdirSync(path.dirname(this.file()), { recursive: true })
    fs.writeFileSync(this.file(), JSON.stringify(this.load(), null, 2), { mode: 0o600 })
    this.emit('change')
  }

  list(): Mode[] {
    return [...BUILTIN_MODES, ...this.load().custom]
  }

  get(id: string): Mode | undefined {
    return this.list().find((m) => m.id === id)
  }

  /** The mode that is on (survives a restart). */
  active(): Mode | null {
    const id = this.load().active
    return (id && this.get(id)) || null
  }

  start(id: string): Mode {
    const m = this.get(id)
    if (!m) throw new Error('There is no such mode.')
    this.load().active = m.id
    this.save()
    return m
  }

  stop(): Mode | null {
    const was = this.active()
    if (!was) return null
    this.load().active = null
    this.save()
    return was
  }

  addCustom(name: string, description: string): Mode {
    const m = customMode(name, description, this.list().map((x) => x.id))
    this.load().custom.push(m)
    this.save()
    return m
  }

  importText(json: string): Mode {
    const m = importMode(json, this.list().map((x) => x.id))
    this.load().custom.push(m)
    this.save()
    return m
  }

  remove(id: string) {
    if (isBuiltin(id)) return
    const d = this.load()
    d.custom = d.custom.filter((m) => m.id !== id)
    if (d.active === id) d.active = null
    this.save()
  }
}

export const modes = new Modes()
