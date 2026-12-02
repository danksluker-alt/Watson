// Website widgets. The user signs in to a site in Watson's own browser window (its cookies stay in
// the 'persist:webclips' partition on this Mac; Watson never sees, types or stores a password), picks
// an area, and the dashboard shows a live picture of it. Pictures are taken in a hidden offscreen
// window at a fixed viewport, only when the dashboard asks (so nothing refreshes while it's hidden).
// The area's text is kept for Watson to read. Read only: nothing on these pages is clicked or sent.
import { app, BrowserWindow, WebContentsView, screen, session, type WebContents } from 'electron'
import type { DashWidget, WebClipData } from '@shared/types'
import { areaFigures, areaScript, hostName, keepCookie, looksSignedOut, pageState, presetOf, rectFromParam, rectToParam, textInRect, withoutSessionKey, type ClipRect, type TextBox } from '@shared/webclips'

export const PARTITION = 'persist:webclips'
/** The page's viewport, the same in the sign-in window and the hidden one (areas are in page pixels). */
export const VIEW_W = 1100
export const VIEW_H = 700
export const TOOLBAR_H = 52
const LOAD_MS = 20_000
const SETTLE_MS = Number(process.env.WATSON_POLL_MS ?? 0) ? 600 : 1800

/** rect: the area the picture was taken of (a new area means a new picture). */
type Clip = { /** Last time a capture was tried (a kept older reading still waits its refresh time). */ triedAt?: number; at: number; data: WebClipData; text: string; rect: string }

/** Collects the page's text pieces with their place (page pixels), whether it shows a password box, and its start. */
const PAGE_SCRIPT = `(() => {
  const boxes = []
  const w = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  let n
  while ((n = w.nextNode()) && boxes.length < 5000) {
    const t = n.textContent
    if (!t || !t.trim()) continue
    const el = n.parentElement
    if (!el || el.closest('script,style,noscript,template')) continue
    range.selectNodeContents(n)
    const r = range.getBoundingClientRect()
    if (r.width <= 0 || r.height <= 0) continue
    boxes.push({ t: t.slice(0, 400), x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height })
  }
  const password = [...document.querySelectorAll('input[type=password]')].some((i) => i.offsetParent !== null)
  return { url: location.href, password, text: (document.body ? document.body.innerText : '').slice(0, 1500), boxes, scrollY }
})()`

/** Drag a rectangle over the page; resolves to it in page pixels, or null (Esc). Runs in an isolated world. */
const SELECT_SCRIPT = `new Promise((done) => {
  const old = document.getElementById('__watson_select'); if (old) old.remove()
  const root = document.createElement('div')
  root.id = '__watson_select'
  root.style.cssText = 'position:fixed;inset:0;z-index:2147483647;cursor:crosshair;background:rgba(0,0,0,0.38);font:500 13px -apple-system,system-ui,sans-serif'
  const hint = document.createElement('div')
  hint.textContent = 'Drag over the part to show'
  hint.style.cssText = 'position:fixed;top:14px;left:50%;transform:translateX(-50%);padding:7px 14px;border-radius:999px;background:rgba(28,28,30,0.92);color:#fff;box-shadow:0 6px 20px rgba(0,0,0,0.35);pointer-events:none'
  const box = document.createElement('div')
  box.style.cssText = 'position:fixed;display:none;border:2px solid #fff;border-radius:10px;box-shadow:0 0 0 9999px rgba(0,0,0,0.45);pointer-events:none'
  root.append(box, hint)
  document.documentElement.append(root)
  root.style.background = 'transparent'
  let start = null
  const rect = (e) => ({ x: Math.min(start.x, e.clientX), y: Math.min(start.y, e.clientY), w: Math.abs(e.clientX - start.x), h: Math.abs(e.clientY - start.y) })
  const finish = (r) => { root.remove(); removeEventListener('keydown', key, true); done(r) }
  const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); finish(null) } }
  addEventListener('keydown', key, true)
  root.addEventListener('mousedown', (e) => { e.preventDefault(); start = { x: e.clientX, y: e.clientY }; box.style.display = 'block'; hint.style.opacity = '0' })
  root.addEventListener('mousemove', (e) => { if (!start) return; const r = rect(e); Object.assign(box.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' }) })
  root.addEventListener('mouseup', (e) => {
    if (!start) return
    const r = rect(e)
    if (r.w < 24 || r.h < 24) { start = null; box.style.display = 'none'; hint.style.opacity = '1'; return }
    finish({ x: r.x + scrollX, y: r.y + scrollY, w: r.w, h: r.h })
  })
})`

