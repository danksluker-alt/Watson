// Watson on the side ("companion"): the panel popped out of the notch or pill into a window of its own, for reading a
// page, a problem or an article beside Watson's answers (graphs, formulas, cards) and asking more. A real window: drag
// it by its header anywhere (another monitor too), resize it from any edge, it floats above other apps. It grows out of
// the notch when it opens and flies back into it on "Back to the notch". Where it was is remembered per display.
import { BrowserWindow, screen, systemPreferences, type Rectangle } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'

type MakeWindow = (hash: string, opts: Electron.BrowserWindowConstructorOptions) => BrowserWindow
type Saved = Record<string, Rectangle>

const MIN = { w: 340, h: 360 }

/** Out of the notch: quick, then a long soft landing (no overshoot: a window frame that bounces looks broken). */
const easeGrow = (t: number) => 1 - Math.pow(1 - t, 4)
/** Off the dashboard: a gentle start (it's lifted) and a soft landing. */
const easeLift = (t: number) => (t < 0.5 ? 8 * t ** 4 : 1 - Math.pow(-2 * t + 2, 4) / 2) * 0.35 + (1 - Math.pow(1 - t, 3)) * 0.65
/** Into the notch: it gathers speed and lands at once (like the dashboard folding). */
const easeBack = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - Math.pow(-2 * t + 2, 3) / 2)

export class Companion {
  private win: BrowserWindow | null = null
  private saved: Saved = {}
  private file = path.join(app.getPath('userData'), 'companion.json')
  private closing = false
  private hideTimer: ReturnType<typeof setTimeout> | null = null

  constructor(
    private make: MakeWindow,
    /** The notch's / pill's rectangle on screen (where the window grows from and returns to). */
    private anchor: () => Rectangle | null,
    /** Tells the app whether Watson is on the side (UIState.companion). */
    private onChange: (open: boolean) => void,
    /** Hung from the notch or not (the agent's panel beside it re-centres). */
    private onHung: (hung: boolean) => void = () => {},
  ) {
    try {
      this.saved = JSON.parse(fs.readFileSync(this.file, 'utf8')) as Saved
    } catch {
      /* first time */
    }
  }

  /** Sends something to its page (history as it changes). */
  send(channel: string, data: unknown): void {
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send(channel, data)
  }

  get isOpen(): boolean {
    return Boolean(this.win && !this.win.isDestroyed() && this.win.isVisible() && !this.closing)
  }

  /** Where it goes on the display the notch is on: its last spot there, else a tall panel on the right. */
  private target(): Rectangle {
    const a = this.anchor()
    const d = a ? screen.getDisplayMatching(a) : screen.getPrimaryDisplay()
    const wa = d.workArea
    const last = this.saved[String(d.id)]
    if (last && last.width >= MIN.w && last.height >= MIN.h && screen.getDisplayMatching(last).id === d.id) return last
    const w = Math.min(440, Math.round(wa.width * 0.32))
    return { x: wa.x + wa.width - w - 14, y: wa.y + 14, width: w, height: wa.height - 28 }
  }

  /** The notch's own rectangle (a small one at the top centre when it can't be read). */
  private from(): Rectangle {
    const a = this.anchor()
    if (a) return a
    const wa = screen.getPrimaryDisplay().bounds
    return { x: wa.x + wa.width / 2 - 90, y: wa.y, width: 180, height: 34 }
  }

  /**
   * `lift`: where on screen the chat already is (the dashboard's Conversation): the window starts there, over it, and
   * glides to the side while the dashboard folds back into the notch. Without it, it grows out of the notch.
   */
  open(lift?: Rectangle, hang?: Rectangle): void {
    // Hung from the notch (a click on Watson's face): a phone-sized panel right under it, not remembered as its spot.
    this.hung = hang ?? null
    // Popped out again while flying back: the pending hide is called off and it grows out again.
    const wasClosing = this.closing
    if (this.hideTimer) clearTimeout(this.hideTimer)
    if (this.glideTimer) clearInterval(this.glideTimer)
    this.glideTimer = null
    this.moving = false
    this.hideTimer = null
    this.closing = false
    const to = hang ?? this.target()
    if (this.win && !this.win.isDestroyed()) {
      if (!this.win.isVisible() || wasClosing) this.grow(to, lift)
      this.win.focus()
      this.onChange(true)
      return
    }
    const start = lift ?? this.from()
    const win = this.make('companion', {
      ...start,
      frame: false,
      roundedCorners: true,
      transparent: false,
      backgroundColor: '#16171c',
      hasShadow: true,
      resizable: true,
      minWidth: MIN.w,
      minHeight: MIN.h,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      show: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      title: 'Watson',
    })
    this.win = win
    // The grow starts from a notch-sized rectangle: no minimum size until it's in place.
    win.setMinimumSize(1, 1)
    win.setAlwaysOnTop(true, 'floating')
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
    const remember = () => {
      if (this.closing || this.moving || win.isDestroyed() || !win.isVisible()) return
      // Moved or resized by hand: it's yours now (a side window), remembered there.
      if (this.hung) {
        this.hung = null
        this.onHung(false)
      }
      const b = win.getBounds()
      this.saved[String(screen.getDisplayMatching(b).id)] = b
      try {
        fs.writeFileSync(this.file, JSON.stringify(this.saved))
      } catch {
        /* best effort */
      }
    }
    win.on('moved', remember)
    win.on('resized', remember)
    win.on('closed', () => {
      if (this.win === win) this.win = null
      this.onChange(false)
    })
    win.once('ready-to-show', () => this.grow(to, lift))
    this.onChange(true)
  }

