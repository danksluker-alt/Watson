// YouTube: search (the results page, no API key) and open a video in the default browser, where it starts playing.
// Results are kept per turn so "open the second one" picks from what's on screen.
import { parseResults, searchUrl, type Video } from '@shared/youtube'
import { fetchRetry } from './net'

const MOCK = process.env.WATSON_MOCK_DATA
// A desktop browser's request, in English; consent pages (EU) are skipped with YouTube's own cookie.
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
  Cookie: 'CONSENT=YES+1; SOCS=CAI',
}

export async function searchYouTube(query: string, max = 8): Promise<Video[]> {
  const q = query.trim()
  if (!q) throw new Error('What should I look for on YouTube?')
  const url = MOCK ? `${MOCK}/youtube/results?search_query=${encodeURIComponent(q)}` : searchUrl(q)
  const res = await fetchRetry(url, MOCK ? {} : { headers: HEADERS }, { timeoutMs: 8000 })
  if (!res.ok) throw new Error(`YouTube answered ${res.status}.`)
  const found = parseResults(await res.text(), max)
  // Tests have no network: covers come from the mock server, inlined (the pages only load https or data: images).
  const videos = MOCK
    ? await Promise.all(
        found.map(async (v) => {
          const svg = await fetchRetry(`${MOCK}/youtube/thumb/${v.id}`).then((r) => r.text()).catch(() => '')
          return { ...v, thumb: svg ? `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}` : v.thumb }
        }),
      )
    : found
  if (!videos.length) throw new Error(`I couldn't read YouTube's results for “${q}”.`)
  return videos
}
