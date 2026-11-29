// The menu bar icon's popover: a small rounded panel under the icon (like Control Center or
// Gemini's menu bar window). A non-activating panel, so typing in it doesn't bring Watson's app
// forward, and the app you were in stays active. It closes on blur, Esc, or a second click.
import { app, nativeImage, screen, type BrowserWindow, type NativeImage, type Rectangle } from 'electron'
import path from 'node:path'
import { trayIconFile, type TrayIconState, type TrayInfo } from '@shared/tray'

export const POPOVER_W = 320
const GAP = 6
const MARGIN = 8

/** Where the menu bar PNGs are: next to the app's resources when packaged, in the repo otherwise. */
function iconDir(): string {
  return app.isPackaged ? path.join(process.resourcesPath, 'tray') : path.join(app.getAppPath(), 'resources/tray')
}

const icons = new Map<TrayIconState, NativeImage>()

/** The template image for a state (@2x is picked up by name). Empty if the files are missing. */
export function trayImage(state: TrayIconState): NativeImage {
  let img = icons.get(state)
  if (!img) {
    img = nativeImage.createFromPath(path.join(iconDir(), `${trayIconFile(state)}.png`))
    if (img.isEmpty() && state !== 'idle') img = trayImage('idle')
    img.setTemplateImage(true)
    icons.set(state, img)
  }
  return img
}

type MakeWindow = (hash: string, opts: Electron.BrowserWindowConstructorOptions) => BrowserWindow

export class TrayPopover {
  win: BrowserWindow | null = null
  private hiddenAt = 0
  private shown = 0
  private height = 360
  private anchor: Rectangle | null = null

  /**
   * `solid`: no native material (tests, or not macOS): the page draws its own rounded background,
   * so screenshots show what the user sees.
   */
  constructor(
    private make: MakeWindow,
    private solid: boolean,
    private info: () => Omit<TrayInfo, 'shown'>,
  ) {}

  private live(): BrowserWindow | null {
    return this.win && !this.win.isDestroyed() && !this.win.webContents.isDestroyed() ? this.win : null
  }

  isOpen(): boolean {
    return Boolean(this.live()?.isVisible())
  }

  private create(): BrowserWindow {
    const win = this.make(this.solid ? 'tray=solid' : 'tray', {
      width: POPOVER_W,
      height: this.height,
      frame: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      type: 'panel',
      show: false,
      backgroundColor: '#00000000',
      ...(this.solid
        ? { transparent: true, hasShadow: false }
        : { vibrancy: 'popover' as const, visualEffectState: 'active' as const, roundedCorners: true, hasShadow: true }),
    })
    win.setAlwaysOnTop(true, 'pop-up-menu')
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
    // Clicking anywhere else closes it, like a menu.
    win.on('blur', () => this.hide())
    win.on('closed', () => {
      this.win = null
    })
    this.win = win
    return win
  }

  /** The tray icon's click: open under it, or close if it's open. */
  toggle(anchor?: Rectangle) {
    if (this.isOpen()) return this.hide()
    // The click that blurred (and so closed) the popover is the same click on the icon: stay closed.
    if (Date.now() - this.hiddenAt < 300) return
    this.show(anchor)
  }

  show(anchor?: Rectangle) {
    this.anchor = anchor ?? null
    const win = this.live() ?? this.create()
    win.setBounds(this.bounds())
    this.shown++
    this.sendInfo()
    const reveal = () => {
      const w = this.live()
      if (!w) return
      // A hidden window comes back showing its last frame (the popover as it was when it closed) for
      // a moment before the page restarts its entrance: shown see-through until the page has drawn
      // the first frame of the entrance, so it opens with no flash of the old content.
      w.setOpacity(0)
      w.show()
      w.focus()
      setTimeout(() => this.live()?.setOpacity(1), 34)
    }
    if (win.webContents.isLoading()) win.webContents.once('did-finish-load', () => setTimeout(reveal, 30))
    else reveal()
  }

  hide() {
    const win = this.live()
    if (!win || !win.isVisible()) return
    this.hiddenAt = Date.now()
    win.hide()
  }

  /** The page measured itself. */
  resize(height: number) {
    const h = Math.round(Math.max(120, Math.min(640, height)))
    if (h === this.height) return
    this.height = h
    const win = this.live()
    if (win) win.setBounds(this.bounds())
  }

  send(channel: string, payload: unknown) {
    const win = this.live()
    if (win) win.webContents.send(channel, payload)
  }

  sendInfo() {
    this.send('tray:info', this.currentInfo())
  }

  currentInfo(): TrayInfo {
    return { ...this.info(), shown: this.shown }
  }

  /** Centred under the icon and kept on its screen; top right of the main screen without one. */
  private bounds(): Rectangle {
    const a = this.anchor
    const display = a ? screen.getDisplayNearestPoint({ x: a.x + a.width / 2, y: a.y }) : screen.getPrimaryDisplay()
    const wa = display.workArea
    const x = a ? a.x + a.width / 2 - POPOVER_W / 2 : wa.x + wa.width - POPOVER_W - 12
    const y = a ? Math.max(wa.y, a.y + a.height) + GAP : wa.y + GAP
    return {
      x: Math.round(Math.max(wa.x + MARGIN, Math.min(wa.x + wa.width - POPOVER_W - MARGIN, x))),
      y: Math.round(y),
      width: POPOVER_W,
      height: this.height,
    }
  }
}
