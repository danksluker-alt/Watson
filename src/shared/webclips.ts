// Website widgets: an area of a page the user signed in to in Watson's own browser window, shown live
// on the dashboard and readable as text. Pure helpers (presets, addresses, page state, the text in
// an area) shared by the main process, the gallery and the tests. No runtime imports.

export type ClipRect = { x: number; y: number; w: number; h: number }

export type WebPreset = {
  id: string
  name: string
  /** The page to open; "{}" is filled in from what the user types (see `ask`). */
  url: string
  /** What the user types first: a school's Canvas address, a page, a flight, a team, any address. */
  ask?: { kind: 'canvas' | 'url' | 'flight' | 'team'; placeholder: string; optional?: boolean }
  /** The area to pick, shown in the sign-in window ("Select your To Do list"). */
  area?: string
  /** Under "More" in the gallery. */
  more?: boolean
  /** Needs an account: a page asking to log in (and offering no way out) counts as signed out. */
  signin?: boolean
  /** Where the area usually is (CSS selectors, tried in order) when Watson picks it by itself. */
  selectors?: string[]
  /** Other names people say for it ("calendar", "email"). */
  aliases?: string[]
  /** Fallback icon (the gallery draws real logos for known sites, and the site's own icon for others): two gradient stops and a short glyph. */
  colors: [string, string]
  glyph: string
}

export const WEB_PRESETS: WebPreset[] = [
  { id: 'canvas', name: 'Canvas', url: '{}', ask: { kind: 'canvas', placeholder: 'school.instructure.com' }, area: 'To Do', signin: true, selectors: ['.Sidebar__TodoListContainer', '#right-side .todo-list', '.todo-list', '.to-do-list'], aliases: ['canvas lms', 'instructure'], colors: ['#f25c54', '#c62f2f'], glyph: 'C' },
  { id: 'gcal', name: 'Google Calendar', url: 'https://calendar.google.com/calendar/r/day', area: 'Today', signin: true, selectors: ['[role="main"]'], aliases: ['calendar', 'gcal'], colors: ['#4c8bf5', '#1a5fd6'], glyph: '31' },
  { id: 'gmail', name: 'Gmail', url: 'https://mail.google.com/mail/u/0/#inbox', area: 'Inbox', signin: true, selectors: ['[role="main"]'], aliases: ['email', 'inbox', 'google mail'], colors: ['#f0605a', '#c5221f'], glyph: 'M' },
  { id: 'github', name: 'GitHub', url: 'https://github.com/notifications', area: 'Notifications', signin: true, selectors: ['.notifications-list', '.js-notifications-list'], aliases: ['git hub'], colors: ['#3a3f47', '#16191d'], glyph: 'GH' },
  { id: 'notion', name: 'Notion', url: '{}', ask: { kind: 'url', placeholder: 'notion.so/your-page' }, signin: true, colors: ['#ffffff', '#e8e8e8'], glyph: 'N' },
  { id: 'youtube', name: 'YouTube', url: 'https://www.youtube.com/feed/subscriptions', area: 'Subscriptions', signin: true, aliases: ['you tube'], colors: ['#ff4b42', '#d20f0f'], glyph: '▶' },
  { id: 'hills', name: 'Hills', url: 'https://hills-app-production.up.railway.app/home', area: 'Overview', signin: true, aliases: ['hills app', 'hills finances'], colors: ['#3fbf8f', '#1f8a64'], glyph: 'H' },
  { id: 'tesla', name: 'Tesla', url: 'https://www.tesla.com/teslaaccount', area: 'Your car', signin: true, more: true, colors: ['#e82127', '#a8141a'], glyph: 'T' },
  { id: 'robinhood', name: 'Robinhood', url: 'https://robinhood.com/', area: 'Portfolio', signin: true, more: true, colors: ['#35d07f', '#0f9d58'], glyph: 'R' },
  { id: 'strava', name: 'Strava', url: 'https://www.strava.com/dashboard', area: 'Your week', signin: true, more: true, colors: ['#ff7a2f', '#e8530e'], glyph: 'S' },
  { id: 'duolingo', name: 'Duolingo', url: 'https://www.duolingo.com/learn', area: 'Streak', signin: true, more: true, colors: ['#7ed957', '#4caf2a'], glyph: 'D' },
  { id: 'espn', name: 'ESPN Scores', url: 'https://www.espn.com/search/_/q/{}', ask: { kind: 'team', placeholder: 'Team (optional)', optional: true }, area: 'Scores', more: true, aliases: ['espn', 'scores', 'sports scores'], colors: ['#e2363c', '#a8161b'], glyph: 'E' },
  { id: 'hn', name: 'Hacker News', url: 'https://news.ycombinator.com/', area: 'Top stories', more: true, selectors: ['table.itemlist', '#bigbox'], aliases: ['hackernews', 'ycombinator'], colors: ['#ff8a3d', '#f25f0a'], glyph: 'Y' },
  { id: 'flight', name: 'Flight Status', url: 'https://www.flightaware.com/live/flight/{}', ask: { kind: 'flight', placeholder: 'Flight, e.g. UA 123' }, area: 'Status', more: true, aliases: ['flight', 'my flight'], colors: ['#3f7fd8', '#1d4f9c'], glyph: '✈' },
  { id: 'package', name: 'Package Tracking', url: '{}', ask: { kind: 'url', placeholder: 'Tracking page address' }, area: 'Status', more: true, aliases: ['package', 'tracking', 'delivery'], colors: ['#b08453', '#7d5a33'], glyph: '▣' },
  { id: 'any', name: 'Any Website', url: '{}', ask: { kind: 'url', placeholder: 'Website address' }, colors: ['#8e8e93', '#5a5a5f'], glyph: '◎' },
]

