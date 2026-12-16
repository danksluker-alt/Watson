// Routines ("Daily brief", "Wind down"): what each step is, the default brief, cleaning up a
// routine from the editor or the model, and matching a spoken key phrase on this Mac (no API call).
// Pure, so it can be tested without Electron.
import type { AutomationRepeat, NewsTopic, Routine, RoutineStep, RoutineStepKind } from './types'

export type StepInfo = { label: string; action: boolean; needsValue?: 'volume' | 'app' | 'words' }

export const STEPS: Record<RoutineStepKind, StepInfo> = {
  greeting: { label: 'Greeting, time and date', action: false },
  weather: { label: 'Weather here', action: false },
  calendar: { label: 'Today’s calendar', action: false },
  reminders: { label: 'Reminders due today', action: false },
  news: { label: 'Top headlines', action: false },
  stocks: { label: 'Stocks', action: false },
  sports: { label: 'Sports scores', action: false },
  quote: { label: 'Quote of the day', action: false },
  mail: { label: 'Unread mail', action: false },
  dark_mode: { label: 'Dark mode', action: true },
  light_mode: { label: 'Light mode', action: true },
  volume: { label: 'Set the volume', action: true, needsValue: 'volume' },
  mute: { label: 'Mute the Mac', action: true },
  sleep_display: { label: 'Turn off the display', action: true },
  open_app: { label: 'Open an app', action: true, needsValue: 'app' },
  quit_app: { label: 'Quit an app', action: true, needsValue: 'app' },
  say: { label: 'Say something', action: true, needsValue: 'words' },
}

export const STEP_KINDS = Object.keys(STEPS) as RoutineStepKind[]

export const NEWS_TOPICS: { id: NewsTopic; label: string }[] = [
  { id: 'top', label: 'Top' },
  { id: 'world', label: 'World' },
  { id: 'us', label: 'US' },
  { id: 'business', label: 'Business' },
  { id: 'tech', label: 'Tech' },
  { id: 'science', label: 'Science' },
  { id: 'sports', label: 'Sports' },
]

/** Free RSS feeds from reputable newsrooms (checked November 2026). AP and Reuters have no public feed any more. */
export const NEWS_SOURCES: { id: string; name: string; feeds: Partial<Record<NewsTopic, string>> }[] = [
  {
    id: 'bbc',
    name: 'BBC News',
    feeds: {
      top: 'https://feeds.bbci.co.uk/news/rss.xml',
      world: 'https://feeds.bbci.co.uk/news/world/rss.xml',
      us: 'https://feeds.bbci.co.uk/news/world/us_and_canada/rss.xml',
      business: 'https://feeds.bbci.co.uk/news/business/rss.xml',
      tech: 'https://feeds.bbci.co.uk/news/technology/rss.xml',
      science: 'https://feeds.bbci.co.uk/news/science_and_environment/rss.xml',
      sports: 'https://feeds.bbci.co.uk/sport/rss.xml',
    },
  },
  {
    id: 'npr',
    name: 'NPR',
    feeds: {
      top: 'https://feeds.npr.org/1001/rss.xml',
      world: 'https://feeds.npr.org/1004/rss.xml',
      us: 'https://feeds.npr.org/1003/rss.xml',
      business: 'https://feeds.npr.org/1006/rss.xml',
      tech: 'https://feeds.npr.org/1019/rss.xml',
      science: 'https://feeds.npr.org/1007/rss.xml',
      sports: 'https://feeds.npr.org/1055/rss.xml',
    },
  },
  {
    id: 'nyt',
    name: 'The New York Times',
    feeds: {
      top: 'https://rss.nytimes.com/services/xml/rss/nyt/HomePage.xml',
      world: 'https://rss.nytimes.com/services/xml/rss/nyt/World.xml',
      us: 'https://rss.nytimes.com/services/xml/rss/nyt/US.xml',
      business: 'https://rss.nytimes.com/services/xml/rss/nyt/Business.xml',
      tech: 'https://rss.nytimes.com/services/xml/rss/nyt/Technology.xml',
      science: 'https://rss.nytimes.com/services/xml/rss/nyt/Science.xml',
    },
  },
  {
    id: 'guardian',
    name: 'The Guardian',
    feeds: {
      top: 'https://www.theguardian.com/international/rss',
      world: 'https://www.theguardian.com/world/rss',
      us: 'https://www.theguardian.com/us-news/rss',
      business: 'https://www.theguardian.com/uk/business/rss',
      tech: 'https://www.theguardian.com/uk/technology/rss',
      science: 'https://www.theguardian.com/science/rss',
      sports: 'https://www.theguardian.com/uk/sport/rss',
    },
  },
  { id: 'espn', name: 'ESPN', feeds: { sports: 'https://www.espn.com/espn/rss/news' } },
]