let guarded = false
/** The partition never downloads, never opens windows or asks for the camera, mic, location or notifications. */
function guardSession() {
  if (guarded) return
  guarded = true
  const s = session.fromPartition(PARTITION)
  s.setPermissionRequestHandler((_wc, _perm, cb) => cb(false))
  s.setPermissionCheckHandler(() => false)
  s.on('will-download', (e) => e.preventDefault())
}

/**
 * Keeps the widgets' sign-ins across restarts: the partition's session cookies (dropped when Watson quits) are
 * kept for 30 days, like ticking "Remember me". Only this private partition: Watson's other windows and your
 * browser are never touched. Values are never logged.
 */
export async function keepSignedIn(): Promise<number> {
  const s = session.fromPartition(PARTITION)
  let kept = 0
  for (const c of await s.cookies.get({})) {
    const set = keepCookie(c)
    if (!set) continue
    try {
      await s.cookies.set(set as unknown as Electron.CookiesSetDetails)
      kept++
    } catch {
      /* a cookie the site marked in a way Chromium won't take back: left as it was */
    }
  }
  await s.cookies.flushStore().catch(() => {})
  if (kept) console.log(`[watson] web widgets: kept ${kept} sign-in cookies`)
  return kept
}

function contain(wc: WebContents) {
  wc.setAudioMuted(true)
  // Links that open a new window stay in this one.
  wc.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void wc.loadURL(url)
    return { action: 'deny' }
  })
}

function loaded(wc: WebContents, url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timed out')), LOAD_MS)
    wc.once('did-finish-load', () => {
      clearTimeout(t)
      resolve()
    })
    wc.once('did-fail-load', (_e, code, desc, _u, main) => {
      if (!main || code === -3) return // -3: aborted by a redirect
      clearTimeout(t)
      reject(new Error(desc || `error ${code}`))
    })
    void wc.loadURL(url).catch(() => {})
  })
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Added by voice: Watson waits for the page to be signed in, picks the area itself, shows "Added"
 * and closes the window. signin → checking → added (or blocked: Google refuses embedded sign-in).
 */
export type AutoPhase = 'loading' | 'signin' | 'checking' | 'added' | 'blocked'

export const clipName = (w: Pick<DashWidget, 'params'>) => w.params.name || (presetOf(w.params.preset)?.ask?.kind === 'url' ? '' : presetOf(w.params.preset)?.name) || hostName(w.params.url ?? '')

export class WebClips {
  private clips = new Map<string, Clip>()
  private inflight = new Map<string, Promise<Clip>>()
  private setup: { win: BrowserWindow; view: WebContentsView; widgetId: string } | null = null
  /** The voice flow's state for the open window (null: the user drives it). */
  private auto: { phase: AutoPhase; timer: NodeJS.Timeout | null; whole: boolean } | null = null
  /** A widget added by voice is set up (index.ts: tell the dashboard, say one sentence). */
  onAutoAdded: ((id: string, name: string, whole: boolean) => void) | null = null

  constructor(
    private makeWindow: (hash: string, opts: Electron.BrowserWindowConstructorOptions) => BrowserWindow,
    private widget: (id: string) => DashWidget | undefined,
    private saveParams: (id: string, params: Record<string, string>) => void,
    private changed: () => void,
  ) {}

  /** The picture for a widget: cached for its refresh time (5–15 min, default 10) unless forced. */
  async block(w: DashWidget, force = false): Promise<WebClipData> {
    // Added but not set up yet (the area is picked in the sign-in window).
    if (!w.params.rect) return { name: clipName(w), url: w.params.url ?? '', preset: w.params.preset, width: 0, height: 0, state: 'new', at: Date.now() }
    const hit = this.clips.get(w.id)
    const minutes = Math.min(15, Math.max(5, Number(w.params.refresh) || 10))
    const same = hit && hit.data.url === w.params.url && hit.rect === (w.params.rect ?? '')
    if (!force && same && Date.now() - Math.max(hit.at, hit.triedAt ?? 0) < minutes * 60_000) return hit.data
    return (await this.capture(w, force)).data
  }

