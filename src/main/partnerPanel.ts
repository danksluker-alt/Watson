// The personal agent's panel (setting `partnerAgent`): the agent's real web app (claude.ai, chatgpt.com, grok.com,
// muse.ai) in a phone-sized window hanging from the notch. At that width the sites use their phone layout, so it looks
// like the agent's phone app because it is the same product. Its own private partition per agent (stays signed in);
// Watson never reads its cookies, passwords or pages, except two things the user asks for with a button: putting text
// into the agent's message box (never pressing Send) and reading the text the user selected there.
// Loaded only while used: hidden for IDLE_MS = the page is dropped (the sign-in stays in the partition).
import { BrowserWindow, WebContentsView, ipcMain, session, shell, systemPreferences, type Rectangle } from 'electron'
import path from 'node:path'
import { partnerOf, staysInPanel, type Partner } from '../shared/partner'

type MakeWindow = (hash: string, opts: Electron.BrowserWindowConstructorOptions) => BrowserWindow

/** The page's own bar (logo, name, buttons) above the web app. */
export const HEAD = 46
const IDLE_MS = 10 * 60_000
const easeGrow = (t: number) => 1 - Math.pow(1 - t, 4)
const easeBack = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - Math.pow(-2 * t + 2, 3) / 2)

const ready = new Set<string>()
function partition(p: Partner): string {
  const name = `persist:partner-${p.id}`
  if (ready.has(name)) return name
  const s = session.fromPartition(name)
  // Nothing beyond a web page: no camera, mic, location, notifications or downloads (the agent's phone app has its own).
  // Notifications are allowed only because the page's preload (preload/partner.ts) turns them into Watson's island notes.
  s.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'clipboard-sanitized-write' || perm === 'notifications'))
  s.setPermissionCheckHandler((_wc, perm) => perm === 'clipboard-sanitized-write' || perm === 'notifications')
  s.on('will-download', (e) => e.preventDefault())
  ready.add(name)
  return name
}

/** Finds the agent's message box (the biggest visible text area or editable box, lowest on the page) and focuses it. */
const FOCUS_BOX = `(() => {
  const all = [...document.querySelectorAll('textarea, [contenteditable="true"], [role="textbox"]')]
  const seen = all.filter((el) => { const r = el.getBoundingClientRect(); return r.width > 120 && r.height > 14 && getComputedStyle(el).visibility !== 'hidden' && !el.closest('[aria-hidden="true"]') && !/search|email|password|name/i.test(el.getAttribute('aria-label') || el.getAttribute('placeholder') || '') })
  seen.sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom)
  const box = seen[0]
  if (!box) return false
  box.focus()
  return true
})()`

/** An agent still at work: its own Stop button shows (claude.ai, chatgpt.com, grok.com all show one while answering). */
const BUSY = `!!document.querySelector('button[aria-label*="stop" i], button[data-testid*="stop" i], [aria-label="Stop generating" i]')`

/** What an agent told you while its panel was closed. */
export type PartnerNote = { kind: 'answered' | 'note' | 'unread'; title?: string; body?: string }

type Page = { view: WebContentsView; idle: ReturnType<typeof setTimeout> | null; watch: ReturnType<typeof setInterval> | null; busy: boolean; unread: number }

export class PartnerPanel {
  private win: BrowserWindow | null = null
  /** One page per agent (up to three), each kept a while after its panel closes so its answers can still come in. */
  private pages = new Map<string, Page>()
  private shownId: string | null = null
  /** Open (or opening) as far as the user is concerned: set on open, cleared the moment it starts folding away. */
  private opened = false
  private noteHandler: ((id: string, note: PartnerNote) => void) | null = null
  private glideTimer: ReturnType<typeof setInterval> | null = null
  private closing = false

  constructor(
    private make: MakeWindow,
    /** Which agent (settings). */
    private current: () => Partner | null,
    /** The notch's rectangle on screen (it grows out of it and folds back into it). */
    private anchor: () => Rectangle | null,
    private onChange: (open: boolean) => void,
    /** Test seam: another address for the web app (a local page). */
    private urlFor: (p: Partner) => string = (p) => p.url,
  ) {}

  get isOpen(): boolean {
    return Boolean(this.win && !this.win.isDestroyed() && this.win.isVisible() && !this.closing)
  }

  private get view(): WebContentsView | null {
    return (this.shownId && this.pages.get(this.shownId)?.view) || null
  }

  get contents(): Electron.WebContents | null {
    return this.view && !this.view.webContents.isDestroyed() ? this.view.webContents : null
  }

