// The personal agent's panel (setting `partnerAgent`): the agent's real web app (claude.ai, chatgpt.com, grok.com,
// muse.ai) in a phone-sized window hanging from the notch. At that width the sites use their phone layout, so it looks
// like the agent's phone app because it is the same product. Its own private partition per agent (stays signed in);
// Watson never reads its cookies, passwords or pages, except what the user asks for: putting text into the agent's
// message box (a button: never pressing Send), reading the text the user selected there, and talking to the agent by
// name ("Hey Claude"): then those words are sent and only the answer after them is read, for the notch.
// Loaded only while used: hidden for IDLE_MS = the page is dropped (the sign-in stays in the partition).
import { BrowserWindow, WebContentsView, ipcMain, session, shell, systemPreferences, type Rectangle } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { chartNumbers, partitionOf, partnerOf, replyAfterPrompt, signInStep, staysInPanel, type Partner } from '../shared/partner'
import { homeDir } from './tuneup'
import { handlePopups, toBrowser } from './popups'
import { askKey, classifyPageAsk, WEB_ALLOW, WEB_DENY, type AskRead } from '../shared/agentAsk'

const squashed = (t: string) => t.toLowerCase().replace(/\s+/g, ' ').trim()

type MakeWindow = (hash: string, opts: Electron.BrowserWindowConstructorOptions) => BrowserWindow

/** The page's own bar (logo, name, buttons) above the web app. */
export const HEAD = 46
const IDLE_MS = 5 * 60_000
/** As long as an answer stays open in the notch (`AGENT_ANSWER_MS`, longer than `SAME_CHAT_MS`): a reply typed there or a follow-up stays in the same chat. */
const KEEP_CHAT_MS = 31 * 60_000
const easeGrow = (t: number) => 1 - Math.pow(1 - t, 4)
const easeBack = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - Math.pow(-2 * t + 2, 3) / 2)

const ready = new Set<string>()
/**
 * Pages in a voice call right now (webContents ids): they may use the microphone (audio only) even while hidden, until the
 * call ends. Otherwise only a page you can see on screen gets it (the site's own dictation button). No page ever gets the
 * camera, screen or location.
 */
export const micPages = new Set<number>()
const audioOnly = (d: unknown) => {
  const x = d as { mediaTypes?: string[]; mediaType?: string } | undefined
  if (x?.mediaTypes) return x.mediaTypes.length > 0 && x.mediaTypes.every((t) => t === 'audio')
  return x?.mediaType === 'audio'
}
/** A finished (or failed) download from an agent's page: Watson says where it went. */
export const downloads: { done: ((d: { name: string; path: string; ok: boolean }) => void) | null } = { done: null }
/** Never saved, whatever the page offers: programs, scripts and installers. */
const RISKY_DOWNLOAD = /\.(app|pkg|mpkg|dmg|command|sh|zsh|bash|tool|exe|msi|bat|cmd|scpt|applescript|workflow|jar|terminal)$/i
/** A name that's safe and doesn't replace a file already in Downloads ("Resume (2).pdf"). */
function freePath(dir: string, raw: string): string {
  const clean = path.basename(raw).replace(/[\u0000-\u001f/\\:]+/g, ' ').replace(/^\.+/, '').trim().slice(0, 120) || 'Download'
  const ext = path.extname(clean)
  const stem = clean.slice(0, clean.length - ext.length)
  let p = path.join(dir, clean)
  for (let i = 2; fs.existsSync(p) && i < 200; i++) p = path.join(dir, `${stem} (${i})${ext}`)
  return p
}
/** Pages working in the background under the one you see: drawn (a page never drawn has no size), but never "on screen". */
const behindPages = new Set<number>()
/** Only a page you can see (the agent's open panel, a desk's computer on screen) may download: never one working hidden. */
function onScreen(wc: Electron.WebContents | null | undefined): boolean {
  if (!wc || wc.isDestroyed() || behindPages.has(wc.id)) return false
  // The view itself must be shown too: other agents' pages wait hidden in the same panel window. A small window the page
  // opened (its own sign-in or download page) counts when it's visible.
  return BrowserWindow.getAllWindows().some(
    (w) =>
      !w.isDestroyed() &&
      w.isVisible() &&
      (w.webContents.id === wc.id || w.contentView.children.some((v) => (v as WebContentsView).webContents?.id === wc.id && v.getVisible())),
  )
}