export const presetOf = (id: string | undefined) => WEB_PRESETS.find((p) => p.id === id)

const isHost = (h: string) => /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(h) || /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(h)

/** "example.com/x" → "https://example.com/x"; only http(s) addresses with a real host. */
export function normalizeUrl(input: string): string | null {
  let v = input.trim()
  if (!v || /\s/.test(v)) return null
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(v) && !/^(javascript|data|file|mailto|about|blob|vbscript):/i.test(v)) v = `${/^(localhost|127\.0\.0\.1)(:|\/|$)/i.test(v) ? 'http' : 'https'}://${v}`
  try {
    const u = new URL(v)
    if (!/^https?:$/.test(u.protocol) || !isHost(u.hostname) || u.username || u.password) return null
    return u.toString()
  } catch {
    return null
  }
}

/** The address for a preset and what the user typed (null: not usable yet). */
export function presetUrl(p: WebPreset, typed = ''): string | null {
  const t = typed.trim()
  if (!p.ask) return p.url
  if (!t) return p.ask.optional ? p.url.replace('search/_/q/{}', 'scores') : null
  switch (p.ask.kind) {
    case 'canvas':
      // "byu" → byu.instructure.com; a full address as given.
      return normalizeUrl(/^[a-z0-9-]+$/i.test(t) ? `${t}.instructure.com` : t)
    case 'flight': {
      const f = t.toUpperCase().replace(/[^A-Z0-9]/g, '')
      return /^[A-Z0-9]{2,3}\d{1,4}$/.test(f) ? p.url.replace('{}', f) : null
    }
    case 'team':
      return p.url.replace('{}', encodeURIComponent(t))
    default:
      return normalizeUrl(t)
  }
}

/** A short name for an address ("canvas.byu.edu" → "canvas.byu.edu", without "www."). */
export const hostName = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** "x,y,w,h" (page pixels) ↔ a rect; "page" is the whole visible page (unset: no area picked yet). */
export const rectToParam = (r: ClipRect | null) => (r ? [r.x, r.y, r.w, r.h].map((n) => Math.round(n)).join(',') : 'page')
export function rectFromParam(v: string | undefined): ClipRect | null {
  const n = (v ?? '').split(',').map(Number)
  return n.length === 4 && n.every((x) => Number.isFinite(x)) && n[2] >= 8 && n[3] >= 8 ? { x: n[0], y: n[1], w: n[2], h: n[3] } : null
}

