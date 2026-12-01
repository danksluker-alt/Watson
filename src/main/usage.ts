// Tracks what Watson spends on the API today, so the daily budget can stop it.
import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'

// $ per million tokens (Claude API list prices).
const PRICES: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }> = {
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
}
const WEB_SEARCH_USD = 0.01

type UsageLike = {
  input_tokens?: number | null
  output_tokens?: number | null
  cache_read_input_tokens?: number | null
  cache_creation_input_tokens?: number | null
  server_tool_use?: { web_search_requests?: number | null } | null
}

type Day = { date: string; usd: number; calls: number; planRuns?: number }
/** usage.json: today, plus the last 90 days (for the dashboard's insights). */
type Store = Day & { past?: Day[] }

const file = () => path.join(app.getPath('userData'), 'usage.json')
const today = () => new Date().toLocaleDateString('en-CA')

let past: Day[] = []

function load(): Day {
  try {
    const d = JSON.parse(fs.readFileSync(file(), 'utf8')) as Store
    past = Array.isArray(d.past) ? d.past.filter((x) => x && typeof x.date === 'string').slice(-90) : []
    if (d.date === today()) return { date: d.date, usd: d.usd || 0, calls: d.calls || 0, planRuns: d.planRuns || 0 }
    // A new day: yesterday's numbers join the history.
    if (d.date && (d.calls || d.planRuns)) past = [...past.filter((x) => x.date !== d.date), { date: d.date, usd: d.usd || 0, calls: d.calls || 0, planRuns: d.planRuns || 0 }].slice(-90)
  } catch {
    /* first run */
  }
  return { date: today(), usd: 0, calls: 0, planRuns: 0 }
}

let day = load()

/** A new day started while Watson was running: today's numbers move into the history. */
function roll() {
  if (day.date === today()) return
  if (day.calls || day.planRuns) past = [...past.filter((x) => x.date !== day.date), day].slice(-90)
  day = { date: today(), usd: 0, calls: 0, planRuns: 0 }
}

function save() {
  try {
    fs.writeFileSync(file(), JSON.stringify({ ...day, past }))
  } catch {
    /* not fatal */
  }
}

/** A model call on the user's Claude plan (nothing spent, but counted for the insights). */
export function recordPlanRun() {
  roll()
  day.planRuns = (day.planRuns ?? 0) + 1
  save()
}

/** The last `n` days, oldest first (days with nothing are filled in). */
export function usageDays(n = 30): Day[] {
  roll()
  const all = new Map([...past, day].map((d) => [d.date, d]))
  return Array.from({ length: n }, (_, i) => {
    const d = new Date()
    d.setDate(d.getDate() - (n - 1 - i))
    const key = d.toLocaleDateString('en-CA')
    return all.get(key) ?? { date: key, usd: 0, calls: 0, planRuns: 0 }
  })
}

export function costOf(model: string, u: UsageLike): number {
  const p = PRICES[model] ?? PRICES['claude-sonnet-5-5']
  return (
    ((u.input_tokens ?? 0) * p.input +
      (u.output_tokens ?? 0) * p.output +
      (u.cache_read_input_tokens ?? 0) * p.cacheRead +
      (u.cache_creation_input_tokens ?? 0) * p.cacheWrite) /
      1_000_000 +
    (u.server_tool_use?.web_search_requests ?? 0) * WEB_SEARCH_USD
  )
}

export function record(model: string, u: UsageLike): number {
  roll()
  day.usd += costOf(model, u)
  day.calls += 1
  save()
  return day.usd
}

export function spentToday(): number {
  roll()
  return day.usd
}