/** Pages shown inside the dashboard's AI computers: no preload there, so the page's own notifications stay off. */
export const deskContents = new Set<number>()
/** A private partition for an AI's site (the personal agent's panel, or a desk's computer), set up once. */
export function sitePartition(name: string): string {
  if (ready.has(name)) return name
  const s = session.fromPartition(name)
  // Nothing beyond a web page: no camera, location or screen; the mic only for a call or a page on screen.
  // Notifications are allowed only in the panel, whose preload (preload/partner.ts) turns them into Watson's island notes.
  const ok = (wc: Electron.WebContents | null, perm: string, d?: unknown) =>
    perm === 'clipboard-sanitized-write' ||
    (perm === 'notifications' && !(wc && deskContents.has(wc.id))) ||
    // The mic, sound only: the page in a voice call, or a page on screen (you pressed its dictation button).
    (perm === 'media' && audioOnly(d) && Boolean(wc && (micPages.has(wc.id) || onScreen(wc))))
  s.setPermissionRequestHandler((wc, perm, cb, d) => cb(ok(wc, perm, d)))
  s.setPermissionCheckHandler((wc, perm, _origin, d) => ok(wc, perm, d))
  // Downloads you start in a page on screen (the resume an agent made) go to Downloads; nothing that runs, nothing from a
  // page working out of sight.
  s.on('will-download', (e, item, wc) => {
    const name = item.getFilename()
    if (!onScreen(wc)) {
      e.preventDefault()
      console.log("[watson] an agent page's download was refused (not on screen)")
      return
    }
    // An app or installer you clicked (Claude Duet for Mac): your own browser downloads it, with the Mac's own checks on
    // downloaded programs. Watson never saves or opens a program itself.
    if (RISKY_DOWNLOAD.test(name)) {
      const url = item.getURLChain().at(-1) ?? item.getURL()
      e.preventDefault()
      console.log('[watson] a program download went to the browser')
      setImmediate(() => {
        if (/^https:\/\//i.test(url) || (process.env.WATSON_FAKE_OS && /^http:\/\/127\.0\.0\.1:/.test(url))) toBrowser(url)
        else downloads.done?.({ name, path: '', ok: false })
      })
      return
    }
    // (Tests: the profile's own fake home, never the real Downloads.)
    const dir = path.join(homeDir(), 'Downloads')
    fs.mkdirSync(dir, { recursive: true })
    const to = freePath(dir, name)
    item.setSavePath(to)
    console.log('[watson] an agent page is downloading a file')
    item.once('done', (_e, state) => {
      console.log(`[watson] agent download ${state}`)
      downloads.done?.({ name: path.basename(to), path: to, ok: state === 'completed' })
    })
  })
  ready.add(name)
  return name
}
const partition = (p: Partner): string => sitePartition(partitionOf(p.id))

/** The cookie each agent's site keeps while you're signed in (names only; their values are never read or logged). */
const SESSION_COOKIES: Record<string, RegExp> = {
  duet: /^sessionKey$/,
  claude: /^sessionKey$/,
  dots: /^__Secure-next-auth\.session-token(\.\d+)?$/,
  chatgpt: /^__Secure-next-auth\.session-token(\.\d+)?$/,
  grok: /^sso(-rw)?$/,
  gemini: /^(__Secure-[13]PSID|SID)$/,
  perplexity: /^__Secure-next-auth\.session-token(\.\d+)?$/,
}
/** Where an agent's sign-in cookie lives when it isn't the site's own host (Gemini's is Google's). */
const COOKIE_HOST: Record<string, string> = { gemini: 'google.com', perplexity: 'perplexity.ai' }
/**
 * Whether you're signed in to an agent in its own panel: its site's session cookie is in the agent's partition and not
 * expired (null: can't tell, e.g. an agent whose cookie isn't known). Read only; nothing is sent anywhere.
 */
export async function agentSignedIn(p: Partner): Promise<boolean | null> {
  try {
    const host = COOKIE_HOST[p.id] ?? new URL(p.url).hostname
    const all = await session.fromPartition(partition(p)).cookies.get({})
    const now = Date.now() / 1000
    const mine = all.filter((c) => (c.domain ?? '').replace(/^\./, '').endsWith(host.replace(/^www\./, '')) && (!c.expirationDate || c.expirationDate > now))
    const known = SESSION_COOKIES[p.id]
    if (known) return mine.some((c) => known.test(c.name))
    return mine.some((c) => /sess|auth|token|sso/i.test(c.name)) ? true : null
  } catch {
    return null
  }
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
/** A status line on the page saying the agent is at it ("Claude is typing", "Thinking…"), drawn, not a hidden hint. */
const TYPING = `/(^|\\n)\\s*([\\w .'’-]{1,40} is (typing|thinking|responding|working)|thinking|responding)\\s*(…|\\.\\.\\.)?\\s*(\\n|$)/i.test(document.body.innerText || '')`

/** The agent's newest message, whole (≤6000 characters): what it just posted, for the feed and the notch. */
const NEWEST_TEXT = `(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 4 && r.height > 4 && cs.visibility !== 'hidden' && cs.display !== 'none' && !el.closest('[aria-hidden="true"]') }
  const el = [...document.querySelectorAll('[data-message-author-role="assistant"], .font-claude-response, .font-claude-message, [data-testid="assistant-message"], message-content, .agent-message, [data-is-streaming]')].filter(vis).pop()
  return el ? (el.innerText || '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 6000) : ''
})()`

/**
 * What the agent waits on you for, read from its page (no model call): its own go-ahead and no buttons (both must show;
 * a dialog's first), with the text around them, else the last lines of its newest message. Labels and text only.
 */
const ASK_SCAN = `(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 4 && r.height > 4 && cs.visibility !== 'hidden' && cs.display !== 'none' && !el.closest('[aria-hidden="true"]') }
  const name = (b) => (b.innerText || b.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim()
  const allow = new RegExp(${JSON.stringify(WEB_ALLOW.source)}, 'i')
  const deny = new RegExp(${JSON.stringify(WEB_DENY.source)}, 'i')
  const busy = ${BUSY}
  const all = [...document.querySelectorAll('button, [role="button"]')].filter((b) => vis(b) && !b.disabled && !b.closest('nav, aside, header, [role="navigation"]'))
  const dialogs = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], dialog[open]')].filter(vis)
  const dialog = dialogs[dialogs.length - 1]
  const inDialog = dialog ? all.filter((b) => dialog.contains(b)) : []
  const pool = inDialog.length ? inDialog : all
  const yes = pool.filter((b) => allow.test(name(b)) && name(b).length <= 40)
  const no = pool.filter((b) => deny.test(name(b)) && name(b).length <= 40)
  const newest = () => [...document.querySelectorAll('[data-message-author-role="assistant"], .font-claude-response, .font-claude-message, [data-testid="assistant-message"], message-content, .agent-message, [data-is-streaming]')].filter(vis).pop()
  const split = (t) => (t || '').split('\\n').map((s) => s.trim()).filter(Boolean)
  const linesOf = (el) => split(el ? el.innerText : '').slice(-14)
  const textLen = (el, btns) => { let n = (el.innerText || '').replace(/\\s+/g, ' ').length; for (const b of btns) n -= name(b).length + 1; return n }
  if (yes.length && no.length) {
    let group = yes[yes.length - 1].parentElement
    for (let i = 0; group && i < 6 && !no.some((x) => group.contains(x)); i++) group = group.parentElement
    const gb = group ? [...group.querySelectorAll('button, [role="button"]')].filter(vis) : [...yes, ...no]
    // The card the buttons sit in: climbed until it holds some words besides the buttons (Claude's agent mode draws its
    // buttons in a bare row), never into the whole page.
    let ctx = group
    for (let i = 0; ctx && ctx.parentElement && i < 8 && textLen(ctx, gb) < 60; i++) {
      const up = ctx.parentElement
      if ((up.innerText || '').length > 4000 || up === document.body) break
      ctx = up
    }
    // What is drawn just above them (the request it is asking about): the nearest earlier block with words, read up the
    // tree but never at the page's top level (old chat) and never for a dialog (it says it all itself).
    const above = []
    for (let el = group, i = 0; !inDialog.length && el && el.parentElement && el.parentElement !== document.body && i < 8 && !above.length; el = el.parentElement, i++) {
      for (let sib = el.previousElementSibling; sib && !above.length; sib = sib.previousElementSibling) {
        if (!vis(sib) || sib.matches('nav, aside, header, [role="navigation"]')) continue
        above.push(...split(sib.innerText).slice(-6))
      }
    }
    const labelled = dialog ? ['aria-labelledby', 'aria-describedby'].flatMap((a) => (dialog.getAttribute(a) || '').split(/\\s+/)).map((id) => id && document.getElementById(id)).filter(Boolean).flatMap((el) => split(el.innerText)) : []
    const buttons = gb.map(name)
    // The agent's newest message too: the question and what led to it are usually there, not by the buttons.
    const msg = newest()
    const own = msg && !(ctx && msg.contains(ctx)) && !(ctx && ctx.contains(msg)) ? linesOf(msg) : []
    const near = [...labelled, ...linesOf(ctx)]
    const seen = new Set()
    const lines = [...own, ...above, ...near].filter((l) => !seen.has(l) && seen.add(l))
    return { busy, lines, near, buttons: buttons.filter(Boolean).slice(0, 8) }
  }
  return { busy, lines: linesOf(newest()), buttons: [] }
})()`

/**
 * Presses the agent's own button with exactly this label, only while the same ask still shows: the label sits in a row
 * with every one of the ask's buttons, and the question it was read with (when it was read from the page) is still on
 * the page. Pressed like a hand would (pointer down/up, then click), since some pages act on pointer events.
 */
const askPress = (label: string, buttons: string[], question: string) => `(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 4 && r.height > 4 && !el.closest('[aria-hidden="true"]') }
  const name = (b) => (b.innerText || b.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim()
  const flat = (s) => (s || '').replace(/\\s+/g, ' ').trim().toLowerCase()
  const q = flat(${JSON.stringify(question)}).replace(/…$/, '').slice(0, 80)
  const label = ${JSON.stringify(label)}
  const want = ${JSON.stringify(buttons)}
  if (q && !flat(document.body.innerText).includes(q)) return 'gone'
  const btns = [...document.querySelectorAll('button, [role="button"]')].filter((b) => vis(b) && !b.disabled && b.getAttribute('aria-disabled') !== 'true' && name(b) === label)
  for (const b of btns) {
    let p = b.parentElement
    for (let i = 0; p && i < 8; i++, p = p.parentElement) {
      const names = [...p.querySelectorAll('button, [role="button"]')].filter(vis).map(name)
      if (!want.every((w) => names.includes(w))) continue
      const r = b.getBoundingClientRect()
      const at = { bubbles: true, cancelable: true, composed: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 }
      b.dispatchEvent(new PointerEvent('pointerdown', { ...at, pointerType: 'mouse', isPrimary: true }))
      b.dispatchEvent(new MouseEvent('mousedown', at))
      b.dispatchEvent(new PointerEvent('pointerup', { ...at, pointerType: 'mouse', isPrimary: true }))
      b.dispatchEvent(new MouseEvent('mouseup', at))
      b.click()
      return 'pressed'
    }
  }
  return 'gone'
})()`

/** What an agent told you while its panel was closed. */
export type PartnerNote = { kind: 'answered' | 'note' | 'unread'; title?: string; body?: string }

type Page = { view: WebContentsView; idle: ReturnType<typeof setTimeout> | null; watch: ReturnType<typeof setInterval> | null; busy: boolean; unread: number; asking: number; askKey?: string; askEnded?: number; keepUntil?: number }

/** Puts the words in the message box and presses the page's own Send. 'sent' | 'nobox' (signed out?) | 'nosend'. */
const SUBMIT = (text: string, hidden = false) => `(async () => {
  const text = ${JSON.stringify(text)}
  const all = [...document.querySelectorAll('textarea, [contenteditable="true"], [role="textbox"]')]
  const chatty = (el) => !/search|email|password|name/i.test(el.getAttribute('aria-label') || el.getAttribute('placeholder') || '')
  const seen = all.filter((el) => { const r = el.getBoundingClientRect(); return r.width > 120 && r.height > 14 && getComputedStyle(el).visibility !== 'hidden' && !el.closest('[aria-hidden="true"]') && chatty(el) })
  seen.sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom)
  // During a voice call the box may be tucked away behind the voice screen: then the chat's own box in a form is used.
  const tucked = ${hidden ? 'true' : 'false'} && !seen[0] ? all.find((el) => chatty(el) && (el.closest('form') || el.closest('fieldset'))) : null
  const box = seen[0] || tucked
  if (!box) return 'nobox'
  box.focus()
  if (box instanceof HTMLTextAreaElement) {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(box, text)
    box.dispatchEvent(new Event('input', { bubbles: true }))
  } else if (tucked) {
    const dt = new DataTransfer()
    dt.setData('text/plain', text)
    box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
  } else {
    document.execCommand('selectAll', false)
    document.execCommand('insertText', false, text)
  }
  await new Promise((r) => setTimeout(r, 350))
  const near = (box.closest('form') || box.parentElement?.parentElement?.parentElement || document)
  // Never its Stop button (while it still answers, the send slot often holds Stop).
  const pick = (root) => [...root.querySelectorAll('button[aria-label*="send" i], button[data-testid*="send" i], button[type="submit"]')].filter((b) => !b.disabled && b.getAttribute('aria-disabled') !== 'true' && !/stop/i.test((b.getAttribute('aria-label') || '') + ' ' + (b.getAttribute('data-testid') || '')))
  const send = pick(near)[0] || pick(document)[0]
  if (!send) return 'nosend'
  send.click()
  return 'sent'
})()`

/**
 * The page's words for reading the answer, kept in Markdown so the notch can show it as the agent wrote it: headings,
 * numbered steps, bold, code, tables, pictures, and math (KaTeX's own TeX, from its annotation) as $…$ / $$…$$.
 */
/** The charts on the page (big enough to be one, not an icon), in page order: PAGE_TEXT and CHARTS agree on the numbers. */
const CHART_LIST = `[...(document.querySelector('main') || document.body).querySelectorAll('svg, canvas')].filter((c) => {
  if (c.closest('button, [role="button"]') || (c.parentElement && c.parentElement.closest('svg'))) return false
  const r = c.getBoundingClientRect()
  if (r.width < 200 || r.height < 120) return false
  return c.tagName === 'CANVAS' || c.querySelectorAll('path, rect, circle, line, polyline, polygon').length >= 6
})`

/**
 * Pictures of the charts with these numbers: a canvas as PNG, an SVG copied with the styles it's drawn with, then drawn
 * to PNG. Each ≤ 900 KB; one that can't be read (a foreign canvas) is left out.
 */
const CHARTS = (nums: number[]) => `(async () => {
  const list = ${CHART_LIST}
  const out = {}
  const PROPS = ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-dasharray', 'opacity', 'font-size', 'font-family', 'font-weight', 'text-anchor', 'dominant-baseline', 'visibility', 'display']
  for (const n of ${JSON.stringify(nums)}) {
    const el = list[n]
    if (!el) continue
    try {
      const r = el.getBoundingClientRect()
      const scale = Math.min(2, 1400 / Math.max(1, r.width))
      const cv = document.createElement('canvas')
      cv.width = Math.round(r.width * scale); cv.height = Math.round(r.height * scale)
      const g = cv.getContext('2d')
      g.fillStyle = getComputedStyle(document.body).backgroundColor || '#fff'
      if (g.fillStyle === 'rgba(0, 0, 0, 0)') g.fillStyle = '#fff'
      g.fillRect(0, 0, cv.width, cv.height)
      if (el.tagName === 'CANVAS') g.drawImage(el, 0, 0, cv.width, cv.height)
      else {
        const copy = el.cloneNode(true)
        const from = [el, ...el.querySelectorAll('*')]
        const to = [copy, ...copy.querySelectorAll('*')]
        from.slice(0, 4000).forEach((a, i) => {
          const cs = getComputedStyle(a)
          to[i].setAttribute('style', PROPS.map((p) => p + ':' + cs.getPropertyValue(p)).join(';'))
        })
        copy.setAttribute('width', r.width); copy.setAttribute('height', r.height)
        copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
        const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(copy))
        const img = new Image()
        await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = url })
        g.drawImage(img, 0, 0, cv.width, cv.height)
      }
      const png = cv.toDataURL('image/png')
      if (png.length < 900_000) out[n] = png
    } catch {}
  }
  return out
})()`

const PAGE_TEXT = `(() => {
  const root = document.querySelector('main') || document.body
  const BLOCK = /^(P|DIV|LI|H[1-6]|PRE|TR|TABLE|UL|OL|BLOCKQUOTE|SECTION|ARTICLE|HEADER|FOOTER|FIGURE|HR)$/
  const out = []
  let line = ''
  const flush = () => { if (line.trim()) out.push(line.replace(/\\s+$/, '')); line = '' }
  const walk = (n) => {
    if (n.nodeType === 3) { line += n.nodeValue; return }
    if (n.nodeType !== 1) return
    const el = n
    const tag = el.tagName
    if (el.classList.contains('katex-display') || (el.classList.contains('katex') && !el.closest('.katex-display'))) {
      const tex = el.querySelector('annotation[encoding="application/x-tex"]')?.textContent
      if (tex) {
        if (el.classList.contains('katex-display')) { flush(); out.push('$$' + tex.trim() + '$$') } else line += '$' + tex.trim() + '$'
        return
      }
    }
    // A chart the agent drew (an SVG or a canvas of some size): a marker the answer's picture is fetched for afterwards.
    if ((tag === 'svg' || tag === 'SVG' || tag === 'CANVAS') && !el.closest('button')) {
      const i = ${CHART_LIST}.indexOf(el)
      if (i >= 0) { flush(); out.push('[[chart ' + i + ']]') }
      return
    }
    if (/^(SCRIPT|STYLE|NOSCRIPT|SVG|BUTTON|TEXTAREA|INPUT|NAV|ASIDE)$/.test(tag) || el.hidden || el.getAttribute('aria-hidden') === 'true') return
    // The page's own furniture: side lists, tabs, toolbars, "Claude is typing" status lines.
    if (/^(navigation|complementary|banner|contentinfo|status|tablist|tab|toolbar|menubar|menu|tooltip)$/.test(el.getAttribute('role') || '')) return
    // Only what's drawn: hidden parts and screen-reader-only hints ("Press Space to pick up this channel") aren't the answer.
    const cs = getComputedStyle(el)
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return
    if (cs.position === 'absolute' || cs.position === 'fixed') {
      const r = el.getBoundingClientRect()
      if (r.width <= 2 || r.height <= 2) return
    }
    // A link keeps where it goes (https only), so the notch can open it.
    if (tag === 'A' && /^https:/.test(el.href || '') && (el.innerText || '').trim()) {
      line += '[' + el.innerText.replace(/\\s+/g, ' ').replace(/[\\[\\]]/g, '').trim() + '](' + el.href.replace(/[()\\s]/g, encodeURIComponent) + ')'
      return
    }
    if (tag === 'BR') { flush(); return }
    if (tag === 'HR') { flush(); out.push('---'); return }
    if (tag === 'PRE') { flush(); out.push('\\u0060\\u0060\\u0060'); out.push(...el.innerText.replace(/\\n$/, '').split('\\n')); out.push('\\u0060\\u0060\\u0060'); return }
    if (tag === 'TABLE') {
      flush()
      const rows = [...el.querySelectorAll('tr')]
      rows.forEach((r, i) => {
        const cells = [...r.children].map((c) => c.innerText.replace(/\\s+/g, ' ').replace(/\\|/g, '/').trim())
        out.push('| ' + cells.join(' | ') + ' |')
        if (i === 0) out.push('|' + cells.map(() => ' --- |').join(''))
      })
      return
    }
    if (tag === 'IMG') {
      const src = el.currentSrc || el.src
      if (/^https:/.test(src) && (el.naturalWidth || el.width) >= 120) { flush(); out.push('![' + (el.alt || 'image').replace(/[\\[\\]]/g, '') + '](' + src + ')') }
      return
    }
    const block = BLOCK.test(tag)
    if (block) flush()
    if (/^H[1-6]$/.test(tag)) line += '#'.repeat(Math.min(3, Number(tag[1]))) + ' '
    if (tag === 'LI') line += el.parentElement && el.parentElement.tagName === 'OL' ? ([...el.parentElement.children].indexOf(el) + 1) + '. ' : '- '
    if (tag === 'STRONG' || tag === 'B') { line += '**'; el.childNodes.forEach(walk); line += '**'; return }
    if (tag === 'CODE') { line += '\\u0060' + el.textContent + '\\u0060'; return }
    el.childNodes.forEach(walk)
    if (block) flush()
  }
  walk(root)
  flush()
  return out.join('\\n')
})()`

/**
 * A picture (or PDF) into the agent's own message box, the way the site takes one: its file input when it has one (the
 * page's own upload), else a paste into the box. Only the file the user dropped; nothing else is read or sent.
 */
const ATTACH = (name: string, mime: string, b64: string, how: 'input' | 'paste' | 'drop' = 'input', hidden = false) => `(async () => {
  const bin = atob(${JSON.stringify(b64)})
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  const file = new File([bytes], ${JSON.stringify(name)}, { type: ${JSON.stringify(mime)} })
  const dt = new DataTransfer()
  dt.items.add(file)
  const inputs = [...document.querySelectorAll('input[type="file"]')].filter((i) => !i.disabled)
  const input = inputs.find((i) => !i.accept || i.accept.split(',').some((a) => { a = a.trim(); return a === '*' || a === '*/*' || a === ${JSON.stringify(mime)} || (a.endsWith('/*') && ${JSON.stringify(mime)}.startsWith(a.slice(0, -1))) || ${JSON.stringify(name.toLowerCase())}.endsWith(a.toLowerCase()) }))
  const any = [...document.querySelectorAll('textarea, [contenteditable="true"], [role="textbox"]')]
  const all = any.filter((el) => el.getBoundingClientRect().width > 120)
  all.sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom)
  // A voice call may tuck the chat box away: its box in a form still takes a file.
  const box = all[0] || (${hidden ? 'true' : 'false'} ? any.find((el) => el.closest('form')) : undefined)
  if (${JSON.stringify(how)} === 'input') {
    if (!input) return box ? 'none' : 'nobox'
    input.files = dt.files
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
    return 'input'
  }
  if (!box) return 'nobox'
  box.focus()
  if (${JSON.stringify(how)} === 'paste') {
    box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
    return 'paste'
  }
  // Dropped on the box (and the form around it), the way a person drags a file in.
  const target = box.closest('form') || box.parentElement || box
  for (const type of ['dragenter', 'dragover', 'drop']) target.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }))
  return 'drop'
})()`

/**
 * Signs that a file is in the message box: picture previews, its name on the page, and "remove attachment" buttons.
 * Compared before and after, so an attachment the page shows only as a chip still counts.
 */
const ATTACH_SEEN = (name: string) => `(() => {
  const imgs = document.querySelectorAll('img[src^="blob:"], img[src^="data:image"]').length
  const named = (document.body.innerText || '').toLowerCase().includes(${JSON.stringify(name.toLowerCase())}) ? 1000 : 0
  const removes = [...document.querySelectorAll('button[aria-label], [role="button"][aria-label]')].filter((b) => /remove|delete|discard/i.test(b.getAttribute('aria-label') || '')).length
  return imgs + named + removes * 10
})()`


export type AskStep = 'sending' | 'working'
export type AskResult = { ok: true; reply: string; charts?: Record<number, string> } | { ok: false; why: 'signin' | 'nosend' | 'noanswer' | 'gone' | 'noattach' }

/**
 * One file into the agent's message box, then a check that the page shows it: its upload button's input first, then a
 * paste into the box, then a drop on it (sites take files differently). 'nobox' = no message box at all (signed out).
 */
async function attachFile(wc: Electron.WebContents, file: { name: string; mime: string; b64: string }, alive: () => boolean, roomy?: () => void, hidden = false): Promise<boolean | 'nobox'> {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
  const seen = async () => Number(await wc.executeJavaScript(ATTACH_SEEN(file.name), true).catch(() => 0)) || 0
  const before = await seen()
  let box = false
  for (const how of ['input', 'paste', 'drop'] as const) {
    let res: unknown = 'nobox'
    // A page that just loaded may draw its box a moment later.
    for (let i = 0; i < (box ? 1 : 6) && alive(); i++) {
      roomy?.()
      res = await wc.executeJavaScript(ATTACH(file.name, file.mime, file.b64, how, hidden), true).catch(() => 'nobox')
      if (res !== 'nobox') break
      await wait(600)
    }
    if (res === 'nobox') continue
    box = true
    if (res === 'none') continue
    for (let i = 0; i < (how === 'input' ? 16 : 10) && alive(); i++) {
      await wait(500)
      if ((await seen()) > before) return true
    }
  }
  return box ? false : 'nobox'
}
const ASK_MS = 15 * 60_000

export class PartnerPanel {
  private win: BrowserWindow | null = null
  /** One page per agent (up to three), each kept a while after its panel closes so its answers can still come in. */
  private pages = new Map<string, Page>()
  private shownId: string | null = null
  /** Open (or opening) as far as the user is concerned: set on open, cleared the moment it starts folding away. */
  private opened = false
  private noteHandler: ((id: string, note: PartnerNote) => void) | null = null
  private askHandler: ((id: string, read: AskRead | null) => void) | null = null
  /** The agent waits on you (its own buttons, or a question once it has finished); null = that question went away. */
  onAsk(fn: (id: string, read: AskRead | null) => void): void {
    this.askHandler = fn
  }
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

  /** The panel's window, made hidden the first time (an agent can be asked by voice without it ever showing). */
  private ensureWin(p: Partner): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) return this.win
    const from = this.from()
    const win = this.make('partner', {
      // Phone-sized from the start, so a page asked in the background lays itself out as it would in the panel.
      x: from.x, y: from.y, width: 400, height: 720,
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
    return win
  }

  /** Opens (or re-places) the panel at `to`, growing out of the notch the first time. */
  open(to: Rectangle): void {
    const p = this.current()
    if (!p) return
    this.opened = true
    const wasClosing = this.closing
    this.closing = false
    const fresh = !this.win || this.win.isDestroyed()
    const win = this.ensureWin(p)
    if (fresh) win.once('ready-to-show', () => this.grow(to))
    else if (!win.isVisible() || wasClosing) this.grow(to)
    else this.glide(to, 300, easeGrow)
    this.ensureView(p)
    this.onChange(true)
  }

  /** The web app, made once per agent (switching agents = a new page in that agent's own partition). */
  private ensureView(p: Partner, show = true) {
    const win = this.win
    if (!win || win.isDestroyed()) return
    // Its page is already alive (kept from earlier): bring it to the front, the others step back.
    const had = this.pages.get(p.id)
    if (!show) {
      // Asked by voice in the background: the page is made (or kept) without changing what the panel shows.
      if (had) return
      if (!this.shownId || !this.pages.has(this.shownId)) this.shownId = null
    } else {
      this.shownId = p.id
      if (had) behindPages.delete(had.view.webContents.id)
    }
    for (const [id, pg] of this.pages) {
      if (show) pg.view.setVisible(id === p.id)
      this.watch(id)
    }
    if (had) {
      had.unread = 0
      this.fit()
      // It may have finished loading while it was hidden (a call, an ask): the bar would say "Opening…" for good.
      const h = had.view.webContents
      if (show && !h.isDestroyed()) this.send('partner:page', { loading: h.isLoading(), canBack: h.navigationHistory.canGoBack() })
      return
    }
    const view = new WebContentsView({ webPreferences: { partition: partition(p), sandbox: true, contextIsolation: true, preload: path.join(__dirname, '../preload/partner.js') } })
    view.setBorderRadius?.(14)
    this.pages.set(p.id, { view, idle: null, watch: null, busy: false, unread: 0, asking: 0 })
    // Asked in the background: it goes under the page you may have open, visible to itself. A view that starts hidden has no
    // size, so its message box couldn't be found and a signed-in agent answered "sign in" (once another chat had been opened).
    if (show) win.contentView.addChildView(view)
    else {
      win.contentView.addChildView(view, 0)
      const id = view.webContents.id
      behindPages.add(id)
      view.webContents.once('destroyed', () => behindPages.delete(id))
      this.watch(p.id)
    }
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
    // A school or work sign-in (ChatGPT Edu, a company's Okta) goes through its own sites: those steps stay too.
    handlePopups(wc, (url) => staysInPanel(p, url) || signInStep(p.url, wc.getURL(), url), partition(p), { alwaysOnTop: true })
    wc.on('will-navigate', (e, url) => {
      if (staysInPanel(p, url) || url.startsWith(this.urlFor(p)) || signInStep(p.url, wc.getURL(), url)) return
      e.preventDefault()
      if (/^https?:/.test(url)) void shell.openExternal(url)
    })
    const state = (loading: boolean) => this.shownId === p.id && this.send('partner:page', { loading, canBack: wc.navigationHistory.canGoBack() })
    wc.on('did-start-loading', () => {
      if (this.shownId === p.id && this.isOpen) view.setVisible(true)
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
    if (!pg.idle && !pg.asking) this.dropLater(id)
    if (pg.watch) return
    pg.watch = setInterval(() => {
      const wc = pg.view.webContents
      if (wc.isDestroyed()) return
      void wc.executeJavaScript(ASK_SCAN, true).then((r: unknown) => {
        const scan = (r ?? {}) as { busy?: boolean; lines?: string[]; buttons?: string[]; near?: string[] }
        const was = pg.busy
        // During our own ask (and a scan that started before it ended) the answer is read by the ask, never as news.
        const ours = pg.asking || Date.now() - (pg.askEnded ?? 0) < 6000
        pg.busy = scan.busy === true && !ours
        const finished = was && !pg.busy
        // What it waits on you for: its own buttons at any time; a question in words only once it has finished (an old
        // question further up the chat never counts), kept while it stays the last thing it said.
        const read = classifyPageAsk({ lines: (scan.lines ?? []).map(String), near: (scan.near ?? []).map(String), buttons: (scan.buttons ?? []).map(String), idle: !pg.busy && (finished || Boolean(pg.askKey)) })
        const key = read ? askKey(read) : ''
        // A question in words during your own ask comes back as that ask's answer instead.
        if (key !== (pg.askKey ?? '') && !(read && read.kind !== 'approval' && pg.asking)) {
          pg.askKey = key
          if (!this.looking(id)) this.askHandler?.(id, read)
        }
        // It finished: the idle clock starts over so the answer is still there when you open it.
        if (finished && !this.looking(id) && !pg.asking) {
          this.dropLater(id)
          // What it posted, whole, so the notch and the feed can show it (not just "answered").
          if (!read) void wc.executeJavaScript(NEWEST_TEXT, true).then((t: unknown) => String(t ?? ''), () => '').then((body) => this.noteHandler?.(id, { kind: 'answered', ...(body ? { body } : {}) }))
        }
      }, () => {})
    }, 2000)
  }

  /**
   * Presses the agent's own button (exactly that label) in its page, only while the same question still shows there.
   * 'gone': the page or the question isn't there any more, so nothing was pressed.
   */
  async pressAsk(id: string, label: string, buttons: string[], question: string): Promise<'pressed' | 'gone'> {
    const pg = this.pages.get(id)
    const wc = pg?.view.webContents
    if (!pg || !wc || wc.isDestroyed()) return 'gone'
    const r = await wc.executeJavaScript(askPress(label, buttons, question), true).catch(() => 'gone')
    if (r === 'pressed') {
      // The key stays: buttons still fading out on the next scan mustn't raise the same question again.
      // It carries on: the watcher sees it working (its Stop button) and tells you when it's done.
      if (!this.looking(id)) this.dropLater(id)
      return 'pressed'
    }
    return 'gone'
  }

  /** The idle clock: a page whose agent is still working (Duet can browse for half an hour) is never dropped. */
  private dropLater(id: string) {
    const pg = this.pages.get(id)
    if (!pg) return
    if (pg.idle) clearTimeout(pg.idle)
    pg.idle = setTimeout(() => {
      pg.idle = null
      // Still working, an ask or a call of ours going on, a question waiting for you, open in front of you, or a chat a
      // follow-up may still go to: never closed under it.
      const keep = pg.busy || pg.asking || Boolean(pg.askKey) || this.looking(id) || (pg.keepUntil ?? 0) > Date.now()
      if (keep && this.pages.get(id) === pg) this.dropLater(id)
      else this.drop(id)
    }, IDLE_MS)
  }

  /** Frees one agent's page (the sign-in stays in its partition). */
  private drop(id: string, removeFromWindow = true) {
    const pg = this.pages.get(id)
    if (!pg) return
    if (pg.watch) clearInterval(pg.watch)
    if (pg.idle) clearTimeout(pg.idle)
    // A call in this page ends with it (its poll would otherwise spin on a closed page and the bar stay "live").
    const c = this.call
    if (c?.id === id) {
      this.call = null
      if (c.poll) clearInterval(c.poll)
      micPages.delete(c.wc.id)
      c.onStep('ended')
    }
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

  /**
   * Talking to the agent by voice ("Hey Claude, …"): the words go into its own chat in the background (the panel stays
   * as it is) and Send is pressed; then the page is read until the answer after those words stops changing and its Stop
   * button is gone. Only that answer is returned; nothing else on the page is kept.
   */
  async ask(p: Partner, text: string, onStep: (s: AskStep) => void, signal?: AbortSignal, opts: { files?: string[]; newChat?: boolean } = {}): Promise<AskResult> {
    const win = this.ensureWin(p)
    // A panel that was opened and folded away is left notch-sized and hidden: give the hidden page its phone size back,
    // or it has no room for its message box (it read as "sign in first"). Checked again before each try: a panel still
    // folding away when the ask starts shrinks after it.
    const roomy = () => {
      if (win.isDestroyed() || win.isVisible()) return
      const [w, h] = win.getContentSize()
      if (w >= 360 && h >= 500) return
      const from = this.from()
      win.setResizable(true)
      win.setBounds({ x: Math.round(from.x), y: Math.round(from.y), width: 400, height: 720 })
      win.setResizable(false)
      this.fit()
    }
    roomy()
    this.ensureView(p, false)
    this.fit()
    const pg = this.pages.get(p.id)
    const wc = pg?.view.webContents
    if (!pg || !wc || wc.isDestroyed()) return { ok: false, why: 'gone' }
    pg.asking++
    if (pg.idle) clearTimeout(pg.idle)
    pg.idle = null
    wc.setBackgroundThrottling(false)
    const alive = () => !wc.isDestroyed() && this.pages.get(p.id) === pg && !signal?.aborted
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
    // The answer's charts, as pictures (at most 3); shown in the notch only, never sent anywhere or kept.
    const chartsOf = async (reply: string): Promise<Record<number, string>> => {
      const nums = chartNumbers(reply).slice(0, 3)
      if (!nums.length || wc.isDestroyed()) return {}
      const got = await wc.executeJavaScript(CHARTS(nums), true).catch(() => ({}))
      const out: Record<number, string> = {}
      for (const [k, v] of Object.entries((got ?? {}) as Record<string, unknown>)) if (typeof v === 'string' && v.startsWith('data:image/png;base64,')) out[Number(k)] = v
      return out
    }
    try {
      onStep('sending')
      const loaded = () => new Promise<void>((r) => { const t = setTimeout(r, 20_000); wc.once('did-stop-loading', () => { clearTimeout(t); r() }) })
      // A new subject (a picture, or after a quiet while) starts a fresh chat; a follow-up stays in the one it's in.
      // Never reload a chat you have open in front of you (you may be mid-conversation there).
      if (opts.newChat && !this.looking(p.id) && wc.getURL() && !wc.isLoading()) {
        void wc.loadURL(this.urlFor(p)).catch(() => null)
        await loaded()
        await wait(800)
      } else if (wc.isLoading() || !wc.getURL()) await loaded()
      // The dropped pictures go in first, then we wait (up to 15 s) for the page to show them before typing.
      // A file the page never showed means nothing is sent: the words alone ("help me remember these") make no sense.
      for (const f of opts.files ?? []) {
        if (!alive()) break
        const file = readAttachment(f)
        if (!file) return { ok: false, why: 'noattach' }
        const got = await attachFile(wc, file, alive, roomy)
        if (got === 'nobox') return { ok: false, why: 'signin' }
        if (!got) return { ok: false, why: alive() ? 'noattach' : 'gone' }
        await wait(900)
      }
      let sent: unknown = 'nobox'
      // A page that just loaded may draw its box a moment later.
      for (let i = 0; i < 8 && alive(); i++) {
        roomy()
        sent = await wc.executeJavaScript(SUBMIT(text), true).catch(() => 'nobox')
        // Still uploading a picture: its Send button waits; try again in a moment rather than pressing Return.
        if (sent === 'nosend' && opts.files?.length && i < 7) {
          await wait(1500)
          continue
        }
        if (sent !== 'nobox') break
        await wait(600)
      }
      if (!alive()) return { ok: false, why: 'gone' }
      if (sent === 'nobox') return { ok: false, why: 'signin' }
      if (sent === 'nosend') {
        wc.sendInputEvent({ type: 'keyDown', keyCode: 'Return' })
        wc.sendInputEvent({ type: 'char', keyCode: '\r' })
        wc.sendInputEvent({ type: 'keyUp', keyCode: 'Return' })
      }
      onStep('working')
      const t0 = Date.now()
      let sawBusy = false
      let last = ''
      let changed = Date.now()
      while (alive() && Date.now() - t0 < ASK_MS) {
        await wait(1000)
        if (!alive()) break
        // A Stop button, or (for the first 3 minutes) a "… is typing" line: a page that keeps such a line up forever can't
        // hold the answer back for good.
        const busy = (await wc.executeJavaScript(BUSY, true).catch(() => false)) === true ||
          (Date.now() - t0 < 180_000 && (await wc.executeJavaScript(TYPING, true).catch(() => false)) === true)
        const page = await wc.executeJavaScript(PAGE_TEXT, true).catch(() => '')
        const reply = replyAfterPrompt(typeof page === 'string' ? page : '', text)
        if (busy) sawBusy = true
        if (busy || reply !== last) changed = Date.now()
        last = reply
        // Done: the Stop button went away (or never showed) and the answer sat still for a moment.
        if (reply && !busy && Date.now() - changed > (sawBusy ? 1500 : 5000)) return { ok: true, reply, charts: await chartsOf(reply) }
        // The words never showed up and nothing is working on them: the send didn't take.
        if (!sawBusy && !reply && Date.now() - t0 > 45_000) {
          const shown = squashed(typeof page === 'string' ? page : '').includes(squashed(text).slice(0, 40))
          if (!shown) return { ok: false, why: 'nosend' }
        }
      }
      return last && alive() ? { ok: true, reply: last, charts: await chartsOf(last) } : { ok: false, why: alive() ? 'noanswer' : 'gone' }
    } finally {
      // A count, not a flag: a second ask to the same agent starting before this one wound down stays "ours".
      pg.asking = Math.max(0, pg.asking - 1)
      // Its answer was already read here: the watcher mustn't count the same finish as news.
      pg.busy = false
      pg.askEnded = Date.now()
      if (!wc.isDestroyed()) wc.setBackgroundThrottling(true)
      // A follow-up within SAME_CHAT_MS goes into this same chat: the page stays that long (a fresh one opens a new chat).
      pg.keepUntil = Date.now() + KEEP_CHAT_MS
      if (this.pages.get(p.id) === pg && !this.looking(p.id)) this.dropLater(p.id)
    }
  }

  /** The call going on (one at a time). */
  private call: { id: string; wc: Electron.WebContents; poll: ReturnType<typeof setInterval> | null; live: boolean; lostAt: number; onStep: (step: 'live' | 'ended') => void } | null = null
  /** The call's sound for the notch (set by index.ts). */
  levelHandler: ((l: { you: number; agent: number }) => void) | null = null

  /**
   * A live voice call with the agent: its own page (made hidden, at phone size, if it isn't open) gets the mic for the
   * call only, Watson taps the call's sound (levels only, for the notch), then presses the site's own voice button.
   * `onStep` hears 'live' once the site shows its end-call control, and 'ended' when the call is over on the site's side.
   */
  async startCall(p: Partner, onStep: (step: 'live' | 'ended') => void): Promise<{ ok: true } | { ok: false; why: 'signin' | 'novoice' | 'gone' }> {
    await this.endCall()
    const win = this.ensureWin(p)
    if (!win.isVisible()) {
      const [w, h] = win.getContentSize()
      if (w < 360 || h < 500) {
        const from = this.from()
        win.setResizable(true)
        win.setBounds({ x: Math.round(from.x), y: Math.round(from.y), width: 400, height: 720 })
        win.setResizable(false)
      }
    }
    this.ensureView(p, false)
    this.fit()
    const pg = this.pages.get(p.id)
    const wc = pg?.view.webContents
    if (!pg || !wc || wc.isDestroyed()) return { ok: false, why: 'gone' }
    if (pg.idle) clearTimeout(pg.idle)
    pg.idle = null
    pg.asking++
    wc.setBackgroundThrottling(false)
    wc.setAudioMuted(false)
    micPages.add(wc.id)
    this.call = { id: p.id, wc, poll: null, live: false, lostAt: 0, onStep }
    const startedAt = Date.now()
    const mine = this.call
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
    if (wc.isLoading() || !wc.getURL()) await new Promise<void>((r) => { const t = setTimeout(r, 20_000); wc.once('did-stop-loading', () => { clearTimeout(t); r() }) })
    let got: unknown = 'nobutton'
    for (let i = 0; i < 10 && this.call === mine && !wc.isDestroyed(); i++) {
      await wc.executeJavaScript(VOICE_PREP, true).catch(() => null)
      got = await wc.executeJavaScript(VOICE_START, true).catch(() => 'nobutton')
      if (got === 'clicked' || got === 'nobox') break
      await wait(600)
    }
    if (this.call !== mine || wc.isDestroyed()) return { ok: false, why: 'gone' }
    if (got !== 'clicked') {
      await this.endCall()
      return { ok: false, why: got === 'nobox' ? 'signin' : 'novoice' }
    }
    // Watch the call: live once the site shows its end control; over when that control goes for good.
    mine.poll = setInterval(async () => {
      if (this.call !== mine || wc.isDestroyed()) return
      // Pressed its voice button but the call never came up (a stalled voice mode): don't sit on "Calling…" forever.
      if (!mine.live && Date.now() - startedAt > 25_000) {
        void this.endCall()
        return onStep('ended')
      }
      const inCall = (await wc.executeJavaScript(VOICE_STATE, true).catch(() => false)) === true
      if (inCall) {
        mine.lostAt = 0
        if (!mine.live) {
          mine.live = true
          onStep('live')
        }
      } else if (mine.live) {
        if (!mine.lostAt) mine.lostAt = Date.now()
        else if (Date.now() - mine.lostAt > 1500) {
          void this.endCall()
          onStep('ended')
        }
      }
    }, 500)
    return { ok: true }
  }

  /**
   * Loads the agent's page hidden (so a call or a question starts fast) and looks for its own voice-mode button without
   * pressing it: 'voice' = it has one, 'novoice' = its site has none, 'nobox' = no chat at all (signed out).
   */
  async probeVoice(p: Partner): Promise<'voice' | 'novoice' | 'nobox' | 'signin' | 'gone'> {
    const win = this.ensureWin(p)
    if (!win.isVisible()) {
      const [w, h] = win.getContentSize()
      if (w < 360 || h < 500) {
        const from = this.from()
        win.setResizable(true)
        win.setBounds({ x: Math.round(from.x), y: Math.round(from.y), width: 400, height: 720 })
        win.setResizable(false)
      }
    }
    this.ensureView(p, false)
    this.fit()
    const pg = this.pages.get(p.id)
    const wc = pg?.view.webContents
    if (!pg || !wc || wc.isDestroyed()) return 'gone'
    if (wc.isLoading() || !wc.getURL()) await new Promise<void>((r) => { const t = setTimeout(r, 20_000); wc.once('did-stop-loading', () => { clearTimeout(t); r() }) })
    let got: unknown = 'novoice'
    for (let i = 0; i < 8 && !wc.isDestroyed(); i++) {
      got = await wc.executeJavaScript(VOICE_FIND, true).catch(() => 'novoice')
      if (got === 'voice') break
      await new Promise((r) => setTimeout(r, 500))
    }
    if (this.pages.get(p.id) === pg && !pg.asking && !this.looking(p.id)) this.dropLater(p.id)
    return got === 'voice' || got === 'nobox' || got === 'signin' ? got : 'novoice'
  }

  /** Hangs up: the site's own end button, then every mic track stops and the page loses the mic. */
  async endCall(): Promise<void> {
    const c = this.call
    if (!c) return
    this.call = null
    if (c.poll) clearInterval(c.poll)
    micPages.delete(c.wc.id)
    if (!c.wc.isDestroyed()) {
      await c.wc.executeJavaScript(VOICE_END, true).catch(() => null)
      c.wc.setBackgroundThrottling(true)
      // Nothing more from the call is heard once you've hung up (a site still finishing its sentence), for a moment.
      c.wc.setAudioMuted(true)
      const wc = c.wc
      setTimeout(() => !wc.isDestroyed() && wc.setAudioMuted(false), 3000)
    }
    const pg = this.pages.get(c.id)
    if (pg) {
      pg.asking = Math.max(0, pg.asking - 1)
      if (!this.looking(c.id)) this.dropLater(c.id)
    }
  }

  /** Mutes or unmutes your mic in the call (the tracks Watson saw the site open). */
  /**
   * During a call: a picture into the agent's own chat (its file input, then Send with one short line), so it can see
   * what you're talking about. The voice keeps going; nothing is read back. False when its page shows no box for it.
   */
  async showInCall(file: string, text: string): Promise<true | 'nocall' | 'nofile' | 'noattach' | 'nobox' | 'nosend'> {
    const c = this.call
    if (!c || c.wc.isDestroyed()) return 'nocall'
    const wc = c.wc
    const pic = readAttachment(file)
    if (!pic) return 'nofile'
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
    const alive = () => !wc.isDestroyed() && this.call === c
    // Voice screens often hide the chat box while the call runs; its file input and box are still on the page.
    const got = await attachFile(wc, pic, alive, undefined, true)
    if (!alive()) return 'nocall'
    if (got !== true) return got === 'nobox' ? 'nobox' : 'noattach'
    await wait(700)
    let sent: unknown = 'nobox'
    for (let i = 0; i < 8 && alive(); i++) {
      sent = await wc.executeJavaScript(SUBMIT(text, true), true).catch(() => 'nobox')
      if (sent === 'nosend' && i < 7) {
        await wait(1500)
        continue
      }
      if (sent !== 'nobox') break
      await wait(500)
    }
    if (!alive()) return 'nocall'
    return sent === 'sent' ? true : sent === 'nosend' ? 'nosend' : 'nobox'
  }

  async muteCall(on: boolean): Promise<void> {
    const c = this.call
    if (c && !c.wc.isDestroyed()) await c.wc.executeJavaScript(`window.__wv && window.__wv.mute(${on ? 'true' : 'false'})`, true).catch(() => null)
  }

  /** A level message from a page: passed on only from the page in the call. */
  levelFrom(wcId: number, you: number, agent: number): void {
    if (this.call && this.call.wc.id === wcId) this.levelHandler?.({ you, agent })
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

/**
 * Before the call (in the page's own world): the page counts as visible and focused (a hidden page's voice mode may pause
 * itself), and the call's sound is measured: the mic the site opens (you) and the audio it plays or receives (the agent).
 * Only two levels leave the page, a dozen times a second, while the call is on. Nothing is recorded or kept.
 */
const VOICE_PREP = `(() => {
  if (window.__wv) return 'ok'
  const W = window.__wv = { on: false, muted: false, streams: [], you: 0, agent: 0, pcs: [], pcSeen: false }
  try {
    Object.defineProperty(document, 'visibilityState', { get: () => 'visible', configurable: true })
    Object.defineProperty(document, 'hidden', { get: () => false, configurable: true })
    document.hasFocus = () => true
  } catch {}
  let ctx = null
  const ac = () => { if (!ctx) ctx = new AudioContext(); if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return ctx }
  const tap = (stream, who) => {
    try {
      const a = ac(); const src = a.createMediaStreamSource(stream); const an = a.createAnalyser(); an.fftSize = 512; src.connect(an)
      const buf = new Float32Array(an.fftSize)
      const loop = () => { if (!stream.active) { W[who] = 0; return } an.getFloatTimeDomainData(buf); let s = 0; for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i]; W[who] = Math.sqrt(s / buf.length); setTimeout(loop, 50) }
      loop()
    } catch {}
  }
  W.mute = (m) => { W.muted = m; for (const s of W.streams) for (const t of s.getAudioTracks()) t.enabled = !m }
  const md = navigator.mediaDevices
  if (md && md.getUserMedia) {
    const gum = md.getUserMedia.bind(md)
    md.getUserMedia = async (c) => { const s = await gum(c); if (s.getAudioTracks().length) { W.streams.push(s); W.mute(W.muted); tap(s, 'you') } return s }
  }
  const PC = window.RTCPeerConnection
  if (PC) {
    const Wrapped = function (...a) { const pc = new PC(...a); W.pcs.push(pc); pc.addEventListener('connectionstatechange', () => { if (pc.connectionState === 'connected') W.pcSeen = true }); pc.addEventListener('track', (e) => { if (e.track && e.track.kind === 'audio') tap(e.streams && e.streams[0] ? e.streams[0] : new MediaStream([e.track]), 'agent') }); return pc }
    Wrapped.prototype = PC.prototype
    Object.setPrototypeOf(Wrapped, PC)
    window.RTCPeerConnection = Wrapped
  }
  const play = HTMLMediaElement.prototype.play
  HTMLMediaElement.prototype.play = function () {
    try { if (!this.__wvTap && this.captureStream) { this.__wvTap = true; const el = this; setTimeout(() => { try { const s = el.captureStream(); if (s.getAudioTracks().length) tap(s, 'agent') } catch {} }, 0) } } catch {}
    return play.apply(this, arguments)
  }
  setInterval(() => { if (W.on) window.postMessage({ __watsonLevel: { you: W.muted ? 0 : W.you, agent: W.agent } }, '*') }, 80)
  return 'ok'
})()`

const VOICE_LABEL = `const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 }
  const label = (el) => ((el.getAttribute('aria-label') || '') + ' ' + (el.getAttribute('title') || '') + ' ' + (el.getAttribute('data-testid') || '')).toLowerCase()
  const buttons = () => [...document.querySelectorAll('button,[role="button"]')].filter(vis)
  // The site's signed-out view (ChatGPT shows a chat box but "Log in" / "Sign up" and no voice mode): not "no voice mode".
  const signedOut = () => [...document.querySelectorAll('button,a,[role="button"]')].filter(vis).some((b) => /^(log ?in|sign ?in|sign ?up( for free)?|get started)$/i.test((b.textContent || '').trim()))
  const END = /(end|stop|exit|leave|hang ?up|close)[ -]?(the )?(voice|call|conversation)|voice[- ]?mode[- ]?(end|stop|exit)|^\\s*end\\s*$|hang ?up/`

/** The site's own voice-mode button, pressed (never a dictation or "transcribe" button). 'nobox': no chat at all (signed out). */
const VOICE_START = `(() => {
  ${VOICE_LABEL}
  const box = document.querySelector('textarea, [contenteditable="true"], [role="textbox"]')
  const all = buttons()
  const want = all.find((b) => { const l = label(b); return /(speech-button|voice[- ]?mode|start voice|use voice|enter voice|voice chat|talk (to|with)|start (a )?call|voice conversation)/.test(l) && !/(dictat|transcri|end|stop|exit|close)/.test(l) })
  if (!want) return box && !signedOut() ? 'nobutton' : 'nobox'
  const W = window.__wv
  W.on = true; W.pcs = []; W.pcSeen = false; W.endSeen = false
  want.click()
  return 'clicked'
})()`

/** Whether the site has its own voice-mode button (never pressed here). */
const VOICE_FIND = `(() => {
  ${VOICE_LABEL}
  const box = document.querySelector('textarea, [contenteditable="true"], [role="textbox"]')
  const has = buttons().some((b) => { const l = label(b); return /(speech-button|voice[- ]?mode|start voice|use voice|enter voice|voice chat|talk (to|with)|start (a )?call|voice conversation)/.test(l) && !/(dictat|transcri|end|stop|exit|close)/.test(l) })
  return has ? 'voice' : signedOut() ? 'signin' : box ? 'novoice' : 'nobox'
})()`

/** In a call: the site shows a control that ends it, or the mic it opened for the call is still live. */
const VOICE_STATE = `(() => {
  ${VOICE_LABEL}
  const W = window.__wv
  // The call's own connection closed (the agent hung up, or the site ended voice mode): over, even if a mic track lingers.
  const pcs = (W && W.pcs) || []
  if (W && W.pcSeen && !pcs.some((pc) => pc.connectionState === 'connected' || pc.connectionState === 'connecting')) return false
  const end = buttons().some((b) => END.test(label(b)) || END.test((b.textContent || '').toLowerCase().trim()))
  if (end && W) W.endSeen = true
  // Its end control went and its start-voice button is back: the site left voice mode.
  if (!end && W && W.endSeen && buttons().some((b) => { const l = label(b); return /(speech-button|voice[- ]?mode|start voice|use voice|enter voice|voice chat|talk (to|with)|start (a )?call|voice conversation)/.test(l) && !/(dictat|transcri|end|stop|exit|close)/.test(l) })) return false
  const mic = Boolean(W && W.on && W.streams.some((s) => s.active && s.getAudioTracks().some((t) => t.readyState === 'live')))
  return mic || end
})()`

/** Hang up: the site's end control, then any mic track the site opened is stopped (the mic light goes off). */
const VOICE_END = `(() => {
  ${VOICE_LABEL}
  const end = buttons().find((b) => END.test(label(b)) || END.test((b.textContent || '').toLowerCase().trim()))
  if (end) end.click()
  else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))
  const W = window.__wv
  if (W) { W.on = false; setTimeout(() => { for (const s of W.streams) for (const t of s.getTracks()) t.stop(); W.streams = [] }, 400) }
  return end ? 'ended' : 'stopped'
})()`

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', pdf: 'application/pdf', txt: 'text/plain', csv: 'text/csv' }
/** A dropped file for an agent's chat: pictures, PDFs and plain text only, at most 20 MB. */
function readAttachment(file: string): { name: string; mime: string; b64: string } | null {
  try {
    const ext = path.extname(file).slice(1).toLowerCase()
    const mime = MIME[ext]
    if (!mime) return null
    const st = fs.statSync(file)
    if (!st.isFile() || st.size > 20 * 1024 * 1024) return null
    return { name: path.basename(file), mime, b64: fs.readFileSync(file).toString('base64') }
  } catch {
    return null
  }
}