/** What a loaded page is: the content, a sign-in page, or Google refusing embedded sign-in. */
/**
 * A site address without a session code in its first folder (BYU Learning Suite: learningsuite.byu.edu/.IqAf/student/…):
 * that code expires, and the saved address then only ever shows a sign-in page. Without it the site signs in again
 * from its own cookie and adds a fresh one. Anything else is returned unchanged.
 */
export function withoutSessionKey(url: string): string {
  try {
    const u = new URL(url)
    const path = u.pathname.replace(/^\/\.[A-Za-z0-9_-]{2,12}(?=\/|$)/, '')
    if (path === u.pathname) return url
    u.pathname = path || '/'
    return u.toString()
  } catch {
    return url
  }
}

export function pageState(p: { url: string; text: string; password: boolean }): 'ok' | 'signin' | 'blocked' {
  let host = ''
  let path = ''
  try {
    const u = new URL(p.url)
    host = u.hostname
    path = u.pathname
  } catch {
    /* about:blank and the like */
  }
  if (/(^|\.)accounts\.google\.com$/.test(host) && /browser or app may not be secure|couldn.t sign you in/i.test(p.text)) return 'blocked'
  if (p.password) return 'signin'
  if (/^(accounts|login|signin|auth|sso)\./i.test(host) || /\/(login|log-in|signin|sign-in|sign_in|session|sessions\/new|auth|sso)(\/|$)/i.test(path)) return 'signin'
  return 'ok'
}

/** A piece of text on the page and where it is (page pixels), as the page script reports it. */
export type TextBox = { t: string; x: number; y: number; w: number; h: number }

/**
 * The text inside an area, in reading order: boxes whose centre is inside, grouped into lines by
 * their top, joined, repeats dropped, clipped to `max` characters.
 */
export function textInRect(boxes: TextBox[], rect: ClipRect | null, max = 3000): string {
  const inside = boxes.filter((b) => {
    const t = b.t.replace(/\s+/g, ' ').trim()
    if (!t || b.w <= 0 || b.h <= 0) return false
    if (!rect) return true
    const cx = b.x + b.w / 2
    const cy = b.y + b.h / 2
    return cx >= rect.x && cx <= rect.x + rect.w && cy >= rect.y && cy <= rect.y + rect.h
  })
  inside.sort((a, b) => a.y - b.y || a.x - b.x)
  const lines: { y: number; parts: TextBox[] }[] = []
  for (const b of inside) {
    const last = lines[lines.length - 1]
    if (last && Math.abs(b.y - last.y) <= Math.max(4, b.h * 0.4)) last.parts.push(b)
    else lines.push({ y: b.y, parts: [b] })
  }
  const out: string[] = []
  for (const l of lines) {
    const line = l.parts
      .sort((a, b) => a.x - b.x)
      .map((p) => p.t.replace(/\s+/g, ' ').trim())
      .filter((t, i, all) => all.indexOf(t) === i)
      .join('  ')
    if (line && out[out.length - 1] !== line) out.push(line)
  }
  const text = out.join('\n')
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text
}

// ---------------- Adding one by voice ----------------

/** Canvas's own "find your school" page, for when the user doesn't know their school's address. */
export const CANVAS_FINDER = 'https://www.instructure.com/canvas/login'

