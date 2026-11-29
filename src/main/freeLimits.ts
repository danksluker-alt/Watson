// Telling a free chat site's real answer from its "you've hit the limit" / "sign in" walls, and
// checking a copied answer against what was on screen. Pure, so it can be unit-tested.

export type Limit = { reason: string; until: number }

const HOUR = 3600_000
/** When a site says it's limited but not until when. */
export const DEFAULT_COOLDOWN = 3 * HOUR
/** A site that couldn't be used at all (no message box, an error): tried again later. */
export const ERROR_COOLDOWN = 30 * 60_000

/** Walls and errors, worded the way the sites word them. Calculus limits ("the limit as x → 0") are not walls. */
const WALLS: { re: RegExp; reason: string }[] = [
  { re: /\b(you'?ve|you have) (reached|hit|used up|exceeded) (your|the|our) ([\w-]+ ){0,3}(limit|quota|cap)\b/i, reason: 'hit its free limit' },
  { re: /\b(usage|message|rate|daily|free[- ]plan|free[- ]tier) (limit|cap) (reached|exceeded|hit)\b/i, reason: 'hit its free limit' },
  { re: /\bout of (free )?(messages|queries|searches|credits|requests)\b/i, reason: 'is out of free messages' },
  { re: /\btoo many (requests|messages)\b/i, reason: 'is busy right now' },
  { re: /\b(upgrade|subscribe) (to|for) (plus|pro|premium|advanced|gemini advanced|perplexity pro|copilot pro|chatgpt plus|continue|keep)\b/i, reason: 'wants an upgrade' },
  { re: /\b(log ?in|sign ?in|sign ?up|create an account) to (continue|keep (chatting|going|using)|use|get (smarter|more)|start)\b/i, reason: 'wants you to sign in' },
  { re: /\b(verify|confirm) (that )?you('?re| are) (a )?human\b|\bcaptcha\b|\bare you a robot\b/i, reason: 'wants a human check' },
  { re: /\b(something went wrong|an error occurred|network error|unable to (load|generate)|there was an error generating)\b/i, reason: 'had an error' },
  { re: /\b(at|over) capacity\b/i, reason: 'is at capacity' },
]

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/** "try again after 4:30 PM", "resets in 3 hours", "in 45 minutes", "until tomorrow", "after Dec 3". */
export function retryAt(text: string, now: number): number | null {
  const t = text.toLowerCase()
  const rel = /\b(?:in|after|for)\s+(?:about\s+)?(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)\b/.exec(t)
  if (rel) {
    const n = Number(rel[1])
    return now + (rel[2].startsWith('h') ? n * HOUR : n * 60_000)
  }
  const clock = /\b(?:after|at|until|till|by)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/.exec(t)
  if (clock && (clock[2] || clock[3])) {
    let h = Number(clock[1]) % 12
    if (clock[3] === 'pm') h += 12
    if (!clock[3] && Number(clock[1]) >= 12) h = Number(clock[1]) % 24
    const d = new Date(now)
    d.setHours(h, Number(clock[2] ?? 0), 0, 0)
    if (d.getTime() <= now) d.setDate(d.getDate() + 1)
    return d.getTime()
  }
  const date = /\b(?:after|on|until)\s+([a-z]{3})[a-z]*\.?\s+(\d{1,2})\b/.exec(t)
  if (date && MONTHS.includes(date[1])) {
    const d = new Date(now)
    d.setMonth(MONTHS.indexOf(date[1]), Number(date[2]))
    d.setHours(0, 0, 0, 0)
    if (d.getTime() <= now) d.setFullYear(d.getFullYear() + 1)
    return d.getTime()
  }
  if (/\b(until|after|resets?|come back|try again) tomorrow\b/.test(t)) {
    const d = new Date(now)
    d.setDate(d.getDate() + 1)
    d.setHours(0, 5, 0, 0)
    return d.getTime()
  }
  return null
}

/**
 * Whether the text after the question is a wall instead of an answer. Only short texts count, or
 * a wall right at the start: a long real answer that happens to mention "sign in" is an answer.
 */
export function detectLimit(text: string, now = Date.now()): Limit | null {
  const t = text.trim()
  if (!t) return null
  const head = t.length > 700 ? t.slice(0, 300) : t
  for (const w of WALLS) {
    if (!w.re.test(head)) continue
    const until = retryAt(head, now)
    // Never wait more than two days, never less than ten minutes.
    const clamp = (v: number) => Math.min(now + 48 * HOUR, Math.max(now + 10 * 60_000, v))
    return { reason: w.reason, until: clamp(until ?? now + (w.reason === 'had an error' || w.reason === 'is busy right now' ? ERROR_COOLDOWN : DEFAULT_COOLDOWN)) }
  }
  return null
}

const words = (s: string) => (s.toLowerCase().match(/[a-z]{3,}/g) ?? []).filter((w) => !/^(the|and|for|that|with|this|from|are|was|you|your)$/.test(w))

/**
 * A copied answer (from the site's Copy button) belongs to the answer that was on screen: most of
 * the on-screen words are in it. Guards against copying the wrong message or stale clipboard text.
 */
export function copiedMatches(onScreen: string, copied: string): boolean {
  const c = copied.trim()
  if (!c) return false
  const seen = words(onScreen)
  if (seen.length < 4) return c.length < Math.max(400, onScreen.length * 6)
  const have = new Set(words(c))
  const hits = seen.filter((w) => have.has(w)).length
  return hits / seen.length >= 0.6 && c.length < Math.max(2000, onScreen.length * 4)
}
