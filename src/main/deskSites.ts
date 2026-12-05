// The AI's real website inside its computer on the AI agents page: a WebContentsView laid over the dashboard where the
// page draws the computer's screen (the page reports that rectangle). One page per site, kept a few minutes after the
// computer closes so reopening is instant; each in its own private partition (a personal agent's own when it's the
// same site, so you sign in once). Watson never reads these pages, their cookies or what you type there.
import { WebContentsView, shell, type BrowserWindow, type Rectangle } from 'electron'
import { staysOnDesk, zoomFor, type DeskSite } from '../shared/deskSite'
import { deskContents, sitePartition } from './partnerPanel'

const KEEP_MS = 5 * 60_000

type Page = {
  view: WebContentsView
  site: DeskSite
  drop: ReturnType<typeof setTimeout> | null
  loaded: boolean
  failed: boolean
}
export type DeskPageState = {
  desk: string
  loading: boolean
  failed?: boolean
  canBack?: boolean
  shown: boolean
}

export class DeskSites {
  private pages = new Map<string, Page>()
  private shownKey: string | null = null
  private host: BrowserWindow | null = null
  private desk: string | null = null

  constructor(
    private send: (channel: string, data: unknown) => void,
    /** Test seam: another address for every site (a local page). */
    private urlFor: (site: DeskSite) => string = (site) => site.url,
  ) {}

  private key = (site: DeskSite) => `${site.partition}|${site.url}`

  /** The window the views are in now (the dashboard or an AI's own computer window). */
  get hostWindow(): BrowserWindow | null {
    return this.host
  }

  /** Shows the desk's site over `rect` (window content coordinates) in `win`. */
  show(win: BrowserWindow, desk: string, site: DeskSite, rect: Rectangle): void {
    if (win.isDestroyed()) return
    const key = this.key(site)
    if (this.host && this.host !== win) this.dropAll()
    this.host = win
    this.desk = desk
    for (const [k, pg] of this.pages) if (k !== key) this.park(k, pg)
    this.shownKey = key
    let pg = this.pages.get(key)
    if (!pg) pg = this.make(win, key, site)
    if (pg.drop) clearTimeout(pg.drop)
    pg.drop = null
    pg.view.setBounds(rect)
    this.zoom(pg)
    pg.view.setVisible(pg.loaded && !pg.failed)
    this.state()
  }

  /** The computer moved or was resized. */
  place(rect: Rectangle): void {
    const pg = this.shownKey ? this.pages.get(this.shownKey) : undefined
    if (pg && !pg.view.webContents.isDestroyed()) {
      pg.view.setBounds(rect)
      this.zoom(pg)
    }
  }

  /** The computer closed (or something covers it): the page steps back and is dropped after KEEP_MS. */
  hide(): void {
    const key = this.shownKey
    this.shownKey = null
    this.desk = null
    const pg = key ? this.pages.get(key) : undefined
    if (key && pg) this.park(key, pg)
  }

  back(): void {
    const wc = this.current()
    if (wc?.navigationHistory.canGoBack()) wc.navigationHistory.goBack()
  }

  reload(): void {
    const pg = this.shownKey ? this.pages.get(this.shownKey) : undefined
    if (!pg) return
    pg.failed = false
    void pg.view.webContents.loadURL(this.urlFor(pg.site)).catch(() => {})
  }

  /** The window went away: every page goes with it. */
  dropAll(): void {
    for (const k of [...this.pages.keys()]) this.drop(k)
    this.shownKey = null
    this.host = null
  }

  /** Test seam: the shown page. */
  current(): Electron.WebContents | null {
    const wc = this.shownKey ? this.pages.get(this.shownKey)?.view.webContents : undefined
    return wc && !wc.isDestroyed() ? wc : null
  }

  get shownDesk(): string | null {
    return this.shownKey ? this.desk : null
  }

