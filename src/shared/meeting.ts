// Meeting links in calendar events (pure, tested): the event's own URL, its place, or a link in its notes that goes to a
// video call (Zoom, Google Meet, Teams, Webex, Whereby, FaceTime, Around, Slack huddles, Discord). Only https
// addresses of those services count, so a random link in the notes (an agenda doc) never becomes "Join".

const HOSTS: { re: RegExp; name: string }[] = [
  { re: /(^|\.)zoom\.us$|(^|\.)zoomgov\.com$/, name: 'Zoom' },
  { re: /^meet\.google\.com$/, name: 'Google Meet' },
  { re: /^teams\.microsoft\.com$|^teams\.live\.com$/, name: 'Teams' },
  { re: /(^|\.)webex\.com$/, name: 'Webex' },
  { re: /(^|\.)whereby\.com$/, name: 'Whereby' },
  { re: /^facetime\.apple\.com$/, name: 'FaceTime' },
  { re: /(^|\.)around\.co$/, name: 'Around' },
  { re: /^app\.slack\.com$/, name: 'Slack' },
  { re: /^discord\.(gg|com)$/, name: 'Discord' },
]

const URLISH = /https:\/\/[^\s<>"')\]]+/gi

/** The video call this event has, if any: its address and the service's name. */
export function meetingLink(sources: (string | undefined | null)[]): { url: string; name: string } | null {
  for (const src of sources) {
    if (!src) continue
    for (const m of src.match(URLISH) ?? []) {
      const raw = m.replace(/[.,;:!?]+$/, '')
      let u: URL
      try {
        u = new URL(raw)
      } catch {
        continue
      }
      if (u.protocol !== 'https:') continue
      const host = u.hostname.toLowerCase()
      const hit = HOSTS.find((h) => h.re.test(host))
      if (!hit) continue
      // A meeting room, not the service's home page or its sign-in.
      if (u.pathname === '/' || u.pathname === '') continue
      if (hit.name === 'Zoom' && !/^\/(j|w|my|s)\//.test(u.pathname)) continue
      if (hit.name === 'Slack' && !/huddle/i.test(u.pathname)) continue
      return { url: u.toString(), name: hit.name }
    }
  }
  return null
}

/** "Live" (on now), "in 5 min" (starting within 15), else null: when a Join button is worth showing. */
export function joinWindow(e: { start: number; end: number }, now: number): 'live' | 'soon' | null {
  if (now >= e.start && now < e.end) return 'live'
  if (e.start > now && e.start - now <= 15 * 60_000) return 'soon'
  return null
}
