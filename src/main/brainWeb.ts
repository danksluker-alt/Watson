// Watson's Brain on your AI websites (owner, Dec 16: "yes, add them"). Claude and ChatGPT keep their memory of you on their
// own servers; each has one box of personal instructions ("What personal preferences should Claude consider",
// ChatGPT's custom instructions "Anything else ChatGPT should know about you"). Watson keeps a short "About me" part in that
// box, between its own two markers, and leaves everything else you wrote there as it is.
//
// How: only when you're signed in to that site inside Watson (the personal agent's own sign-in, cookie names checked, values
// never read), a hidden window on that sign-in loads the site and the site's own settings call runs in the page: read the
// box, put Watson's part in, save, read it back. Nothing is typed into a chat, nothing is sent anywhere else. Claude:
// GET/PUT /api/account_profile {conversation_preferences} (found in claude.ai's own code, Dec 16). ChatGPT:
// /backend-api/user_system_messages {about_user_message} with the session's token, used inside the page only. A shape
// Watson doesn't recognize = nothing is written ('failed').
import { BrowserWindow } from 'electron'
import { PARTNERS, partitionOf, type Partner } from '@shared/partner'
import { agentSignedIn } from './partnerPanel'

export type WebSite = 'claude' | 'chatgpt'
export type WebResult = 'shared' | 'signedout' | 'failed'
export const WEB_SITES: { id: WebSite; name: string; url: string; max: number }[] = [
  { id: 'claude', name: 'Claude', url: 'https://claude.ai/settings/general', max: 4000 },
  { id: 'chatgpt', name: 'ChatGPT', url: 'https://chatgpt.com/', max: 1500 },
]

/** Runs in the page: reads the box, gives Watson's part a place (the page's `put` text from main), saves, reads back. */
const CLAUDE_JS = (put: string, start: string, end: string) => `(async () => {
  const merge = ${MERGE}
  const r = await fetch('/api/account_profile', { credentials: 'include' })
  if (r.status === 401 || r.status === 403) return 'signedout'
  if (!r.ok) return 'failed'
  const j = await r.json()
  if (!('conversation_preferences' in j)) return 'failed'
  const now = j.conversation_preferences || ''
  const next = merge(now, ${JSON.stringify(put)}, ${JSON.stringify(start)}, ${JSON.stringify(end)})
  if (next === now) return 'shared'
  const max = typeof j.conversation_preferences_cloud_max_chars === 'number' ? j.conversation_preferences_cloud_max_chars : 4000
  if (next.length > max) return 'failed'
  const w = await fetch('/api/account_profile', { method: 'PUT', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ conversation_preferences: next }) })
  if (!w.ok) return 'failed'
  const back = await (await fetch('/api/account_profile', { credentials: 'include' })).json()
  return (back.conversation_preferences || '') === next ? 'shared' : 'failed'
})()`

const CHATGPT_JS = (put: string, start: string, end: string) => `(async () => {
  const merge = ${MERGE}
  const s = await (await fetch('/api/auth/session', { credentials: 'include' })).json().catch(() => ({}))
  if (!s || !s.accessToken) return 'signedout'
  const h = { authorization: 'Bearer ' + s.accessToken, 'content-type': 'application/json' }
  const r = await fetch('/backend-api/user_system_messages', { headers: h })
  if (!r.ok) return 'failed'
  const j = await r.json()
  if (!j || typeof j !== 'object' || !('about_user_message' in j)) return 'failed'
  const now = j.about_user_message || ''
  const next = merge(now, ${JSON.stringify(put)}, ${JSON.stringify(start)}, ${JSON.stringify(end)})
  if (next === now && j.enabled !== false) return 'shared'
  if (next.length > 1500) return 'failed'
  const w = await fetch('/backend-api/user_system_messages', { method: 'POST', headers: h, body: JSON.stringify({ ...j, about_user_message: next, enabled: true }) })
  if (!w.ok) return 'failed'
  const back = await (await fetch('/backend-api/user_system_messages', { headers: h })).json()
  return (back.about_user_message || '') === next ? 'shared' : 'failed'
})()`

/** The same rule as withMarked in shared/brainFiles.ts, as page code (a part between two markers, the rest kept). */
const MERGE = `(text, block, start, end) => {
  const a = text.indexOf(start), b = text.indexOf(end, a)
  if (a >= 0 && b > a) {
    const before = text.slice(0, a).replace(/\\n+$/, ''), after = text.slice(b + end.length).replace(/^\\n+/, '')
    return [before, block, after].filter(Boolean).join('\\n\\n')
  }
  if (!block) return text
  const base = text.replace(/\\n+$/, '')
  return base ? base + '\\n\\n' + block : block
}`

/** Puts Watson's part (or '' = takes it out) into one site's personal instructions. */
export async function shareOnSite(site: WebSite, block: string, start: string, end: string): Promise<WebResult> {
  if (process.env.WATSON_FAKE_OS && !process.env.WATSON_BRAIN_WEB) return 'signedout'
  const p = (PARTNERS as Record<string, Partner>)[site]
  if (!p) return 'failed'
  if (!process.env.WATSON_BRAIN_WEB && (await agentSignedIn(p)) !== true) return 'signedout'
  const info = WEB_SITES.find((s) => s.id === site)!
  const w = new BrowserWindow({ show: false, width: 900, height: 700, webPreferences: { partition: partitionOf(site), sandbox: true, contextIsolation: true, nodeIntegration: false } })
  w.webContents.setAudioMuted(true)
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  const timer = setTimeout(() => !w.isDestroyed() && w.destroy(), 45_000)
  try {
    await w.loadURL(process.env.WATSON_BRAIN_WEB ? `${process.env.WATSON_BRAIN_WEB}/${site}` : info.url)
    const js = site === 'claude' ? CLAUDE_JS(block, start, end) : CHATGPT_JS(block, start, end)
    const r = (await w.webContents.executeJavaScript(js, true)) as WebResult
    return r === 'shared' || r === 'signedout' ? r : 'failed'
  } catch {
    return 'failed'
  } finally {
    clearTimeout(timer)
    if (!w.isDestroyed()) w.destroy()
  }
}
