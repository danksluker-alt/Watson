// The Mac's current Focus for the Today page (Work → the Work view, School → School). Two sources:
// the Focus files in ~/Library/DoNotDisturb/DB (needs Full Disk Access; read every 30 s, a few KB, no
// prompt ever shown), and a Shortcuts automation opening watson://focus?name=Work / ?off, which works
// without any permission and also catches scheduled Focuses. Whichever changed last wins. Names only:
// nothing else from those files is kept or logged.
import fs from 'node:fs'
import path from 'node:path'
import { modeNames, parseFocus } from '@shared/focus'
import { homeDir } from './tuneup'

export type FocusState = { name: string | null; source: 'system' | 'shortcut' | null; access: 'ok' | 'denied' | 'missing'; modes?: string[] }

export class FocusWatch {
  private system: string | null = null
  private systemAt = 0
  private shortcut: { name: string | null; at: number } | null = null
  private access: FocusState['access'] = 'missing'
  private modes: string[] = []
  private timer: ReturnType<typeof setInterval> | undefined
  private last = ''

  constructor(private readonly onChange: (f: FocusState) => void) {}

  start(): void {
    this.read()
    // Every 10 s: two small files, so turning a Focus on switches Today's view almost at once.
    this.timer ??= setInterval(() => this.read(), 10_000)
    this.timer.unref?.()
  }

  stop(): void {
    clearInterval(this.timer)
    this.timer = undefined
  }

  /** From watson://focus (a Shortcuts automation): a name, or null when the Focus turned off. */
  fromShortcut(name: string | null): void {
    this.shortcut = { name, at: Date.now() }
    this.emit()
  }

  /** Reads the Focus files now (also on wake and when the dashboard opens). */
  read(): void {
    const dir = path.join(homeDir(), 'Library', 'DoNotDisturb', 'DB')
    let name: string | null
    try {
      const assertions = JSON.parse(fs.readFileSync(path.join(dir, 'Assertions.json'), 'utf8'))
      let configs: unknown = null
      try {
        configs = JSON.parse(fs.readFileSync(path.join(dir, 'ModeConfigurations.json'), 'utf8'))
      } catch {
        /* built-in names still work */
      }
      name = parseFocus(assertions, configs)
      this.modes = modeNames(configs)
      this.access = 'ok'
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code
      this.access = code === 'EPERM' || code === 'EACCES' ? 'denied' : 'missing'
      name = null
    }
    if (this.access === 'ok' && name !== this.system) {
      this.system = name
      this.systemAt = Date.now()
    }
    this.emit()
  }

  current(): FocusState {
    const sys = this.access === 'ok' ? { name: this.system, at: this.systemAt } : null
    const pick = this.shortcut && (!sys || this.shortcut.at >= sys.at) ? { ...this.shortcut, source: 'shortcut' as const } : sys ? { ...sys, source: 'system' as const } : null
    return { name: pick?.name ?? null, source: pick?.name ? pick.source : null, access: this.access, ...(this.modes.length ? { modes: this.modes } : {}) }
  }

  private emit(): void {
    const f = this.current()
    const key = JSON.stringify(f)
    if (key === this.last) return
    const was = this.last ? (JSON.parse(this.last) as FocusState).name : undefined
    this.last = key
    if (was !== f.name) console.log(`[watson] focus: ${f.name ? 'on' : 'off'} (${f.source ?? 'none'}, files ${f.access})`)
    this.onChange(f)
  }
}