const words = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9.]+/g, ' ').trim()} `

/**
 * What the user named ("my Canvas", "github notifications", "tesla.com", "news.ycombinator.com/best")
 * and anything it needs (the Canvas school), as a preset and the page to open. `url` is null when a
 * preset still needs something from the user (Canvas without a school). Null: not a website at all.
 */
export function resolveSite(site: string, address?: string): { preset: WebPreset; url: string | null; name: string } | null {
  const q = words(site)
  const typed = (address ?? '').trim()
  const real = WEB_PRESETS.filter((p) => p.id !== 'any')
  let preset =
    real.find((p) => q.includes(` ${p.id} `) || q.includes(words(p.name)) || (p.aliases ?? []).some((a) => q.includes(words(a)))) ??
    // An address of a preset's site ("tesla.com", "www.github.com/x").
    real.find((p) => {
      const u = normalizeUrl(site.trim())
      const own = /^https?:/.test(p.url) ? hostName(p.url).split('.').slice(-2).join('.') : ''
      return Boolean(u && own && hostName(u).split('.').slice(-2).join('.') === own)
    })
  if (!preset && /instructure\.com|canvas\./i.test(`${site} ${typed}`)) preset = real.find((p) => p.id === 'canvas')
  if (preset) {
    let given = typed
    // "byu.instructure.com" said as the site itself.
    if (!given && preset.ask?.kind === 'canvas' && /\./.test(site) && normalizeUrl(site.trim())) given = site.trim()
    if (preset.ask?.kind === 'canvas' && /^(find|unknown|don.?t know|not sure|search)$/i.test(given)) return { preset, url: CANVAS_FINDER, name: preset.name }
    // A preset that asks for any page ("notion.so/x") takes the site said too.
    if (!given && preset.ask && preset.ask.kind === 'url' && normalizeUrl(site.trim()) && /\./.test(site)) given = site.trim()
    return { preset, url: presetUrl(preset, given), name: preset.name }
  }
  const url = normalizeUrl(typed || site.trim())
  if (!url || !/\./.test(hostName(url)) && !/^(localhost|127\.0\.0\.1)$/.test(hostName(url))) return null
  return { preset: WEB_PRESETS[WEB_PRESETS.length - 1], url, name: hostName(url) }
}

const LOGIN_WORDS = /\b(log ?in|sign ?in|sign up|create (an |your )?account|get started|continue with (google|apple|email))\b/i
const LOGOUT_WORDS = /\b(log ?out|sign ?out|my account|your account settings)\b/i

/** A page of a site that needs an account, showing a way to log in and no way to log out: signed out. */
export function looksSignedOut(text: string): boolean {
  const t = text.slice(0, 1500)
  return LOGIN_WORDS.test(t) && !LOGOUT_WORDS.test(t)
}

/**
 * Finds the preset's area on the page by itself (runs in the page): its known selectors first, then
 * a heading named like the area ("To Do") and the smallest block around it that is a sensible size.
 * Resolves to the area in page pixels, or null (then the whole page is shown).
 */
export const areaScript = (selectors: string[], label: string) => `((sels, label) => {
  const vw = innerWidth, vh = innerHeight
  const fits = (r) => r.width >= 160 && r.height >= 70 && r.width * Math.min(r.height, vh) <= vw * vh * 0.72
  const out = (el) => { const r = el.getBoundingClientRect(); const p = 6; const x = Math.max(0, r.left - p), y = Math.max(0, r.top - p); return { x: x + scrollX, y: y + scrollY, w: Math.min(vw - x, r.width + 2 * p), h: Math.min(vh - y, r.height + 2 * p) } }
  for (const s of sels) {
    try { const el = document.querySelector(s); if (el && fits(el.getBoundingClientRect())) return out(el) } catch {}
  }
  const want = label.trim().toLowerCase()
  if (!want) return null
  const heads = [...document.querySelectorAll('h1,h2,h3,h4,h5,[role=heading],header,legend')].filter((h) => h.getClientRects().length && (h.textContent || '').trim().toLowerCase().replace(/\\s+/g, ' ').startsWith(want))
  for (const h of heads) {
    let el = h.parentElement
    while (el && el !== document.body) {
      const r = el.getBoundingClientRect()
      if (fits(r) && (el.innerText || '').trim().length > want.length + 12) return out(el)
      if (r.width * r.height > vw * vh * 0.72) break
      el = el.parentElement
    }
  }
  return null
})(${JSON.stringify(selectors)}, ${JSON.stringify(label)})`

/**
 * A site's own icons from its home page's <link> tags, best first: apple-touch-icon (a full square),
 * then sized icons (largest first), then any other icon; SVG next to PNG of the same rank. Absolute https/http
 * URLs only; data: URLs and other schemes are dropped. The fallbacks /apple-touch-icon.png and /favicon.ico end the list.
 */
export function iconCandidates(html: string, pageUrl: string): string[] {
  let base: URL
  try {
    base = new URL(pageUrl)
  } catch {
    return []
  }
  const found: { url: string; score: number }[] = []
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    const attr = (name: string) => tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'))?.slice(2).find((v) => v !== undefined) ?? ''
    const rel = attr('rel').toLowerCase()
    if (!/\b(icon|apple-touch-icon(-precomposed)?|mask-icon)\b/.test(rel) || rel.includes('mask-icon')) continue
    const href = attr('href').trim()
    if (!href) continue
    let url: URL
    try {
      url = new URL(href.replace(/&amp;/g, '&'), base)
    } catch {
      continue
    }
    if (!/^https?:$/.test(url.protocol)) continue
    const size = Math.max(0, ...attr('sizes').split(/\s+/).map((s) => Number(s.split(/x/i)[0]) || 0))
    const svg = /\.svg(\?|$)/i.test(url.pathname) || /svg/i.test(attr('type'))
    const score = rel.includes('apple-touch-icon') ? 1000 + size : svg ? 900 : size >= 64 ? 500 + size : 100 + size
    found.push({ url: url.toString(), score })
  }
  const list = found.sort((a, b) => b.score - a.score).map((f) => f.url)
  for (const p of ['/apple-touch-icon.png', '/favicon.ico']) list.push(new URL(p, base).toString())
  return [...new Set(list)]
}

/** A cookie as Electron lists it (only what keeping one needs). */
export type KeptCookie = { name: string; value: string; domain?: string; hostOnly?: boolean; path?: string; secure?: boolean; httpOnly?: boolean; session?: boolean; expirationDate?: number; sameSite?: string }

/**
 * Sites keep you signed in with "session" cookies that a browser drops when it quits, so a website widget
 * was signed out after every restart. Each such cookie of the widgets' own partition is kept for 30 days
 * (the same as "Remember me"); cookies that already expire are left as they are. Returns what to set, or null.
 */
export function keepCookie(c: KeptCookie, now = Date.now(), days = 30): Record<string, unknown> | null {
  if (!c.session || c.expirationDate) return null
  const host = (c.domain ?? '').replace(/^\./, '')
  if (!host) return null
  const url = `${c.secure ? 'https' : 'http'}://${host}${c.path || '/'}`
  // __Host- cookies must have no Domain attribute (and path /, secure); host-only cookies keep theirs off too.
  const domain = c.name.startsWith('__Host-') || c.hostOnly ? undefined : c.domain
  const sameSite = c.sameSite === 'lax' || c.sameSite === 'strict' || c.sameSite === 'no_restriction' ? c.sameSite : undefined
  return { url, name: c.name, value: c.value, ...(domain ? { domain } : {}), path: c.path || '/', secure: Boolean(c.secure), httpOnly: Boolean(c.httpOnly), ...(sameSite ? { sameSite } : {}), expirationDate: Math.round(now / 1000) + days * 86_400 }
}