  private zoom(pg: Page) {
    const wc = pg.view.webContents
    if (!wc.isDestroyed()) wc.setZoomFactor(zoomFor(pg.view.getBounds().width))
  }

  private park(key: string, pg: Page) {
    if (!pg.view.webContents.isDestroyed()) pg.view.setVisible(false)
    if (pg.drop) clearTimeout(pg.drop)
    pg.drop = setTimeout(() => this.drop(key), KEEP_MS)
  }

  private drop(key: string) {
    const pg = this.pages.get(key)
    if (!pg) return
    if (pg.drop) clearTimeout(pg.drop)
    this.pages.delete(key)
    if (this.shownKey === key) this.shownKey = null
    const wc = pg.view.webContents
    if (!wc.isDestroyed()) {
      deskContents.delete(wc.id)
      wc.close()
    }
    if (this.host && !this.host.isDestroyed()) this.host.contentView.removeChildView(pg.view)
  }

  private state() {
    const pg = this.shownKey ? this.pages.get(this.shownKey) : undefined
    if (!pg || !this.desk) return
    const wc = pg.view.webContents
    if (wc.isDestroyed()) return
    const s: DeskPageState = {
      desk: this.desk,
      loading: !pg.loaded && !pg.failed,
      shown: pg.loaded && !pg.failed,
      ...(pg.failed ? { failed: true } : {}),
      canBack: wc.navigationHistory.canGoBack(),
    }
    this.send('desk:page', s)
  }

  private make(win: BrowserWindow, key: string, site: DeskSite): Page {
    const view = new WebContentsView({
      webPreferences: {
        partition: sitePartition(site.partition),
        sandbox: true,
        contextIsolation: true,
      },
    })
    view.setBorderRadius?.(10)
    view.setBackgroundColor('#00000000')
    view.setVisible(false)
    const pg: Page = { view, site, drop: null, loaded: false, failed: false }
    this.pages.set(key, pg)
    win.contentView.addChildView(view)
    const wc = view.webContents
    deskContents.add(wc.id)
    const mine = () => this.shownKey === key
    // Its own site and sign-in pages open inside; anything else (a link in an answer) opens in your browser.
    wc.setWindowOpenHandler(({ url }) => {
      if (staysOnDesk(site, url))
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            width: 480,
            height: 680,
            webPreferences: {
              partition: sitePartition(site.partition),
              sandbox: true,
            },
          },
        }
      if (/^https?:/.test(url)) void shell.openExternal(url)
      return { action: 'deny' }
    })
    wc.on('will-navigate', (e, url) => {
      if (staysOnDesk(site, url) || url.startsWith(this.urlFor(site))) return
      e.preventDefault()
      if (/^https?:/.test(url)) void shell.openExternal(url)
    })
    // Esc inside the page closes the computer, like everywhere else on the dashboard.
    wc.on('before-input-event', (_e, input) => {
      if (input.type === 'keyDown' && input.key === 'Escape' && mine()) this.send('desk:escape', null)
    })
    // The page shows once it has drawn something (the computer's own picture shows until then).
    const shown = () => {
      this.zoom(pg)
      if (pg.loaded) return
      pg.loaded = true
      if (mine() && !pg.failed) view.setVisible(true)
      if (mine()) this.state()
    }
    wc.on('dom-ready', shown)
    wc.on('did-finish-load', shown)
    wc.on('did-navigate', () => mine() && this.state())
    wc.on('did-navigate-in-page', () => mine() && this.state())
    wc.on('did-fail-load', (_e, code, _desc, _url, main) => {
      if (!main || code === -3) return
      pg.failed = true
      pg.loaded = false
      view.setVisible(false)
      if (mine()) this.state()
    })
    wc.on('did-start-loading', () => {
      if (pg.failed) {
        pg.failed = false
        if (mine()) this.state()
      }
    })
    void wc.loadURL(this.urlFor(site)).catch(() => {})
    return pg
  }
}
