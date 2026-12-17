// New tabs from an agent's page (the notch's agent panel and the AI computers on the dashboard). The agent's own site and
// its sign-in pages open in a small window inside Watson; anything else goes to your own browser (with your password
// manager and accounts). A site that opens a blank tab first and fills in the address afterwards (connector sign-ins:
// "Your browser blocked the sign-in tab") gets a hidden blank window, and the moment it heads elsewhere the address is
// opened in your browser instead. That window stays (hidden) for a while so the page doesn't think it was closed.
import { shell, type BrowserWindowConstructorOptions, type WebContents } from 'electron'

let opened: ((url: string) => void) | null = null
/** Told whenever a page's tab went to the user's browser (the pill says so). */
export function onOpenedInBrowser(fn: (url: string) => void): void {
  opened = fn
}

const web = (url: string) => /^https?:\/\//i.test(url)
const blank = (url: string) => !url || url === 'about:blank'
const KEEP_MS = 10 * 60_000

export function toBrowser(url: string): void {
  // Tests never open the real browser: they read what would have opened.
  if (process.env.WATSON_FAKE_OS) ((globalThis as { __watsonOpened?: string[] }).__watsonOpened ??= []).push(`browser:${url}`)
  else void shell.openExternal(url)
  opened?.(url)
}

export function handlePopups(wc: WebContents, stays: (url: string) => boolean, partition: string, inside: BrowserWindowConstructorOptions = {}): void {
  const options = (show: boolean): BrowserWindowConstructorOptions => ({ width: 480, height: 680, ...inside, show, webPreferences: { partition, sandbox: true } })
  wc.setWindowOpenHandler(({ url }) => {
    if (web(url) && stays(url)) return { action: 'allow', overrideBrowserWindowOptions: options(true) }
    if (web(url)) {
      toBrowser(url)
      return { action: 'deny' }
    }
    if (blank(url)) return { action: 'allow', overrideBrowserWindowOptions: options(false) }
    return { action: 'deny' }
  })
  wc.on('did-create-window', (child) => {
    const cw = child.webContents
    let gone = false
    const leave = (e: { preventDefault: () => void }, url: string) => {
      if (!web(url) || stays(url)) {
        // A blank tab that turned out to be the agent's own sign-in: show it now.
        if (web(url) && !child.isDestroyed() && !child.isVisible()) child.show()
        return
      }
      e.preventDefault()
      if (gone) return
      gone = true
      toBrowser(url)
      if (!child.isDestroyed()) child.hide()
      setTimeout(() => !child.isDestroyed() && child.destroy(), KEEP_MS)
    }
    cw.on('will-navigate', leave)
    cw.on('will-redirect', leave)
    cw.on('will-frame-navigate', (e) => e.isMainFrame && leave(e, e.url))
    // Tabs it opens in turn follow the same rule.
    handlePopups(cw, stays, partition, inside)
    // A blank window nobody ever pointed anywhere goes away on its own.
    setTimeout(() => !child.isDestroyed() && !child.isVisible() && !gone && child.destroy(), KEEP_MS)
  })
}
