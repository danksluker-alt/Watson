// Watson on the side ("companion"): the panel popped out of the notch or pill into a window of its own, for reading a
// page, a problem or an article beside Watson's answers (graphs, formulas, cards) and asking more. A real window: drag
// it by its header anywhere (another monitor too), resize it from any edge, it floats above other apps. It grows out of
// the notch when it opens and flies back into it on "Back to the notch". Where it was is remembered per display.
import { BrowserWindow, screen, type Rectangle } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'

type MakeWindow = (hash: string, opts: Electron.BrowserWindowConstructorOptions) => BrowserWindow
type Saved = Record<string, Rectangle>

const MIN = { w: 340, h: 360 }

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

  open(): void {
    // Popped out again while flying back: the pending hide is called off and it grows out again.
    const wasClosing = this.closing
    if (this.hideTimer) clearTimeout(this.hideTimer)
    this.hideTimer = null
    this.closing = false
    const to = this.target()
    if (this.win && !this.win.isDestroyed()) {
      if (!this.win.isVisible() || wasClosing) this.grow(to)
      this.win.focus()
      this.onChange(true)
      return
    }
    const start = this.from()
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
    win.setAlwaysOnTop(true, 'floating')
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
    const remember = () => {
      if (this.closing || win.isDestroyed() || !win.isVisible()) return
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
    win.once('ready-to-show', () => this.grow(to))
    this.onChange(true)
  }

  /** It grows out of the notch to its place (macOS animates the frame). */
  private grow(to: Rectangle) {
    const win = this.win
    if (!win || win.isDestroyed()) return
    win.setBounds(this.from())
    win.setOpacity(0)
    win.showInactive()
    win.setOpacity(1)
    setTimeout(() => !win.isDestroyed() && win.setBounds(to, true), 16)
    setTimeout(() => !win.isDestroyed() && win.focus(), 320)
  }

  /** "Back to the notch": it flies back into the notch, then hides; the panel shows there again. */
  back(): void {
    const win = this.win
    if (!win || win.isDestroyed() || !win.isVisible()) return this.onChange(false)
    this.closing = true
    win.setBounds(this.from(), true)
    this.hideTimer = setTimeout(() => {
      this.hideTimer = null
      if (!win.isDestroyed()) win.hide()
      this.closing = false
      this.onChange(false)
    }, 300)
  }

  destroy(): void {
    this.win?.destroy()
    this.win = null
  }
}