  /** The text of a widget's area (fresh if older than its refresh time). */
  async text(w: DashWidget): Promise<{ text: string; data: WebClipData }> {
    await this.block(w)
    const c = this.clips.get(w.id)!
    return { text: c.text, data: c.data }
  }

  forget(id: string) {
    this.clips.delete(id)
  }

  private capture(w: DashWidget, force = false): Promise<Clip> {
    const running = this.inflight.get(w.id)
    if (running) return running
    const p = this.takePicture(w, force).finally(() => this.inflight.delete(w.id))
    this.inflight.set(w.id, p)
    return p
  }

  private async takePicture(w: DashWidget, force = false): Promise<Clip> {
    guardSession()
    const url = w.params.url ?? ''
    const name = clipName(w)
    const base = { name, url, preset: w.params.preset, width: 0, height: 0, at: Date.now() }
    const rect = rectFromParam(w.params.rect)
    const win = new BrowserWindow({
      show: false,
      width: VIEW_W,
      height: VIEW_H,
      useContentSize: true,
      webPreferences: { partition: PARTITION, offscreen: true, sandbox: true, contextIsolation: true, backgroundThrottling: false },
    })
    let clip: Omit<Clip, 'rect'>
    try {
      contain(win.webContents)
      win.webContents.setFrameRate(5)
      const read = async (address: string) => {
        await loaded(win.webContents, address)
        await sleep(SETTLE_MS)
        if (rect) await win.webContents.executeJavaScript(`window.scrollTo(0, ${Math.max(0, rect.y - 24)}); 0`)
        await sleep(150)
        return (await win.webContents.executeJavaScript(PAGE_SCRIPT)) as { url: string; password: boolean; text: string; boxes: TextBox[]; scrollY: number }
      }
      let info = await read(url)
      // A saved address with an expired session code: once more without it (the site signs in again by itself).
      const plain = withoutSessionKey(url)
      if (pageState(info) === 'signin' && plain !== url) {
        info = await read(plain)
        // That worked: keep the address without the code, so the next refresh goes straight there.
        if (pageState(info) === 'ok') this.saveParams(w.id, { ...w.params, url: plain })
      }
      const state = pageState(info)
      if (state !== 'ok') {
        clip = { at: Date.now(), text: '', data: { ...base, state } }
      } else {
        const area: ClipRect = rect ? { x: rect.x, y: rect.y - info.scrollY, w: rect.w, h: rect.h } : { x: 0, y: 0, w: VIEW_W, h: VIEW_H }
        const crop = { x: Math.max(0, Math.round(area.x)), y: Math.max(0, Math.round(area.y)), width: Math.round(Math.min(area.w, VIEW_W - area.x)), height: Math.round(Math.min(area.h, VIEW_H - area.y)) }
        const img = await win.webContents.capturePage(crop)
        const size = img.getSize()
        const text = textInRect(info.boxes, rect ?? { x: 0, y: info.scrollY, w: VIEW_W, h: VIEW_H })
        clip = {
          at: Date.now(),
          text,
          data: { ...base, state: 'ok', image: img.isEmpty() ? undefined : `data:image/jpeg;base64,${img.toJPEG(86).toString('base64')}`, width: size.width, height: size.height, figures: areaFigures(text) },
        }
      }
      console.log(`[watson] web widget ${w.id}: ${clip.data.state}`)
      // Sites refresh their session cookies on each visit: keep the fresh ones too.
      if (clip.data.state === 'ok') void keepSignedIn()
    } catch (e) {
      console.warn(`[watson] web widget ${w.id}: couldn't load (${e instanceof Error ? e.message : e})`)
      clip = { at: Date.now(), text: '', data: { ...base, state: 'error' } }
    } finally {
      win.destroy()
    }
    // Signed out (or offline) on an automatic refresh: the last good reading stays (up to a day old) instead of a sign-in
    // card, so the tile and Watson's answers keep working; the next capture tries again. A Refresh the user asked for
    // shows the truth (Sign in).
    const before = this.clips.get(w.id)
    if (!force && clip.data.state !== 'ok' && clip.data.state !== 'blocked' && before?.data.state === 'ok' && Date.now() - before.at < 24 * 3600_000 && before.rect === (w.params.rect ?? '')) {
      console.log(`[watson] web widget ${w.id}: kept the last good reading`)
      const kept = { ...before, triedAt: Date.now() }
      this.clips.set(w.id, kept)
      return kept
    }
    const done = { ...clip, rect: w.params.rect ?? '' }
    this.clips.set(w.id, done)
    return done
  }

