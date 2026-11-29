// A small RSS 2.0 / Atom reader for headlines: title, link, time. Parsed locally (no service in
// between), then merged across sources with near-duplicates dropped. Pure, so it can be tested.

export type Headline = { title: string; url: string; at: number; source: string; summary?: string }

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'", rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', mdash: '—', ndash: '–', hellip: '…' }

export function decode(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/gi, (m, e: string) => {
      if (e[0] === '#') {
        const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
        return Number.isFinite(n) ? String.fromCodePoint(n) : m
      }
      return ENTITIES[e.toLowerCase()] ?? m
    })
    .replace(/\s+/g, ' ')
    .trim()
}

const tag = (block: string, name: string): string | undefined => {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(block)
  return m ? m[1] : undefined
}

/** Items of an RSS or Atom feed, newest first. Unknown or broken XML gives an empty list. */
export function parseFeed(xml: string, source: string): Headline[] {
  const out: Headline[] = []
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) ?? []
  for (const b of blocks) {
    const title = decode(tag(b, 'title') ?? '')
    let url = decode(tag(b, 'link') ?? '')
    if (!url) {
      const links = [...b.matchAll(/<link\b([^>]*)\/?>/gi)].map((m) => m[1])
      const alt = links.find((a) => !/rel=["'](?!alternate)/i.test(a)) ?? links[0]
      url = decode(/href=["']([^"']+)["']/i.exec(alt ?? '')?.[1] ?? '')
    }
    if (!url) url = decode(tag(b, 'guid') ?? '')
    const when = decode(tag(b, 'pubDate') ?? tag(b, 'published') ?? tag(b, 'updated') ?? tag(b, 'dc:date') ?? '')
    const at = Date.parse(when)
    const summary = decode(tag(b, 'description') ?? tag(b, 'summary') ?? '').slice(0, 280)
    if (!title || !/^https?:\/\//i.test(url)) continue
    out.push({ title, url, at: Number.isFinite(at) ? at : 0, source, ...(summary ? { summary } : {}) })
  }
  return out.sort((a, b) => b.at - a.at)
}

const STOP = new Set(['the', 'a', 'an', 'of', 'to', 'in', 'on', 'for', 'and', 'or', 'is', 'are', 'at', 'as', 'by', 'with', 'from', 'after', 'over', 'says', 'say'])
const words = (t: string) => new Set(t.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(' ').filter((w) => w.length > 2 && !STOP.has(w)))

/** Two headlines about the same story (shared words, ignoring small ones). */
export function sameStory(a: string, b: string): boolean {
  const x = words(a)
  const y = words(b)
  if (!x.size || !y.size) return a.toLowerCase() === b.toLowerCase()
  let both = 0
  for (const w of x) if (y.has(w)) both++
  return both / Math.min(x.size, y.size) >= 0.6
}

const cleanUrl = (u: string) => u.replace(/[?#].*$/, '').replace(/\/$/, '')

/**
 * The newest `count` headlines across feeds: taken in turn from each source (so one paper doesn't
 * fill the list), the same story only once, nothing older than `maxAgeMs` (when a time is known).
 */
export function mergeHeadlines(lists: Headline[][], count: number, now = Date.now(), maxAgeMs = 36 * 3_600_000): Headline[] {
  const queues = lists.map((l) => l.filter((h) => !h.at || now - h.at <= maxAgeMs))
  const out: Headline[] = []
  const seen = new Set<string>()
  for (let round = 0; out.length < count && queues.some((q) => q.length); round++) {
    for (const q of queues) {
      while (q.length) {
        const h = q.shift()!
        const key = cleanUrl(h.url)
        if (seen.has(key) || out.some((o) => sameStory(o.title, h.title))) continue
        seen.add(key)
        out.push(h)
        break
      }
      if (out.length >= count) break
    }
  }
  return out
}

/** "12 min ago", "3 h ago", "Yesterday". */
export function ago(at: number, now = Date.now()): string {
  if (!at) return ''
  const m = Math.max(0, Math.round((now - at) / 60_000))
  if (m < 60) return `${Math.max(1, m)} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  return h < 48 ? 'Yesterday' : `${Math.round(h / 24)} days ago`
}