  /** One agent's page, shown or kept in the background (test seam). */
  contentsOf(id: string): Electron.WebContents | null {
    const wc = this.pages.get(id)?.view.webContents
    return wc && !wc.isDestroyed() ? wc : null
  }

  /** Which agent's page shows in the panel now. */
  get shown(): string | null {
    return this.shownId
  }

  /** Agents whose page is alive (shown or kept in the background). */
  get alive(): string[] {
    return [...this.pages.keys()]
  }

  /** Notes from agents whose panel is closed: an answer finished, the page's own notification, unread messages. */
  onNote(fn: (id: string, note: PartnerNote) => void): void {
    this.noteHandler = fn
    ipcMain.removeAllListeners('partner:note')
    ipcMain.on('partner:note', (e, title: unknown, body: unknown) => {
      const id = [...this.pages].find(([, pg]) => !pg.view.webContents.isDestroyed() && pg.view.webContents.id === e.sender.id)?.[0]
      if (!id) return
      // While you're looking at that agent, its own page already shows it.
      if (this.looking(id) && this.win?.isFocused()) return
      this.noteHandler?.(id, { kind: 'note', title: String(title ?? '').slice(0, 140), body: String(body ?? '').slice(0, 280) })
    })
  }

  send(channel: string, data: unknown): void {
    if (this.win && !this.win.isDestroyed()) this.win.webContents.send(channel, data)
  }

  private from(): Rectangle {
    return this.anchor() ?? { x: 640, y: 0, width: 160, height: 32 }
  }

  /** Opens (or re-places) the panel at `to`, growing out of the notch the first time. */
  open(to: Rectangle): void {
    const p = this.current()
    if (!p) return
    this.opened = true
    const wasClosing = this.closing
    this.closing = false
    if (!this.win || this.win.isDestroyed()) {
      const win = this.make('partner', {
        ...this.from(),
        frame: false,
        roundedCorners: true,
        transparent: false,
        backgroundColor: '#0d0d10',
        hasShadow: true,
        resizable: false,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        show: false,
        alwaysOnTop: true,
        skipTaskbar: true,
        title: p.name,
      })
      this.win = win
      win.setAlwaysOnTop(true, 'floating')
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
      win.on('resize', () => this.fit())
      win.on('closed', () => {
        if (this.win === win) {
          this.win = null
          for (const id of [...this.pages.keys()]) this.drop(id, false)
          this.shownId = null
        }
        this.onChange(false)
      })
      win.once('ready-to-show', () => this.grow(to))
    } else if (!this.win.isVisible() || wasClosing) {
      this.grow(to)
    } else {
      this.glide(to, 300, easeGrow)
    }
    this.ensureView(p)
    this.onChange(true)
  }

  /** The web app, made once per agent (switching agents = a new page in that agent's own partition). */
  private ensureView(p: Partner) {
    const win = this.win
    if (!win || win.isDestroyed()) return
    // Its page is already alive (kept from earlier): bring it to the front, the others step back.
    const had = this.pages.get(p.id)
    this.shownId = p.id
    for (const [id, pg] of this.pages) {
      pg.view.setVisible(id === p.id)
      this.watch(id)
    }
    if (had) {
      had.unread = 0
      this.fit()
      return
    }
    const view = new WebContentsView({ webPreferences: { partition: partition(p), sandbox: true, contextIsolation: true, preload: path.join(__dirname, '../preload/partner.js') } })
    view.setBorderRadius?.(14)
    this.pages.set(p.id, { view, idle: null, watch: null, busy: false, unread: 0 })
    win.contentView.addChildView(view)
    const wc = view.webContents
    // Unread messages some sites count in their title ("(2) Grok"): a rise while you're elsewhere is a note.
    wc.on('page-title-updated', (_e, title) => {
      const pg = this.pages.get(p.id)
      const n = Number(/^\((\d+)\)/.exec(title)?.[1] ?? 0)
      if (!pg) return
      if (n > pg.unread && !this.looking(p.id)) this.noteHandler?.(p.id, { kind: 'unread', title: `${n} new` })
      pg.unread = n
    })
    // Its own sites and sign-in pages open inside; anything else (a link in an answer) opens in your browser.
    wc.setWindowOpenHandler(({ url }) => {
      if (staysInPanel(p, url)) return { action: 'allow', overrideBrowserWindowOptions: { width: 480, height: 680, alwaysOnTop: true, webPreferences: { partition: partition(p), sandbox: true } } }
      if (/^https?:/.test(url)) void shell.openExternal(url)
      return { action: 'deny' }
    })
    wc.on('will-navigate', (e, url) => {
      if (staysInPanel(p, url) || url.startsWith(this.urlFor(p))) return
      e.preventDefault()
      if (/^https?:/.test(url)) void shell.openExternal(url)
    })
    const state = (loading: boolean) => this.shownId === p.id && this.send('partner:page', { loading, canBack: wc.navigationHistory.canGoBack() })
    wc.on('did-start-loading', () => {
      if (this.shownId === p.id) view.setVisible(true)
      state(true)
    })
    wc.on('did-stop-loading', () => state(false))
    // A page that didn't load: the bar's own "Try again" shows instead of a blank web page.
    wc.on('did-fail-load', (_e, code, _desc, _url, main) => {
      if (!main || code === -3 || this.shownId !== p.id) return
      view.setVisible(false)
      this.send('partner:page', { loading: false, failed: true })
    })
    this.fit()
    void wc.loadURL(this.urlFor(p)).catch(() => this.send('partner:page', { loading: false, failed: true }))
  }

