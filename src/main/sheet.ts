// The side sheet: a tall card docked to the right edge of the screen the pill is on, for answers
// too long or too rich for the pill's panel (step-by-step math, tables, code, charts). It appears
// without taking focus and stays until closed. Its header drags it anywhere (dropped within ~40 px
// of the right edge it docks again; a double-click on the header docks it too); the last undocked
// spot is remembered per display. Once a docked sheet is closed, moving the pointer to the far
// right edge peeks a small tab; clicking it slides the last answer back. Only the card and the tab
// take clicks: the rest of its window lets them through.
import { app, BrowserWindow, ipcMain, screen, type Display } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import type { SheetItem, SheetState } from '@shared/types'
import { dockedBounds, dropDocks, floatingBounds, SHEET_WINDOW_W, type Place, type Rect } from '@shared/sheetPlace'

/** The last few answers, in memory (each is also a turn in history.json). */
const KEEP = 8
/** How close to the right edge counts as "at the edge", and how far away the tab goes again. */
const EDGE_PX = 2
const AWAY_PX = 70
/** The slide-out runs this long before the window is hidden. */
const HIDE_AFTER_MS = 480
/** A drag whose release was lost stops following the pointer after this long. */
const DRAG_MAX_MS = 30_000

type MakeWindow = (hash: string, opts: Electron.BrowserWindowConstructorOptions) => BrowserWindow
type Saved = { docked: boolean; places: Record<string, Place> }

export class SideSheet {
  private win: BrowserWindow | null = null
  private state: SheetState = { items: [], index: -1, open: false, peek: false, docked: true }
  private places: Record<string, Place> = {}
  private seq = 0
  private poll: NodeJS.Timeout | null = null
  private hideTimer: NodeJS.Timeout | null = null
  private awaySince = 0
  private drag: { cursor0: Electron.Point; win0: Rect; timer: NodeJS.Timeout; startedAt: number; lastX?: number; lastY?: number } | null = null

  constructor(
    private make: MakeWindow,
    /** The display the pill is on. */
    private display: () => Display,
  ) {
    try {
      const saved = JSON.parse(fs.readFileSync(this.file(), 'utf8')) as Saved
      this.state.docked = saved.docked !== false
      this.places = saved.places ?? {}
    } catch {
      /* first run: docked */
    }
  }

  /** IPC for the sheet's renderer (and the main panel's "opened on the right" card). */
  registerIpc() {
    ipcMain.handle('sheet:get', () => this.state)
    ipcMain.on('sheet:open', (_e, id: string) => this.reopen(String(id || '') || undefined))
    ipcMain.on('sheet:close', () => this.close())
    ipcMain.on('sheet:nav', (_e, delta: number) => this.nav(Number(delta) || 0))
    ipcMain.on('sheet:interactive', (_e, on: boolean) => {
      if (!this.drag) this.alive()?.setIgnoreMouseEvents(!on, { forward: true })
    })
    ipcMain.on('sheet:drag', (_e, phase: string) => (phase === 'end' ? this.endDrag() : this.startDrag()))
    ipcMain.on('sheet:dock', () => this.dock())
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
    this.endDrag(false)
    this.set({ open: false, peek: false })
    this.alive()?.setIgnoreMouseEvents(true, { forward: true })
    this.hideSoon()
    this.watchEdge()
  }

  nav(delta: number) {
    const index = Math.max(0, Math.min(this.state.items.length - 1, this.state.index + Math.sign(delta)))
    if (index !== this.state.index) this.set({ index })
  }

  /** Back on the right edge of the pill's display. */
  dock() {
    this.endDrag(false)
    if (this.state.docked) return
    this.set({ docked: true })
    this.save()
    this.place(true)
  }

  /** The display changed (pill moved, screens rearranged): keep the sheet where it belongs. */
  place(animate = false) {
    const win = this.alive()
    if (win && !this.drag) win.setBounds(this.bounds(), animate && process.platform === 'darwin')
  }

  destroy() {
    this.stopWatching()
    this.endDrag(false)
    this.win?.destroy()
    this.win = null
  }

  // ---- Dragging by the header ----

