// One search across your stuff (idea from OpenUltron/OpenJarvis's hybrid search, our own code): what the words ask for
// (`parseSearch`), which words go to the Mac apps' own "contains" searches (`appTerms`), and one ranking for every
// source together (`rankHits`). Pure, so it's tested without a Mac.

export type SearchSource = 'notes' | 'mail' | 'calendar' | 'reminders' | 'files' | 'recordings' | 'saved' | 'watson'

export const SEARCH_SOURCES: SearchSource[] = ['notes', 'mail', 'calendar', 'reminders', 'files', 'recordings', 'saved', 'watson']

export const SOURCE_LABEL: Record<SearchSource, string> = {
  notes: 'Notes',
  mail: 'Mail',
  calendar: 'Calendar',
  reminders: 'Reminders',
  files: 'Files',
  recordings: 'Recordings',
  saved: 'Saved',
  watson: 'Conversations',
}

/** One thing found. `ref` is how main opens it again ("note:<id>"); the renderer never sends a path or address. */
export type SearchHit = {
  ref: string
  source: SearchSource
  title: string
  /** The words around what matched. */
  snippet?: string
  /** When it was written, sent, happens or was changed (ms). */
  at?: number
  /** Who it's from or with ("Sam Lee", "Claude"). */
  who?: string
  /** Where it lives ("Work" folder, "Groceries" list, "~/Documents"). */
  place?: string
  score?: number
}

export type SearchQuery = {
  /** The words as asked, cleaned. */
  text: string
  /** Words to match (no question words or filler), lower case. */
  words: string[]
  person?: string
  sources?: SearchSource[]
  since?: number
  until?: number
}

export type SearchData = {
  query: string
  hits: SearchHit[]
  /** Sources that didn't answer in time or refused (permissions). */
  missed?: SearchSource[]
  /** How many were found before trimming, per source. */
  counts?: Partial<Record<SearchSource, number>>
}

const STOP = new Set(
  `a an the and or but of to in on at for from with about by as is are was were be been being do does did done
  i me my mine we our you your it its this that these those there here what which who whom whose when where why how
  find search look looking show tell give get got have has had any anything something everything all some please can
  could would will should may might must just again also thing things stuff said say says saying sent send wrote write
  talk talked talking mention mentioned mentions remember recall know where's what's who's whats wheres hey watson
  okay ok so like up out into over than then them they he she his her him us one ones`.split(/\s+/),
)

const SOURCE_WORDS: [RegExp, SearchSource][] = [
  [/\b(?:notes?|notebook)\b/i, 'notes'],
  [/\b(?:e-?mails?|mail|inbox)\b/i, 'mail'],
  [/\b(?:calendar|meetings?|events?|appointments?)\b/i, 'calendar'],
  [/\b(?:reminders?|to-?dos?|tasks?)\b/i, 'reminders'],
  [/\b(?:files?|documents?|docs?|pdfs?|folders?)\b/i, 'files'],
  [/\b(?:recordings?|lectures?|transcripts?)\b/i, 'recordings'],
  [/\b(?:saved|links?|bookmarks?|shelf)\b/i, 'saved'],
  [/\b(?:conversations?|chats?|asked (?:you|claude|chatgpt|gemini|grok)|hand-?offs?|answers?)\b/i, 'watson'],
]

/** "in my notes", "from my email": only when the request says where, never a word used otherwise ("notes on the trip"). */
const PLACES = 'notes?|notebook|e-?mails?|mail|inbox|calendar|meetings|events|reminders|to-?dos|tasks|files|documents|docs|pdfs|folders?|recordings|lectures|transcripts|saved|links|bookmarks|shelf|conversations|chats|hand-?offs'
const WHERE = new RegExp(`\\b(?:(?:in|from|on|through|across)\\s+)?(?:my|the)\\s+(\\w+\\s+)?(${PLACES})\\b`, 'gi')

const DAY = 86_400_000

