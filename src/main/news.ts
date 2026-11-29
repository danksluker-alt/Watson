// Headlines from free newsroom RSS feeds and scores from ESPN's public scoreboard: no keys, no
// service in between, parsed on this Mac. Feeds are kept for 10 minutes so a second brief is instant.
import type { NewsTopic } from '@shared/types'
import { NEWS_SOURCES, SPORTS_LEAGUES } from '@shared/routines'
import { mergeHeadlines, parseFeed, type Headline } from '@shared/rss'
import { fetchRetry } from './tools/net'

// WATSON_MOCK_DATA points every data source at a local mock server (tests only).
const MOCK = process.env.WATSON_MOCK_DATA
const feedUrl = (source: string, topic: NewsTopic, real: string) => (MOCK ? `${MOCK}/rss/${source}/${topic}.xml` : real)

const cache = new Map<string, { at: number; items: Headline[] }>()
const FRESH = 10 * 60_000
const HEADERS = { 'User-Agent': 'Watson/0.1 (news reader)', Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml' }

async function feed(url: string, sourceName: string): Promise<Headline[]> {
  const hit = cache.get(url)
  if (hit && Date.now() - hit.at < FRESH) return hit.items
  const res = await fetchRetry(url, { headers: HEADERS }, { timeoutMs: 7000, tries: 2 })
  if (!res.ok) throw new Error(`${sourceName}: HTTP ${res.status}`)
  const items = parseFeed(await res.text(), sourceName)
  cache.set(url, { at: Date.now(), items })
  return items
}

/** The newest headlines for these topics and sources, one story once. */
export async function headlines(topics: NewsTopic[], sources: string[], count: number): Promise<Headline[]> {
  const jobs: Promise<Headline[]>[] = []
  for (const s of NEWS_SOURCES.filter((x) => sources.includes(x.id))) {
    for (const t of topics) {
      const real = s.feeds[t]
      if (real) jobs.push(feed(feedUrl(s.id, t, real), s.name).catch(() => []))
    }
  }
  if (!jobs.length) throw new Error('None of those sources has that topic.')
  const lists = await Promise.all(jobs)
  if (lists.every((l) => !l.length)) throw new Error('The news feeds didn’t answer.')
  return mergeHeadlines(lists, count)
}

export type Game = { name: string; line: string; spoken: string; state: 'pre' | 'in' | 'post' }

type EspnTeam = { team?: { displayName?: string; shortDisplayName?: string; abbreviation?: string; name?: string }; score?: string; homeAway?: string; winner?: boolean }
type EspnEvent = { name?: string; date?: string; status?: { type?: { state?: string; shortDetail?: string } }; competitions?: { competitors?: EspnTeam[] }[] }

/** Games on the league's current scoreboard, the team's first (or only the team's, when one is set). */
export async function scores(league: string, team: string): Promise<Game[]> {
  const l = SPORTS_LEAGUES.find((x) => x.id === league) ?? SPORTS_LEAGUES[0]
  const base = MOCK ? `${MOCK}/espn` : 'https://site.api.espn.com/apis/site/v2/sports'
  const res = await fetchRetry(`${base}/${l.path}/scoreboard`, { headers: { 'User-Agent': HEADERS['User-Agent'] } }, { timeoutMs: 7000, tries: 2 })
  if (!res.ok) throw new Error(`ESPN: HTTP ${res.status}`)
  const data = (await res.json()) as { events?: EspnEvent[] }
  const t = team.trim().toLowerCase()
  const games: Game[] = []
  for (const e of data.events ?? []) {
    const cs = e.competitions?.[0]?.competitors ?? []
    if (cs.length !== 2) continue
    const names = cs.map((c) => [c.team?.displayName, c.team?.shortDisplayName, c.team?.abbreviation, c.team?.name].filter(Boolean).map((x) => String(x).toLowerCase()))
    if (t && !names.some((n) => n.some((x) => x.includes(t) || (t.length > 3 && t.includes(x))))) continue
    const away = cs.find((c) => c.homeAway === 'away') ?? cs[0]
    const home = cs.find((c) => c.homeAway === 'home') ?? cs[1]
    const nm = (c: EspnTeam) => c.team?.shortDisplayName ?? c.team?.displayName ?? '?'
    const state = (e.status?.type?.state ?? 'pre') as Game['state']
    const detail = e.status?.type?.shortDetail ?? ''
    if (state === 'pre') {
      const when = e.date ? new Date(e.date).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : detail
      games.push({ name: `${nm(away)} at ${nm(home)}`, line: when, spoken: `${nm(away)} play at ${nm(home)} ${when.replace(/^(\w+) /, 'on $1 at ')}.`, state })
    } else {
      const [w, lo] = Number(home.score) >= Number(away.score) ? [home, away] : [away, home]
      const tie = home.score === away.score
      games.push({
        name: `${nm(away)} ${away.score ?? 0}, ${nm(home)} ${home.score ?? 0}`,
        line: detail,
        spoken: state === 'post' ? (tie ? `${nm(home)} and ${nm(away)} tied ${home.score}.` : `The ${nm(w)} beat the ${nm(lo)} ${w.score} to ${lo.score}.`) : `${nm(w)} lead ${nm(lo)} ${w.score} to ${lo.score}, ${detail}.`,
        state,
      })
    }
    if (games.length >= (t ? 1 : 3)) break
  }
  return games
}
