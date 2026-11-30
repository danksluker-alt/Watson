// While you dictate into another app, a soft glow sits at its text cursor and swells with your voice, so you
// see where the words go. A tiny see-through window that never takes clicks or focus; the cursor's place
// comes from the helper (`ax.caret`, read only), a few times a second.
import { BrowserWindow, screen } from 'electron'
import type { Helper } from './helper'

const SIZE = 84

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;height:100%;background:transparent;overflow:hidden}
:root{--l:0}
.glow{position:absolute;left:50%;top:50%;width:6px;height:calc(var(--h,18px) + 6px);translate:-50% -50%;border-radius:6px;
  background:linear-gradient(180deg,#b9a6ff,#6fb6ff);
  box-shadow:0 0 calc(10px + var(--l) * 18px) calc(2px + var(--l) * 5px) rgba(150,140,255,calc(.45 + var(--l) * .4)),
             0 0 calc(26px + var(--l) * 26px) rgba(110,180,255,calc(.25 + var(--l) * .3));
  opacity:calc(.55 + var(--l) * .45);transition:box-shadow .12s ease-out,opacity .12s ease-out,height .18s ease-out;
  animation:breathe 2.4s ease-in-out infinite}
@keyframes breathe{50%{filter:brightness(1.18)}}
@media (prefers-reduced-motion: reduce){.glow{animation:none;transition:none}}
</style></head><body><div class="glow"></div></body></html>`

export class CaretGlow {
  private win: BrowserWindow | null = null
  private timer: NodeJS.Timeout | null = null
  private lastLevelAt = 0
  /** The last place the glow was put (tests read it). */
  at: { x: number; y: number } | null = null

  constructor(private helper: () => Helper | null) {}

  start() {
    if (this.timer) return
    if (!process.env.WATSON_FAKE_OS || process.env.WATSON_INVISIBLE) {
      this.win = new BrowserWindow({
        width: SIZE,
        height: SIZE,
        transparent: true,
        frame: false,
        hasShadow: false,
        resizable: false,
        focusable: false,
        show: false,
        skipTaskbar: true,
        backgroundColor: '#00000000',
        webPreferences: { sandbox: true, contextIsolation: true },
      })
      this.win.setIgnoreMouseEvents(true)
      this.win.setAlwaysOnTop(true, 'screen-saver')
      this.win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
      if (process.env.WATSON_INVISIBLE) this.win.setOpacity(0)
      void this.win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(PAGE)}`)
    }
    const tick = async () => {
      const h = this.helper()
      if (!h) return
      try {
        const r = await h.request<{ found: boolean; x?: number; y?: number; w?: number; h?: number }>('ax.caret', {}, 1500)
        if (!this.timer) return
        if (!r.found || r.x === undefined || r.y === undefined) return this.win?.hide()
        const cx = Math.round(r.x + (r.w ?? 2) / 2)
        const cy = Math.round(r.y + (r.h ?? 18) / 2)
        // Off every screen (a hidden field): no glow.
        const d = screen.getDisplayNearestPoint({ x: cx, y: cy }).bounds
        if (cx < d.x || cx > d.x + d.width || cy < d.y || cy > d.y + d.height) return this.win?.hide()
        this.at = { x: cx, y: cy }
        if (this.win && !this.win.isDestroyed()) {
          this.win.setBounds({ x: cx - SIZE / 2, y: cy - SIZE / 2, width: SIZE, height: SIZE })
          void this.win.webContents.executeJavaScript(`document.documentElement.style.setProperty('--h','${Math.min(40, Math.round(r.h ?? 18))}px')`).catch(() => {})
          if (!this.win.isVisible()) this.win.showInactive()
        }
      } catch {
        // The app didn't say: try again next time.
      }
    }
    this.timer = setInterval(() => void tick(), 160)
    void tick()
  }

  /** The mic's level (0..1): the glow swells with your voice. */
  level(v: number) {
    const now = Date.now()
    if (!this.win || this.win.isDestroyed() || now - this.lastLevelAt < 70) return
    this.lastLevelAt = now
    void this.win.webContents.executeJavaScript(`document.documentElement.style.setProperty('--l','${Math.max(0, Math.min(1, v)).toFixed(3)}')`).catch(() => {})
  }

  stop() {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    this.at = null
    if (this.win && !this.win.isDestroyed()) this.win.destroy()
    this.win = null
  }

  get running() {
    return Boolean(this.timer)
  }
}