export type AreaFigures = { headline: string; label?: string; sub?: string; lines: string[] }

const FIGURE = /^[+\-−]?\s?[$€£¥]?\s?[+\-−]?\d[\d,.\s]*(?:[%kKmMbB]|\s?(?:USD|EUR|GBP|pts|points))?$/
const CHANGE = /^[+\-−▲▼]|\(\s*[+\-−]?\d[\d.,]*\s?%\s*\)|\b(today|this week|past (day|week|month|year)|all time|ytd)\b/i

/**
 * The area's numbers for a clean widget: its main figure ("$12,480.55"), the words that name it ("Investing"),
 * the change line under it ("+$256.10 (2.10%) Today") and a few more lines. Null when there's no figure
 * (then the widget shows the picture of the area).
 */
export function areaFigures(text: string): AreaFigures | null {
  const lines = text
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l && l.length <= 80)
  const i = lines.findIndex((l) => FIGURE.test(l) && /\d/.test(l) && (/[$€£¥%]/.test(l) || l.replace(/\D/g, '').length >= 2))
  if (i < 0) return null
  const headline = lines[i]
  const label = lines.slice(0, i).reverse().find((l) => !FIGURE.test(l) && l.length <= 40)
  const next = lines[i + 1]
  const sub = next && CHANGE.test(next) ? next : undefined
  const rest = lines.filter((l, j) => j !== i && l !== label && l !== sub).slice(0, 4)
  return { headline, ...(label ? { label } : {}), ...(sub ? { sub } : {}), lines: rest }
}
