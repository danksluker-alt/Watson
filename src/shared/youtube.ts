// YouTube search without an API key: the results page carries its data as `ytInitialData` (JSON). Every
// `videoRenderer` in it is a video; shorts, ads, channels and playlists are left out. Pure, unit-tested.

export type Video = { id: string; title: string; channel: string; duration?: string; views?: string; published?: string; thumb: string }

export const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/

export const watchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`
export const searchUrl = (q: string) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&hl=en`
/** The video's own cover, from YouTube's image host (16:9, 480×360 with bars trimmed by the card). */
export const thumbUrl = (id: string) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`

type Runs = { runs?: { text?: string }[]; simpleText?: string }
const text = (t?: Runs) => (t?.simpleText ?? t?.runs?.map((r) => r.text ?? '').join('') ?? '').trim()

/** The JSON object assigned to `ytInitialData` in the page (balanced braces, strings respected). */
export function initialData(html: string): unknown {
  const at = html.search(/ytInitialData\s*=\s*\{/)
  if (at < 0) return null
  const start = html.indexOf('{', at)
  let depth = 0
  let inStr = false
  for (let i = start; i < html.length; i++) {
    const c = html[i]
    if (inStr) {
      if (c === '\\') i++
      else if (c === '"') inStr = false
    } else if (c === '"') inStr = true
    else if (c === '{') depth++
    else if (c === '}' && --depth === 0) {
      try {
        return JSON.parse(html.slice(start, i + 1))
      } catch {
        return null
      }
    }
  }
  return null
}

type Renderer = {
  videoId?: string
  title?: Runs
  ownerText?: Runs
  longBylineText?: Runs
  lengthText?: Runs
  viewCountText?: Runs
  shortViewCountText?: Runs
  publishedTimeText?: Runs
  badges?: { metadataBadgeRenderer?: { label?: string; style?: string } }[]
}

/** Videos in the order YouTube lists them (first = its best match), at most `max`, without repeats or live streams. */
export function parseResults(html: string, max = 8): Video[] {
  const data = initialData(html)
  const out: Video[] = []
  const seen = new Set<string>()
  const walk = (node: unknown, depth: number) => {
    if (out.length >= max || depth > 40 || !node || typeof node !== 'object') return
    if (Array.isArray(node)) {
      for (const x of node) walk(x, depth + 1)
      return
    }
    const o = node as Record<string, unknown>
    const r = o.videoRenderer as Renderer | undefined
    if (r?.videoId && VIDEO_ID.test(r.videoId) && !seen.has(r.videoId)) {
      const duration = text(r.lengthText)
      // No length = a live stream or a premiere: not something to open and watch now.
      if (duration) {
        seen.add(r.videoId)
        out.push({
          id: r.videoId,
          title: text(r.title),
          channel: text(r.ownerText) || text(r.longBylineText),
          duration,
          views: text(r.shortViewCountText) || text(r.viewCountText) || undefined,
          published: text(r.publishedTimeText) || undefined,
          thumb: thumbUrl(r.videoId),
        })
      }
      return
    }
    for (const k of Object.keys(o)) if (k !== 'videoRenderer') walk(o[k], depth + 1)
  }
  walk(data, 0)
  return out.filter((v) => v.title)
}

/** "the second one", "number 3", "the last one", or words from a title: which of the shown videos. */
export function pickVideo(videos: Video[], which?: string | number): Video | undefined {
  if (!videos.length) return undefined
  if (typeof which === 'number') return videos[which - 1]
  const w = (which ?? '').toLowerCase().trim()
  if (!w || /^(it|that|this|that one|this one|the video|first|the first( one)?|1|one|top)$/.test(w)) return videos[0]
  const ord = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth']
  const n = ord.findIndex((o) => w.includes(o))
  if (n >= 0) return videos[n]
  if (/\blast\b/.test(w)) return videos[videos.length - 1]
  const num = w.match(/\b([1-8])\b/)
  if (num) return videos[Number(num[1]) - 1]
  const words = w.split(/\W+/).filter((x) => x.length > 2)
  let best: Video | undefined
  let score = 0
  for (const v of videos) {
    const t = `${v.title} ${v.channel}`.toLowerCase()
    const s = words.filter((x) => t.includes(x)).length
    if (s > score) [best, score] = [v, s]
  }
  return best
}
