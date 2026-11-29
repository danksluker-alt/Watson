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
  /** Icon: two gradient stops and a short glyph (no logos). */
  colors: [string, string]
  glyph: string
}

export const WEB_PRESETS: WebPreset[] = [
  { id: 'canvas', name: 'Canvas', url: '{}', ask: { kind: 'canvas', placeholder: 'school.instructure.com' }, area: 'To Do', colors: ['#f25c54', '#c62f2f'], glyph: 'C' },
  { id: 'gcal', name: 'Google Calendar', url: 'https://calendar.google.com/calendar/r/day', area: 'Today', colors: ['#4c8bf5', '#1a5fd6'], glyph: '31' },
  { id: 'gmail', name: 'Gmail', url: 'https://mail.google.com/mail/u/0/#inbox', area: 'Inbox', colors: ['#f0605a', '#c5221f'], glyph: 'M' },
  { id: 'github', name: 'GitHub', url: 'https://github.com/notifications', area: 'Notifications', colors: ['#3a3f47', '#16191d'], glyph: 'GH' },
  { id: 'notion', name: 'Notion', url: '{}', ask: { kind: 'url', placeholder: 'notion.so/your-page' }, colors: ['#ffffff', '#e8e8e8'], glyph: 'N' },
  { id: 'youtube', name: 'YouTube', url: 'https://www.youtube.com/feed/subscriptions', area: 'Subscriptions', colors: ['#ff4b42', '#d20f0f'], glyph: '▶' },
  { id: 'tesla', name: 'Tesla', url: 'https://www.tesla.com/teslaaccount', area: 'Your car', more: true, colors: ['#e82127', '#a8141a'], glyph: 'T' },
  { id: 'robinhood', name: 'Robinhood', url: 'https://robinhood.com/', area: 'Portfolio', more: true, colors: ['#35d07f', '#0f9d58'], glyph: 'R' },
  { id: 'strava', name: 'Strava', url: 'https://www.strava.com/dashboard', area: 'Your week', more: true, colors: ['#ff7a2f', '#e8530e'], glyph: 'S' },
  { id: 'duolingo', name: 'Duolingo', url: 'https://www.duolingo.com/learn', area: 'Streak', more: true, colors: ['#7ed957', '#4caf2a'], glyph: 'D' },
  { id: 'espn', name: 'ESPN Scores', url: 'https://www.espn.com/search/_/q/{}', ask: { kind: 'team', placeholder: 'Team (optional)', optional: true }, area: 'Scores', more: true, colors: ['#e2363c', '#a8161b'], glyph: 'E' },
  { id: 'hn', name: 'Hacker News', url: 'https://news.ycombinator.com/', area: 'Top stories', more: true, colors: ['#ff8a3d', '#f25f0a'], glyph: 'Y' },
  { id: 'flight', name: 'Flight Status', url: 'https://www.flightaware.com/live/flight/{}', ask: { kind: 'flight', placeholder: 'Flight, e.g. UA 123' }, area: 'Status', more: true, colors: ['#3f7fd8', '#1d4f9c'], glyph: '✈' },
  { id: 'package', name: 'Package Tracking', url: '{}', ask: { kind: 'url', placeholder: 'Tracking page address' }, area: 'Status', more: true, colors: ['#b08453', '#7d5a33'], glyph: '▣' },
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