  // ---- The sign-in window: the site, with Watson's bar on top ----

  /** Opens the site for the user (to sign in, use it, or pick the area). `select` starts picking right away. */
  open(widgetId: string, select = false, opts: { auto?: boolean } = {}) {
    const w = this.widget(widgetId)
    if (!w?.params.url) return
    guardSession()
    this.stopAuto()
    if (opts.auto && !select) this.auto = { phase: 'loading', timer: null, whole: false }
    if (this.setup && !this.setup.win.isDestroyed()) {
      if (this.setup.widgetId !== widgetId || opts.auto) {
        this.setup.widgetId = widgetId
        void this.setup.view.webContents.loadURL(w.params.url)
      }
      this.setup.win.show()
      this.setup.win.focus()
      this.setup.win.webContents.send('webclip:changed')
      if (select) void this.select()
      return
    }
    // Centred on the screen the user is on.
    const wa = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
    const win = this.makeWindow('webclip', {
      x: Math.round(wa.x + (wa.width - VIEW_W) / 2),
      y: Math.round(wa.y + Math.max(0, (wa.height - VIEW_H - TOOLBAR_H) / 2)),
      width: VIEW_W,
      height: VIEW_H + TOOLBAR_H,
      useContentSize: true,
      resizable: false,
      fullscreenable: false,
      title: clipName(w),
      titleBarStyle: 'hiddenInset',
      backgroundColor: '#1c1c1e',
      show: false,
    })
    const view = new WebContentsView({ webPreferences: { partition: PARTITION, sandbox: true, contextIsolation: true } })
    contain(view.webContents)
    win.contentView.addChildView(view)
    view.setBounds({ x: 0, y: TOOLBAR_H, width: VIEW_W, height: VIEW_H })
    this.setup = { win, view, widgetId }
    const tell = () => !win.isDestroyed() && win.webContents.send('webclip:changed')
    view.webContents.on('did-navigate', tell)
    view.webContents.on('did-navigate-in-page', tell)
    view.webContents.on('page-title-updated', tell)
    // The voice flow looks at each page once it has settled.
    const look = () => this.autoLook()
    view.webContents.on('did-finish-load', look)
    view.webContents.on('did-navigate-in-page', look)
    void view.webContents.loadURL(w.params.url)
    win.once('ready-to-show', () => {
      if (process.env.WATSON_INVISIBLE) win.showInactive()
      else {
        // A soft fade in, in front and focused.
        win.setOpacity(0)
        win.show()
        win.focus()
        app.focus({ steal: true })
        let step = 0
        const fade = setInterval(() => {
          step++
          if (win.isDestroyed()) return clearInterval(fade)
          win.setOpacity(Math.min(1, 1 - Math.pow(1 - step / 10, 3)))
          if (step >= 10) clearInterval(fade)
        }, 16)
      }
      if (select) setTimeout(() => void this.select(), 800)
    })
    win.on('closed', () => {
      if (!view.webContents.isDestroyed()) view.webContents.close()
      const id = this.setup?.widgetId
      const added = this.auto?.phase === 'added' ? this.auto : null
      this.stopAuto()
      this.setup = null
      // Signed in or a new area: a fresh picture. The sign-in is kept across restarts.
      if (id) this.clips.delete(id)
      void keepSignedIn()
      this.changed()
      const aw = id ? this.widget(id) : undefined
      if (added && aw) this.onAutoAdded?.(aw.id, clipName(aw), added.whole)
    })
    console.log('[watson] web widget window opened')
  }

  private stopAuto() {
    if (this.auto?.timer) clearTimeout(this.auto.timer)
    this.auto = null
  }

  private setPhase(phase: AutoPhase) {
    if (!this.auto || this.auto.phase === phase) return
    this.auto.phase = phase
    console.log(`[watson] web widget by voice: ${phase}`)
    if (this.setup && !this.setup.win.isDestroyed()) this.setup.win.webContents.send('webclip:changed')
  }