  private glideTimer: ReturnType<typeof setInterval> | null = null
  private moving = false
  private hung: Rectangle | null = null

  /** True while it hangs from the notch (opened from Watson's face and not moved by hand since). */
  get isHung(): boolean {
    return this.isOpen && Boolean(this.hung)
  }

  /** A hung panel glides to a new spot under the notch (the agent's panel opened or closed beside it). */
  rehang(to: Rectangle): void {
    if (!this.isHung) return
    this.hung = to
    this.glide(to, 300, easeGrow)
  }

  /** The window's frame from where it is to `to`, eased, ~120 steps a second (both size and place). */
  private glide(to: Rectangle, ms: number, ease: (t: number) => number, done?: () => void) {
    const win = this.win
    if (!win || win.isDestroyed()) return
    if (this.glideTimer) clearInterval(this.glideTimer)
    const reduce = process.platform === 'darwin' && systemPreferences.getAnimationSettings().prefersReducedMotion
    const from = win.getBounds()
    this.moving = true
    const end = () => {
      if (this.glideTimer) clearInterval(this.glideTimer)
      this.glideTimer = null
      this.moving = false
      if (!win.isDestroyed()) win.setBounds(to)
      done?.()
    }
    if (reduce || ms <= 0) return end()
    const t0 = performance.now()
    let last = ''
    this.glideTimer = setInterval(() => {
      if (win.isDestroyed()) return end()
      const t = Math.min(1, (performance.now() - t0) / ms)
      const k = ease(t)
      const r = {
        x: Math.round(from.x + (to.x - from.x) * k),
        y: Math.round(from.y + (to.y - from.y) * k),
        width: Math.max(1, Math.round(from.width + (to.width - from.width) * k)),
        height: Math.max(1, Math.round(from.height + (to.height - from.height) * k)),
      }
      const key = `${r.x},${r.y},${r.width},${r.height}`
      if (key !== last) {
        win.setBounds(r)
        last = key
      }
      if (t >= 1) end()
    }, 8)
  }

  /** It grows out of the notch (or lifts off the dashboard) to its place; the page plays its part of the motion. */
  private grow(to: Rectangle, lift?: Rectangle) {
    const win = this.win
    if (!win || win.isDestroyed()) return
    win.setMinimumSize(1, 1)
    win.setBounds(lift ?? this.from())
    win.webContents.send('companion:motion', lift ? 'lift' : 'grow')
    win.setOpacity(1)
    win.showInactive()
    // A lift waits a beat so the chat is seen to come off the dashboard before it travels.
    setTimeout(
      () =>
        this.glide(to, lift ? 520 : 460, lift ? easeLift : easeGrow, () => {
          if (win.isDestroyed()) return
          win.setMinimumSize(MIN.w, MIN.h)
          win.focus()
        }),
      lift ? 70 : 16,
    )
  }

  /** "Back to the notch": the words blur away, the window shrinks into the notch and hides; the panel shows there again. */
  back(): void {
    const win = this.win
    if (!win || win.isDestroyed() || !win.isVisible()) return this.onChange(false)
    if (this.closing) return
    this.closing = true
    win.setMinimumSize(1, 1)
    win.webContents.send('companion:motion', 'leave')
    this.hideTimer = setTimeout(() => {
      this.glide(this.from(), 380, easeBack, () => {
        this.hideTimer = setTimeout(() => {
          this.hideTimer = null
          if (!win.isDestroyed()) {
            win.setOpacity(0)
            win.hide()
            win.setOpacity(1)
            win.setMinimumSize(MIN.w, MIN.h)
          }
          this.closing = false
          this.onChange(false)
        }, 40)
      })
    }, 90)
  }

  destroy(): void {
    this.win?.destroy()
    this.win = null
  }
}
