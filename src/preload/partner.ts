// Runs in a personal agent's own web page (main/partnerPanel.ts), nowhere else. It does one thing: the page's web
// notifications ("Your trip plan is ready") come to Watson's island instead of a browser notification. Only the
// notification's own title and words travel, and only to be shown; nothing on the page is read, and nothing is sent
// back into it. A page could post the same message itself: the worst it can do is show a note with its own logo.
import { ipcRenderer, webFrame } from 'electron'

// In the page's own world: Notification (and a page's showNotification) pass their title and body on as a window
// message; permission always reads as granted, since Watson shows them.
const SHIM = `(() => {
  const post = (title, o) => { try { window.postMessage({ __watsonPartnerNote: { title: String(title || ''), body: String((o && o.body) || '') } }, '*') } catch {} }
  class WatsonNotification extends EventTarget {
    constructor(title, options) { super(); this.title = String(title || ''); this.body = String((options && options.body) || ''); this.onclick = null; this.onclose = null; this.onshow = null; this.onerror = null; post(title, options) }
    close() {}
    static get permission() { return 'granted' }
    static requestPermission(cb) { if (typeof cb === 'function') cb('granted'); return Promise.resolve('granted') }
  }
  try { Object.defineProperty(window, 'Notification', { value: WatsonNotification, configurable: true, writable: true }) } catch {}
  try { if (window.ServiceWorkerRegistration) ServiceWorkerRegistration.prototype.showNotification = function (title, options) { post(title, options); return Promise.resolve() } } catch {}
})()`

void webFrame.executeJavaScript(SHIM).catch(() => {})

window.addEventListener('message', (e) => {
  if (e.source !== window) return
  const n = (e.data as { __watsonPartnerNote?: { title?: unknown; body?: unknown } } | null)?.__watsonPartnerNote
  if (!n) return
  ipcRenderer.send('partner:note', String(n.title ?? '').slice(0, 140), String(n.body ?? '').slice(0, 280))
})

// During a voice call only: the call's sound level (yours and the agent's, two numbers), so the notch can move with it.
window.addEventListener('message', (e) => {
  if (e.source !== window) return
  const l = (e.data as { __watsonLevel?: { you?: unknown; agent?: unknown } } | null)?.__watsonLevel
  if (!l) return
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0)
  ipcRenderer.send('partner:level', n(l.you), n(l.agent))
})