export const SPORTS_LEAGUES: { id: string; label: string; path: string }[] = [
  { id: 'nfl', label: 'NFL', path: 'football/nfl' },
  { id: 'nba', label: 'NBA', path: 'basketball/nba' },
  { id: 'mlb', label: 'MLB', path: 'baseball/mlb' },
  { id: 'nhl', label: 'NHL', path: 'hockey/nhl' },
  { id: 'wnba', label: 'WNBA', path: 'basketball/wnba' },
  { id: 'mls', label: 'MLS', path: 'soccer/usa.1' },
  { id: 'epl', label: 'Premier League', path: 'soccer/eng.1' },
  { id: 'cfb', label: 'College football', path: 'football/college-football' },
  { id: 'cbb', label: 'College basketball', path: 'basketball/mens-college-basketball' },
]

/** "The stock market": the three big US indexes. */
export const MARKET_SYMBOLS = ['^GSPC', '^IXIC', '^DJI']

let seq = 0
export const newId = (p: string) => `${p}${Date.now().toString(36)}${(++seq).toString(36)}`

export function makeStep(kind: RoutineStepKind, enabled = true, extra: Partial<RoutineStep> = {}): RoutineStep {
  const base: RoutineStep = { id: newId('s'), kind, enabled }
  if (kind === 'news') Object.assign(base, { topics: ['top'], sources: ['bbc', 'npr'], count: 5, summarize: true })
  if (kind === 'stocks') base.symbols = [...MARKET_SYMBOLS]
  if (kind === 'sports') Object.assign(base, { league: 'nfl', team: '' })
  return { ...base, ...extra }
}

/** What people like in a daily brief: the essentials on, the rest one tap away. */
export function defaultBrief(now = Date.now()): Routine {
  return {
    id: 'daily-brief',
    name: 'Daily brief',
    phrases: ['Good morning, Watson', 'Brief me', 'Daily brief'],
    steps: [
      makeStep('greeting'),
      makeStep('weather'),
      makeStep('calendar'),
      makeStep('reminders'),
      makeStep('news'),
      makeStep('stocks', false),
      makeStep('sports', false),
      makeStep('quote', false),
      makeStep('mail', false),
    ],
    schedule: { enabled: false, time: '07:30', repeat: 'weekdays' },
    createdAt: now,
  }
}

const REPEATS: AutomationRepeat[] = ['once', 'daily', 'weekdays', 'weekends']
const clip = (s: unknown, n: number) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, n) : '')

/** A routine from the editor or the model, cleaned up: known steps only, sane values, no duplicate phrases. */
export function cleanRoutine(r: Partial<Routine> & { name?: string }, fallbackId: string): Routine {
  const phrases: string[] = []
  for (const p of Array.isArray(r.phrases) ? r.phrases : []) {
    const t = clip(p, 60)
    if (t && !phrases.some((x) => normalizePhrase(x) === normalizePhrase(t)) && normalizePhrase(t)) phrases.push(t)
  }
  const steps: RoutineStep[] = []
  for (const s of Array.isArray(r.steps) ? r.steps : []) {
    if (!s || !(s.kind in STEPS) || steps.length >= 20) continue
    const step: RoutineStep = { id: clip(s.id, 40) || newId('s'), kind: s.kind, enabled: s.enabled !== false }
    if (s.value !== undefined) step.value = clip(String(s.value), 200)
    if (s.kind === 'news') {
      step.topics = (Array.isArray(s.topics) ? s.topics : ['top']).filter((t): t is NewsTopic => NEWS_TOPICS.some((x) => x.id === t))
      if (!step.topics.length) step.topics = ['top']
      step.sources = (Array.isArray(s.sources) ? s.sources : ['bbc', 'npr']).filter((id) => NEWS_SOURCES.some((x) => x.id === id))
      if (!step.sources.length) step.sources = ['bbc']
      step.count = Math.max(1, Math.min(10, Math.round(Number(s.count) || 5)))
      step.summarize = s.summarize !== false
    }
    if (s.kind === 'stocks') {
      step.symbols = [...new Set((Array.isArray(s.symbols) ? s.symbols : MARKET_SYMBOLS).map((x) => clip(x, 12).toUpperCase()).filter(Boolean))].slice(0, 8)
      if (!step.symbols.length) step.symbols = [...MARKET_SYMBOLS]
    }
    if (s.kind === 'sports') {
      step.league = SPORTS_LEAGUES.some((l) => l.id === s.league) ? s.league : 'nfl'
      step.team = clip(s.team, 40)
    }
    steps.push(step)
  }
  const sch = r.schedule
  // A real clock time only ("25:99" would show as on and never run).
  const time = typeof sch?.time === 'string' && /^([01]?\d|2[0-3]):[0-5]\d$/.test(sch.time) ? sch.time.padStart(5, '0') : '07:30'
  return {
    id: clip(r.id, 40) || fallbackId,
    name: clip(r.name, 40) || 'Routine',
    phrases,
    steps,
    schedule: { enabled: Boolean(sch?.enabled), time, repeat: REPEATS.includes(sch?.repeat as AutomationRepeat) ? (sch!.repeat as AutomationRepeat) : 'daily' },
    nextAt: r.nextAt,
    lastRunAt: r.lastRunAt,
    createdAt: typeof r.createdAt === 'number' ? r.createdAt : Date.now(),
  }
}