function startOfDay(t: number) {
  const d = new Date(t)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

/** "last week", "yesterday", "this month", "in March" → a time window, and the words left. */
function timeWindow(text: string, now: number): { since?: number; until?: number; rest: string } {
  const today = startOfDay(now)
  const rules: [RegExp, () => { since?: number; until?: number }][] = [
    [/\btoday\b/i, () => ({ since: today })],
    [/\byesterday\b/i, () => ({ since: today - DAY, until: today })],
    [/\b(?:this|the past)\s+week\b/i, () => ({ since: today - 7 * DAY })],
    [/\blast\s+week\b/i, () => ({ since: today - 14 * DAY, until: today - 6 * DAY })],
    [/\b(?:this|the past)\s+month\b/i, () => ({ since: today - 31 * DAY })],
    [/\blast\s+month\b/i, () => ({ since: today - 62 * DAY, until: today - 28 * DAY })],
    [/\b(?:recently|lately)\b/i, () => ({ since: today - 21 * DAY })],
  ]
  for (const [re, w] of rules) if (re.test(text)) return { ...w(), rest: text.replace(re, ' ') }
  return { rest: text }
}

/** A name after from/with/by, or before said/sent/wrote ("what did Sam say", "email from Sam Lee"). */
function personIn(text: string): { person?: string; rest: string } {
  const pats = [
    /\b(?:from|with|by)\s+([A-Za-z][a-z'’-]+(?:\s+[A-Z][a-z'’-]+)?)\b/,
    /\b(?:did|has|had)\s+([A-Za-z][a-z'’-]+(?:\s+[A-Z][a-z'’-]+)?)\s+(?:say|said|send|sent|write|wrote|tell|told|mention|share)\b/i,
    /\b([A-Z][a-z'’-]+)\s+(?:said|sent|wrote|told me|mentioned|shared)\b/,
  ]
  for (const re of pats) {
    const m = re.exec(text)
    if (!m) continue
    const name = m[1].replace(/[’']s$/i, '')
    const first = name.split(/\s+/)[0].toLowerCase()
    if (STOP.has(first) || /^(?:mail|email|notes?|calendar|reminders?|files?|work|school|home|today|yesterday|last|this|next|monday|tuesday|wednesday|thursday|friday|saturday|sunday|class|church)$/.test(first)) continue
    return { person: name, rest: text.replace(m[0], ' ') }
  }
  return { rest: text }
}

/** A small stem so "trips" finds "trip" and "planning" finds "plan". */
export function stem(w: string): string {
  const x = w.toLowerCase().replace(/[’']s$/, '')
  if (x.length > 5 && x.endsWith('ing')) return x.slice(0, -3)
  if (x.length > 4 && x.endsWith('ies')) return `${x.slice(0, -3)}y`
  if (x.length > 4 && x.endsWith('es') && /(?:sh|ch|x|ss)es$/.test(x)) return x.slice(0, -2)
  if (x.length > 4 && x.endsWith('ed')) return x.slice(0, -2)
  if (x.length > 3 && x.endsWith('s') && !x.endsWith('ss')) return x.slice(0, -1)
  return x
}

/** What a request asks to find. */
export function parseSearch(raw: string, now = Date.now(), sources?: SearchSource[]): SearchQuery {
  let text = raw.replace(/\s+/g, ' ').trim().replace(/[?!.]+$/, '')
  const picked = new Set<SearchSource>(sources ?? [])
  if (!sources?.length) {
    // Only the phrases that name a place are taken out ("on the trip" stays).
    text = text.replace(WHERE, (all, middle: string | undefined, where: string) => {
      const hit = SOURCE_WORDS.filter(([re]) => re.test(where))
      for (const [, s] of hit) picked.add(s)
      // "my work notes": the place goes, "work" stays a word to find.
      return hit.length ? ` ${middle ?? ''} ` : all
    })
  }
  const t = timeWindow(text, now)
  const p = personIn(t.rest)
  const words = [
    ...new Set(
      p.rest
        .toLowerCase()
        .replace(/[“”"]/g, ' ')
        .split(/[^a-z0-9'’&+#.-]+/)
        .map((w) => w.replace(/^[.'’-]+|[.'’-]+$/g, ''))
        .filter((w) => w.length > 1 && !STOP.has(w)),
    ),
  ].slice(0, 8)
  return {
    text: raw.trim(),
    words,
    ...(p.person ? { person: p.person } : {}),
    ...(picked.size ? { sources: [...picked] } : {}),
    ...(t.since !== undefined ? { since: t.since } : {}),
    ...(t.until !== undefined ? { until: t.until } : {}),
  }
}

/**
 * The words worth sending to Notes' and Mail's own "contains" searches: they match a whole phrase, so each word goes on
 * its own; the longest (usually rarest) first, at most `max`.
 */
export function appTerms(q: SearchQuery, max = 2): string[] {
  const ws = [...q.words].sort((a, b) => b.length - a.length || q.words.indexOf(a) - q.words.indexOf(b))
  const out = ws.filter((w) => w.length >= 3).slice(0, max)
  if (!out.length && q.person) out.push(q.person)
  return out
}

function tokens(s: string): string[] {
  return s.toLowerCase().split(/[^a-z0-9&+#]+/).filter(Boolean).map(stem)
}

/** How well one hit fits the query; 0 = it doesn't (no word and no person matched). */
export function scoreHit(q: SearchQuery, h: SearchHit, now = Date.now()): number {
  const title = new Set(tokens(h.title))
  const body = new Set(tokens(`${h.snippet ?? ''} ${h.place ?? ''}`))
  const who = (h.who ?? '').toLowerCase()
  let score = 0
  let matched = 0
  for (const w of q.words.map(stem)) {
    if (title.has(w)) {
      score += 3
      matched++
    } else if (body.has(w)) {
      score += 1.2
      matched++
    } else if (w.length >= 4 && [...title, ...body].some((t) => t.startsWith(w))) {
      score += 0.6
      matched++
    }
  }
  let personHit = false
  if (q.person) {
    const name = q.person.toLowerCase()
    const first = name.split(/\s+/)[0]
    if (who.includes(name) || who.split(/[\s<@.]+/).includes(first)) {
      score += 4
      personHit = true
    } else if (title.has(stem(first)) || body.has(stem(first))) {
      score += 1.5
      personHit = true
    }
  }
  if (!matched && !personHit) return q.words.length || q.person ? 0 : 0.1
  // Every word matched beats some of them; a person asked for must be there when words are given too.
  if (q.words.length && matched === q.words.length) score += 2
  if (q.person && !personHit) score *= 0.35
  if (q.words.length > 1 && `${h.title} ${h.snippet ?? ''}`.toLowerCase().includes(q.words.join(' '))) score += 2
  // Newer things first among equals: a month's age halves the nudge.
  if (h.at) score += 1.5 * Math.exp(-Math.abs(now - h.at) / (30 * DAY))
  return Math.round(score * 100) / 100
}

/** Every source's hits in one list: filtered by time and source, scored, the best first, one per ref. */
export function rankHits(q: SearchQuery, hits: SearchHit[], now = Date.now(), limit = 14): SearchHit[] {
  const seen = new Set<string>()
  return hits
    .filter((h) => (!q.sources?.length || q.sources.includes(h.source)) && (q.since === undefined || (h.at ?? 0) >= q.since) && (q.until === undefined || (h.at ?? Infinity) < q.until))
    .map((h) => ({ ...h, score: scoreHit(q, h, now) }))
    .filter((h) => h.score > 0)
    .sort((a, b) => b.score! - a.score! || (b.at ?? 0) - (a.at ?? 0))
    .filter((h) => (seen.has(h.ref) ? false : (seen.add(h.ref), true)))
    .slice(0, limit)
}

/** About `len` characters of `text` around the first matched word (whole words, "…" where cut). */
export function snippetAround(text: string, words: string[], len = 170): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  if (flat.length <= len) return flat
  const low = flat.toLowerCase()
  let at = -1
  for (const w of words) {
    const re = new RegExp(`\\b${stem(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i')
    const m = re.exec(low)
    if (m && (at < 0 || m.index < at)) at = m.index
  }
  if (at < 0) at = 0
  let from = Math.max(0, at - Math.floor(len / 3))
  if (from > 0) from = low.indexOf(' ', from) + 1 || from
  let to = Math.min(flat.length, from + len)
  if (to < flat.length) to = flat.lastIndexOf(' ', to) > from ? flat.lastIndexOf(' ', to) : to
  return `${from > 0 ? '…' : ''}${flat.slice(from, to).trim()}${to < flat.length ? '…' : ''}`
}

/** Text in a Watson-only store matched against the words (a cheap pre-check before scoring). */
export function mentions(q: SearchQuery, text: string): boolean {
  const low = text.toLowerCase()
  if (q.person && low.includes(q.person.toLowerCase().split(/\s+/)[0])) return true
  return q.words.some((w) => low.includes(stem(w)))
}

/** One line for the model per hit (short: the panel shows the rest). */
export function hitsForModel(hits: SearchHit[]): string {
  const day = (t: number) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  return hits
    .map((h, i) => `${i + 1}. [${SOURCE_LABEL[h.source]}] ${h.title}${h.who ? ` · ${h.who}` : ''}${h.at ? ` · ${day(h.at)}` : ''}${h.place ? ` · ${h.place}` : ''}${h.snippet ? `\n   ${h.snippet.slice(0, 220)}` : ''}`)
    .join('\n')
}

/** Counts per source, for the filter chips. */
export function countBySource(hits: SearchHit[]): Partial<Record<SearchSource, number>> {
  const out: Partial<Record<SearchSource, number>> = {}
  for (const h of hits) out[h.source] = (out[h.source] ?? 0) + 1
  return out
}