  private startDrag() {
    const win = this.alive()
    if (!win || !this.state.open) return
    this.endDrag(false)
    const cursor0 = screen.getCursorScreenPoint()
    let win0 = win.getBounds()
    if (this.state.docked) {
      // Leaving the edge: the card becomes a floating one under the pointer, as tall as a floating sheet.
      const d = screen.getDisplayNearestPoint(cursor0)
      const f = floatingBounds(d.workArea, undefined)
      win0 = { x: win0.x, y: Math.max(d.workArea.y, Math.min(cursor0.y - 30, d.workArea.y + d.workArea.height - f.height)), width: f.width, height: f.height }
      win.setBounds(win0)
      this.set({ docked: false })
    }
    win.setIgnoreMouseEvents(false)
    // A fine tick, moving only when the pointer moved: the card keeps up with it without lagging a frame.
    const timer = setInterval(() => this.followDrag(), 8)
    this.drag = { cursor0, win0, timer, startedAt: Date.now() }
  }

  private followDrag() {
    const win = this.alive()
    const d = this.drag
    if (!win || !d) return this.endDrag(false)
    if (Date.now() - d.startedAt > DRAG_MAX_MS) return this.endDrag()
    const p = screen.getCursorScreenPoint()
    const x = Math.round(d.win0.x + p.x - d.cursor0.x)
    const y = Math.round(d.win0.y + p.y - d.cursor0.y)
    if (x === d.lastX && y === d.lastY) return
    d.lastX = x
    d.lastY = y
    win.setBounds({ x, y, width: d.win0.width, height: d.win0.height })
  }

  /** Released: docks when dropped near the right edge, else remembers the spot for that display. */
  private endDrag(settle = true) {
    const d = this.drag
    if (!d) return
    clearInterval(d.timer)
    this.drag = null
    const win = this.alive()
    if (!win || !settle) return
    const b = win.getBounds()
    const display = screen.getDisplayMatching(b)
    const wa = display.workArea
    if (dropDocks(b, wa)) {
      this.set({ docked: true })
      this.save()
      win.setBounds(dockedBounds(this.display().workArea), process.platform === 'darwin')
      return
    }
    // Kept on screen: at least the header stays reachable.
    const x = Math.max(wa.x - b.width + 120, Math.min(b.x, wa.x + wa.width - 120))
    const y = Math.max(wa.y, Math.min(b.y, wa.y + wa.height - 80))
    if (x !== b.x || y !== b.y) win.setBounds({ ...b, x, y }, process.platform === 'darwin')
    this.places[String(display.id)] = { fx: (x - wa.x) / wa.width, fy: (y - wa.y) / wa.height }
    this.save()
  }

  // ---- State and window ----

  private file() {
    return path.join(app.getPath('userData'), 'sheet.json')
  }

  private save() {
    try {
      fs.writeFileSync(this.file(), JSON.stringify({ docked: this.state.docked, places: this.places } satisfies Saved))
    } catch {
      /* not worth bothering the user */
    }
  }

  private set(patch: Partial<SheetState>) {
    this.state = { ...this.state, ...patch }
    this.alive()?.webContents.send('sheet:state', this.state)
  }

  private alive(): BrowserWindow | null {
    return this.win && !this.win.isDestroyed() && !this.win.webContents.isDestroyed() ? this.win : null
  }

  /** Docked on the right edge of the pill's display, or where it was last left on that display. */
  private bounds(): Electron.Rectangle {
    const d = this.display()
    if (this.state.docked) return dockedBounds(d.workArea)
    const place = this.places[String(d.id)]
    return place ? floatingBounds(d.workArea, place) : dockedBounds(d.workArea)
  }

  private ensure(): BrowserWindow {
    const live = this.alive()
    if (live) return live
    const win = this.make('sheet', {
      ...this.bounds(),
      width: SHEET_WINDOW_W,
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
    // A peeking tab always sits on the right edge, wherever the sheet was left.
    win.setBounds(this.state.peek ? dockedBounds(this.display().workArea) : this.bounds())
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

  /** While a closed, docked sheet has something to bring back, the right edge is watched (10 times a second). */
  private watchEdge() {
    if (this.poll || !this.state.items.length || !this.state.docked) return
    this.poll = setInterval(() => this.tick(), 100)
  }

  private stopWatching() {
    if (this.poll) clearInterval(this.poll)
    this.poll = null
    this.awaySince = 0
  }

  private tick() {
    if (this.state.open || !this.state.items.length || !this.state.docked) return this.stopWatching()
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