  private fit() {
    const win = this.win
    if (!win || win.isDestroyed()) return
    const [w, h] = win.getContentSize()
    for (const pg of this.pages.values()) pg.view.setBounds({ x: 0, y: HEAD, width: w, height: Math.max(0, h - HEAD) })
  }

  /** You're looking at this agent's page right now (its panel open and in front). */
  private looking(id: string): boolean {
    return this.opened && this.shownId === id
  }

  /**
   * A page you're not looking at is watched lightly (every 2 s, only whether its Stop button shows): an answer that
   * finishes while the panel is closed or another agent shows becomes a note on the island. A page you're looking at
   * isn't watched, and a hidden one is dropped after IDLE_MS.
   */
  private watch(id: string) {
    const pg = this.pages.get(id)
    if (!pg) return
    const looking = this.looking(id)
    if (looking) {
      if (pg.watch) clearInterval(pg.watch)
      if (pg.idle) clearTimeout(pg.idle)
      pg.watch = null
      pg.idle = null
      return
    }
    if (!pg.idle) this.dropLater(id)
    if (pg.watch) return
    pg.watch = setInterval(() => {
      const wc = pg.view.webContents
      if (wc.isDestroyed()) return
      void wc.executeJavaScript(BUSY, true).then((busy: unknown) => {
        const was = pg.busy
        pg.busy = busy === true
        // It finished: the idle clock starts over so the answer is still there when you open it.
        if (was && !pg.busy && !this.looking(id)) {
          this.dropLater(id)
          this.noteHandler?.(id, { kind: 'answered' })
        }
      }, () => {})
    }, 2000)
  }

  /** The idle clock: a page whose agent is still working (Duet can browse for half an hour) is never dropped. */
  private dropLater(id: string) {
    const pg = this.pages.get(id)
    if (!pg) return
    if (pg.idle) clearTimeout(pg.idle)
    pg.idle = setTimeout(() => {
      pg.idle = null
      if (pg.busy && this.pages.get(id) === pg) this.dropLater(id)
      else this.drop(id)
    }, IDLE_MS)
  }

  /** Frees one agent's page (the sign-in stays in its partition). */
  private drop(id: string, removeFromWindow = true) {
    const pg = this.pages.get(id)
    if (!pg) return
    if (pg.watch) clearInterval(pg.watch)
    if (pg.idle) clearTimeout(pg.idle)
    this.pages.delete(id)
    if (removeFromWindow && this.win && !this.win.isDestroyed()) this.win.contentView.removeChildView(pg.view)
    if (!pg.view.webContents.isDestroyed()) pg.view.webContents.close()
    if (this.shownId === id) this.shownId = null
    // Nothing left and nothing showing: the window goes too (an 8 GB Mac).
    if (!this.pages.size && !this.isOpen && this.win && !this.win.isDestroyed()) {
      this.win.destroy()
      this.win = null
    }
  }

  /** Agents that are no longer chosen lose their page at once. */
  keepOnly(ids: string[]): void {
    for (const id of [...this.pages.keys()]) if (!ids.includes(id)) this.drop(id)
  }