  /** After a page loads (and settles): signed out → wait; signed in → pick the area, show Added, close. */
  private autoLook() {
    const a = this.auto
    if (!a || a.phase === 'added' || a.phase === 'checking') return
    if (a.timer) clearTimeout(a.timer)
    a.timer = setTimeout(() => void this.autoCheck(), SETTLE_MS)
  }

  private async autoCheck() {
    const s = this.setup
    const a = this.auto
    if (!s || !a || s.win.isDestroyed() || a.phase === 'added') return
    const w = this.widget(s.widgetId)
    const preset = presetOf(w?.params.preset)
    const wc = s.view.webContents
    const info = (await wc.executeJavaScript(`({ url: location.href, password: [...document.querySelectorAll('input[type=password]')].some((i) => i.offsetParent !== null), text: (document.body ? document.body.innerText : '').slice(0, 1500) })`).catch(() => null)) as { url: string; password: boolean; text: string } | null
    if (!info || this.auto !== a || !w) return
    const state = pageState(info)
    if (state === 'blocked') return this.setPhase('blocked')
    if (state === 'signin' || (preset?.signin && looksSignedOut(info.text))) return this.setPhase('signin')
    this.setPhase('checking')
    const r = (await wc.executeJavaScript(areaScript(preset?.selectors ?? [], preset?.area ?? '')).catch(() => null)) as ClipRect | null
    if (this.auto !== a) return
    const rect = r && [r.x, r.y, r.w, r.h].every(Number.isFinite) && r.w >= 8 && r.h >= 8 ? r : null
    a.whole = !rect
    this.saveArea(s.widgetId, rectToParam(rect))
    this.setPhase('added')
    setTimeout(() => {
      if (this.auto === a) this.close()
    }, 1300)
  }

  /** What the bar shows. */
  info() {
    const s = this.setup
    if (!s) return null
    const w = this.widget(s.widgetId)
    const wc = s.view.webContents
    const name = w ? clipName(w) : ''
    const area = presetOf(w?.params.preset)?.area ?? ''
    const phase = this.auto?.phase ?? null
    const headline =
      phase === 'signin' ? `Sign in to ${name || 'the site'} — I’ll take it from there`
      : phase === 'blocked' ? 'Google doesn’t allow signing in here, so this site can’t be added'
      : phase === 'checking' ? `Finding your ${area || 'page'}…`
      : phase === 'added' ? 'Added to your dashboard'
      : phase === 'loading' ? `Opening ${name || 'the site'}…`
      : ''
    return { id: s.widgetId, name, host: hostName(wc.getURL() || w?.params.url || ''), area, hasArea: Boolean(w?.params.rect), canBack: wc.navigationHistory.canGoBack(), phase, headline }
  }

  /** Picks the area on the page; saves it with the page it's on. */
  async select(): Promise<boolean> {
    const s = this.setup
    if (!s) return false
    // The user takes over: Watson stops picking by itself.
    this.stopAuto()
    s.win.focus()
    s.view.webContents.focus()
    const r = (await s.view.webContents.executeJavaScriptInIsolatedWorld(1001, [{ code: SELECT_SCRIPT }], true).catch(() => null)) as ClipRect | null
    if (!r || ![r.x, r.y, r.w, r.h].every(Number.isFinite)) return false
    this.saveArea(s.widgetId, rectToParam(r))
    return true
  }

  whole() {
    this.stopAuto()
    if (this.setup) this.saveArea(this.setup.widgetId, rectToParam(null))
  }

  private saveArea(id: string, rect: string) {
    const w = this.widget(id)
    const s = this.setup
    if (!w || !s) return
    const here = s.view.webContents.getURL()
    // The page the user ended up on (after signing in) is the one to show.
    const url = /^https?:/.test(here) && pageState({ url: here, text: '', password: false }) === 'ok' ? here : w.params.url
    this.saveParams(id, { ...w.params, url: url ?? '', rect })
    this.clips.delete(id)
    if (!s.win.isDestroyed()) s.win.webContents.send('webclip:changed')
    console.log(`[watson] web widget ${id}: area ${rect ? 'picked' : 'whole page'}`)
  }

  back() {
    const wc = this.setup?.view.webContents
    if (wc?.navigationHistory.canGoBack()) wc.navigationHistory.goBack()
  }

  reload() {
    this.setup?.view.webContents.reload()
  }

  close() {
    if (this.setup && !this.setup.win.isDestroyed()) this.setup.win.close()
  }
}
