// The side sheet: a tall card docked to the right edge of the screen the pill is on, for answers
// too long or too rich for the pill's panel (step-by-step math, tables, code, charts). It appears
// without taking focus and stays until closed. Once closed, moving the pointer to the far right
// edge peeks a small tab; clicking it slides the last answer back. Only the card and the tab take
// clicks: the rest of its window lets them through.
import { BrowserWindow, ipcMain, screen, type Display } from 'electron'
import type { SheetItem, SheetState } from '@shared/types'

/** The window: the card (about 420 px) plus room for its shadow; the renderer adds the margins. */
const WIDTH = 452
/** The last few answers, in memory (each is also a turn in history.json). */
const KEEP = 8
/** How close to the right edge counts as "at the edge", and how far away the tab goes again. */
const EDGE_PX = 2
const AWAY_PX = 70
/** The slide-out runs this long before the window is hidden. */
const HIDE_AFTER_MS = 480

type MakeWindow = (hash: string, opts: Electron.BrowserWindowConstructorOptions) => BrowserWindow

export class SideSheet {
  private win: BrowserWindow | null = null
  private state: SheetState = { items: [], index: -1, open: false, peek: false }
  private seq = 0
  private poll: NodeJS.Timeout | null = null
  private hideTimer: NodeJS.Timeout | null = null
  private awaySince = 0

  constructor(
    private make: MakeWindow,
    /** The display the pill is on. */
    private display: () => Display,
  ) {}

  /** IPC for the sheet's renderer (and the main panel's "opened on the right" card). */
  registerIpc() {
    ipcMain.handle('sheet:get', () => this.state)
    ipcMain.on('sheet:open', (_e, id: string) => this.reopen(String(id || '') || undefined))
    ipcMain.on('sheet:close', () => this.close())
    ipcMain.on('sheet:nav', (_e, delta: number) => this.nav(Number(delta) || 0))
    ipcMain.on('sheet:interactive', (_e, on: boolean) => this.alive()?.setIgnoreMouseEvents(!on, { forward: true }))
  }

  get snapshot(): SheetState {
    return this.state
  }

  /** Shows a new answer in the sheet, sliding it in. Returns its id (for the panel's card). */
  show(item: Omit<SheetItem, 'id' | 'at'>): string {
    const id = `sheet${Date.now().toString(36)}${++this.seq}`
    const items = [...this.state.items, { ...item, id, at: Date.now() }].slice(-KEEP)
    this.set({ items, index: items.length - 1, open: true, peek: false })
    this.present()
    return id
  }

  /** Slides an earlier answer (or the last one shown) back in. */
  reopen(id?: string) {
    if (!this.state.items.length) return
    const i = id ? this.state.items.findIndex((x) => x.id === id) : -1
    this.set({ index: i >= 0 ? i : this.state.index >= 0 ? this.state.index : this.state.items.length - 1, open: true, peek: false })
    this.present()
  }

  close() {
    if (!this.state.open && !this.state.peek) return
    this.set({ open: false, peek: false })
    this.alive()?.setIgnoreMouseEvents(true, { forward: true })
    this.hideSoon()
    this.watchEdge()
  }

  nav(delta: number) {
    const index = Math.max(0, Math.min(this.state.items.length - 1, this.state.index + Math.sign(delta)))
    if (index !== this.state.index) this.set({ index })
  }

  /** The display changed (pill moved, screens rearranged): keep the sheet on the right edge. */
  place() {
    const win = this.alive()
    if (win) win.setBounds(this.bounds())
  }

  destroy() {
    this.stopWatching()
    this.win?.destroy()
    this.win = null
  }

  private set(patch: Partial<SheetState>) {
    this.state = { ...this.state, ...patch }
    this.alive()?.webContents.send('sheet:state', this.state)
  }

  private alive(): BrowserWindow | null {
    return this.win && !this.win.isDestroyed() && !this.win.webContents.isDestroyed() ? this.win : null
  }

  private bounds(): Electron.Rectangle {
    const wa = this.display().workArea
    return { x: wa.x + wa.width - WIDTH, y: wa.y, width: WIDTH, height: wa.height }
  }

  private ensure(): BrowserWindow {
    const live = this.alive()
    if (live) return live
    const win = this.make('sheet', {
      ...this.bounds(),
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      type: 'panel',
      show: false,
    })
    // Above other apps' windows, below the pill.
    win.setAlwaysOnTop(true, 'floating')
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
    win.setIgnoreMouseEvents(true, { forward: true })
    win.webContents.on('did-finish-load', () => this.set({}))
    win.on('closed', () => {
      if (this.win === win) this.win = null
    })
    this.win = win
    return win
  }

  /** Shows the window without taking focus from the user's app. */
  private present() {
    if (this.hideTimer) clearTimeout(this.hideTimer)
    this.hideTimer = null
    const win = this.ensure()
    win.setBounds(this.bounds())
    if (!win.isVisible()) win.showInactive()
    if (this.state.open) this.stopWatching()
  }

  private hideSoon() {
    if (this.hideTimer) clearTimeout(this.hideTimer)
    this.hideTimer = setTimeout(() => {
      this.hideTimer = null
      if (!this.state.open && !this.state.peek) this.alive()?.hide()
    }, HIDE_AFTER_MS)
  }

  /** While a closed sheet has something to bring back, the right edge is watched (10 times a second). */
  private watchEdge() {
    if (this.poll || !this.state.items.length) return
    this.poll = setInterval(() => this.tick(), 100)
  }

  private stopWatching() {
    if (this.poll) clearInterval(this.poll)
    this.poll = null
    this.awaySince = 0
  }

  private tick() {
    if (this.state.open || !this.state.items.length) return this.stopWatching()
    const p = screen.getCursorScreenPoint()
    const d = this.display()
    const right = d.bounds.x + d.bounds.width
    const wa = d.workArea
    const inRow = p.y >= wa.y && p.y <= wa.y + wa.height && p.x >= d.bounds.x && p.x <= right
    if (!this.state.peek) {
      if (inRow && p.x >= right - EDGE_PX - 1) {
        this.awaySince = 0
        this.set({ peek: true })
        this.present()
      }
      return
    }
    if (inRow && p.x >= right - AWAY_PX) {
      this.awaySince = 0
      return
    }
    if (!this.awaySince) this.awaySince = Date.now()
    else if (Date.now() - this.awaySince > 600) {
      this.awaySince = 0
      this.set({ peek: false })
      this.alive()?.setIgnoreMouseEvents(true, { forward: true })
      this.hideSoon()
    }
  }
}