// ---------------- Key phrases ----------------

const LEAD = /^(?:(?:hey|hi|hello|ok|okay|so|um+|uh+|please|yo)\s+)+/
const TAIL = /(?:\s+(?:please|thanks|thank you|now))+$/

/** "Good morning, Watson!" → "good morning": lower case, no punctuation, no "hey"/"please", no "Watson". */
export function normalizePhrase(s: string): string {
  let t = s
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[^a-z0-9' ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  for (let i = 0; i < 2; i++) {
    t = t.replace(LEAD, '').replace(TAIL, '')
    t = t.replace(/^watson\s+/, '').replace(/\s+watson$/, '').trim()
  }
  return t === 'watson' ? '' : t
}

function distance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]
    prev[0] = i
    for (let j = 1; j <= b.length; j++) {
      const up = prev[j]
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1))
      diag = up
    }
  }
  return prev[b.length]
}

/** How alike two normalized phrases are, 0..1 (1 = the same). */
export function similarity(a: string, b: string): number {
  if (!a || !b) return 0
  if (a === b) return 1
  return 1 - distance(a, b) / Math.max(a.length, b.length)
}

/** Everything that runs a routine: its phrases, its name, and "run/start my <name>". */
export function triggersOf(r: Pick<Routine, 'name' | 'phrases'>): string[] {
  const name = normalizePhrase(r.name)
  const out = r.phrases.map(normalizePhrase)
  if (name) out.push(name, `run ${name}`, `run my ${name}`, `start ${name}`, `start my ${name}`, `my ${name}`, `do my ${name}`, `play my ${name}`)
  return [...new Set(out.filter(Boolean))]
}

/**
 * The routine a whole utterance asks for, or null. Only the phrase on its own counts ("brief me on
 * the stock market" goes to the model); small mishearings ("brief me." / "breif me") still match.
 */
export function matchRoutine<R extends Pick<Routine, 'name' | 'phrases'>>(text: string, routines: R[]): R | null {
  const said = normalizePhrase(text)
  if (!said || said.split(' ').length > 8) return null
  let best: { r: R; score: number } | null = null
  for (const r of routines) {
    for (const t of triggersOf(r)) {
      const score = similarity(said, t)
      // Short phrases must match exactly; longer ones may be a letter or two off.
      const need = t.length < 8 ? 1 : t.length < 14 ? 0.84 : 0.82
      if (score >= need && (!best || score > best.score)) best = { r, score }
    }
  }
  return best?.r ?? null
}

/** A routine by name, loosely ("my brief", "daily briefing", "wind down"). */
export function findRoutine<R extends Pick<Routine, 'name'>>(name: string | undefined, routines: R[]): R | null {
  const n = normalizePhrase(name ?? '').replace(/^(my|the)\s+/, '').replace(/\s+routine$/, '')
  if (!n) return null
  const exact = routines.find((r) => normalizePhrase(r.name) === n)
  if (exact) return exact
  const within = routines.find((r) => normalizePhrase(r.name).includes(n) || n.includes(normalizePhrase(r.name)))
  if (within) return within
  const words = n.split(' ').filter((w) => w.length > 3)
  return routines.find((r) => words.some((w) => normalizePhrase(r.name).includes(w.replace(/ing$/, '')))) ?? null
}