  private glide(to: Rectangle, ms: number, ease: (t: number) => number, done?: () => void) {
    const win = this.win
    if (!win || win.isDestroyed()) return
    if (this.glideTimer) clearInterval(this.glideTimer)
    const reduce = process.platform === 'darwin' && systemPreferences.getAnimationSettings().prefersReducedMotion
    const from = win.getBounds()
    const end = () => {
      if (this.glideTimer) clearInterval(this.glideTimer)
      this.glideTimer = null
      if (!win.isDestroyed()) {
        win.setResizable(true)
        win.setBounds(to)
        win.setResizable(false)
        this.fit()
      }
      done?.()
    }
    if (reduce || ms <= 0) return end()
    win.setResizable(true)
    const t0 = performance.now()
    this.glideTimer = setInterval(() => {
      if (win.isDestroyed()) return end()
      const t = Math.min(1, (performance.now() - t0) / ms)
      const k = ease(t)
      win.setBounds({
        x: Math.round(from.x + (to.x - from.x) * k),
        y: Math.round(from.y + (to.y - from.y) * k),
        width: Math.max(1, Math.round(from.width + (to.width - from.width) * k)),
        height: Math.max(1, Math.round(from.height + (to.height - from.height) * k)),
      })
      if (t >= 1) end()
    }, 8)
  }

  private grow(to: Rectangle) {
    const win = this.win
    if (!win || win.isDestroyed()) return
    win.setResizable(true)
    win.setBounds(this.from())
    win.setResizable(false)
    this.send('partner:motion', 'grow')
    win.showInactive()
    setTimeout(() => this.glide(to, 460, easeGrow, () => !win.isDestroyed() && win.focus()), 16)
  }

  /** Folds back into the notch and hides; the page is dropped after a while unused. */
  close(): void {
    const win = this.win
    if (!win || win.isDestroyed() || !win.isVisible()) {
      this.opened = false
      return this.onChange(false)
    }
    if (this.closing) return
    this.closing = true
    this.opened = false
    this.send('partner:motion', 'leave')
    // Closed as far as the notch is concerned at once (its ring goes, Watson's chat moves back to the centre).
    this.onChange(false)
    setTimeout(() => {
      this.glide(this.from(), 360, easeBack, () => {
        if (!win.isDestroyed()) win.hide()
        this.closing = false
        // Every page now runs on its own idle clock, watched for answers that finish meanwhile.
        for (const id of this.pages.keys()) this.watch(id)
      })
    }, 80)
  }

  /** Frees the page's memory (an 8 GB Mac): the window goes; the sign-in stays in the agent's partition. */
  unload(): void {
    if (this.isOpen) return
    for (const id of [...this.pages.keys()]) this.drop(id)
    this.win?.destroy()
    this.win = null
  }

  /** The agent changed in Settings: an open panel switches to it, a hidden one is dropped. */
  switched(): void {
    const p = this.current()
    if (!p) return this.isOpen ? this.close() : this.unload()
    if (this.isOpen) {
      this.ensureView(p)
      this.send('partner:agent', p.id)
    }
  }

  reload(): void {
    this.contents?.reload()
  }

  back(): void {
    const wc = this.contents
    if (wc?.navigationHistory.canGoBack()) wc.navigationHistory.goBack()
  }

  /** The address now showing (for "Open in browser"), only if it's still the agent's own site. */
  pageUrl(): string | null {
    const p = this.current()
    const url = this.contents?.getURL()
    return p && url && staysInPanel(p, url) ? url : p?.url ?? null
  }

  /**
   * Puts text into the agent's message box. Never presses Send: the user reads it there and sends it themselves.
   * Waits for the page to load (first open). False = no box found (signed out, or a page without one).
   */
  async fill(text: string): Promise<boolean> {
    const wc = this.contents
    if (!wc || !text) return false
    if (wc.isLoading()) await new Promise<void>((r) => { const t = setTimeout(r, 15_000); wc.once('did-stop-loading', () => { clearTimeout(t); r() }) })
    for (let i = 0; i < 6; i++) {
      const found = await wc.executeJavaScript(FOCUS_BOX, true).catch(() => false)
      if (found === true) {
        this.win?.focus()
        wc.focus()
        await wc.insertText(text)
        // The bar says where it went: typed in, waiting for the user's Send.
        this.send('partner:motion', 'typed')
        return true
      }
      await new Promise((r) => setTimeout(r, 500))
    }
    return false
  }

  /** The text the user selected in the agent's page (for "Ask Watson about this"); nothing else is read. */
  async selection(): Promise<string> {
    const wc = this.contents
    if (!wc) return ''
    const t = await wc.executeJavaScript('String(window.getSelection() || "")', true).catch(() => '')
    return typeof t === 'string' ? t.trim().slice(0, 8000) : ''
  }

  destroy(): void {
    for (const id of [...this.pages.keys()]) this.drop(id, false)
    this.win?.destroy()
    this.win = null
  }
}

export { partnerOf }
