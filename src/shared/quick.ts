// Things Watson does on the Mac with no model call: arithmetic, focus sessions, keeping the Mac awake.
// Pure, so it's unit-tested.

// ---------------- Calculator ----------------

const WORDS: [RegExp, string][] = [
  [/\bsquare root of\b/g, 'sqrt '],
  [/\bcube root of\b/g, 'cbrt '],
  [/\bto the power of\b|\braised to( the)?\b/g, '^'],
  [/\bsquared\b/g, '^2'],
  [/\bcubed\b/g, '^3'],
  [/\bmultiplied by\b|\btimes\b/g, '*'],
  [/\bdivided by\b|\bover\b/g, '/'],
  [/\bplus\b|\badded to\b/g, '+'],
  [/\bminus\b|\btake away\b/g, '-'],
  [/\bpercent\b/g, '%'],
  [/\bhalf of\b/g, '0.5 * '],
  [/\btwice\b/g, '2 * '],
  [/\bpoint\b/g, '.'],
]

/** "What's 18% of 64?" → 11.52; "12 times 7" → 84; null when it isn't plain arithmetic. */
export function calculate(text: string): { expression: string; value: number } | null {
  let t = text
    .toLowerCase()
    .trim()
    .replace(/[?!]+$/, '')
    .replace(/^(hey |ok |okay )?watson,?\s*/, '')
    .replace(/^(what'?s|what is|calculate|compute|how much is|work out|tell me)\s+/, '')
    .replace(/,(?=\d{3}\b)/g, '')
    .trim()
  if (!/\d/.test(t) || t.length > 120) return null
  for (const [re, op] of WORDS) t = t.replace(re, op)
  t = t.replace(/[×x](?=\s*[\d(])/g, '*').replace(/÷/g, '/').replace(/\s+/g, ' ').trim()
  // "18% of 64" → (18/100)*64; a lone "15%" → 0.15
  t = t.replace(/(\d+(?:\.\d+)?)\s*%\s*of\b/g, '($1/100)*').replace(/(\d+(?:\.\d+)?)\s*%/g, '($1/100)')
  if (/[^\d+\-*/^().\s a-z]/.test(t)) return null
  if (/[a-z]/.test(t.replace(/\b(sqrt|cbrt)\b/g, ''))) return null
  if (!/[+\-*/^]|sqrt|cbrt|\/100/.test(t)) return null
  try {
    const value = evaluate(t)
    if (!Number.isFinite(value)) return null
    return { expression: prettyExpr(text), value }
  } catch {
    return null
  }
}

/** A recursive-descent parser: + - * / ^, parentheses, unary minus, sqrt/cbrt. No eval. */
function evaluate(src: string): number {
  const tokens = src.match(/\d+(?:\.\d+)?|sqrt|cbrt|[+\-*/^()]/g) ?? []
  let i = 0
  const peek = () => tokens[i]
  const take = () => tokens[i++]
  const primary = (): number => {
    const t = take()
    if (t === undefined) throw new Error('end')
    if (t === '(') {
      const v = sum()
      if (take() !== ')') throw new Error(')')
      return v
    }
    if (t === '-') return -power()
    if (t === '+') return power()
    if (t === 'sqrt') return Math.sqrt(power())
    if (t === 'cbrt') return Math.cbrt(power())
    const n = Number(t)
    if (Number.isNaN(n)) throw new Error(t)
    return n
  }
  const power = (): number => {
    const base = primary()
    if (peek() === '^') {
      take()
      return base ** power()
    }
    return base
  }
  const product = (): number => {
    let v = power()
    while (peek() === '*' || peek() === '/' || peek() === '(' || peek() === 'sqrt') {
      const op = peek() === '(' || peek() === 'sqrt' ? '*' : take()
      const r = power()
      v = op === '*' ? v * r : v / r
    }
    return v
  }
  const sum = (): number => {
    let v = product()
    while (peek() === '+' || peek() === '-') {
      const op = take()
      const r = product()
      v = op === '+' ? v + r : v - r
    }
    return v
  }
  const v = sum()
  if (i !== tokens.length) throw new Error('left over')
  return v
}

const prettyExpr = (text: string) =>
  text
    .trim()
    .replace(/[?!]+$/, '')
    .replace(/^(hey |ok |okay )?watson,?\s*/i, '')
    .replace(/^(what'?s|what is|calculate|compute|how much is|work out|tell me)\s+/i, '')
    .replace(/^./, (c) => c.toUpperCase())

/** 11.52, 1,234,567, 0.333333; very big or small numbers in scientific form. */
export function formatNumber(v: number): string {
  if (v !== 0 && (Math.abs(v) >= 1e15 || Math.abs(v) < 1e-6)) return v.toExponential(4)
  const rounded = Math.round(v * 1e6) / 1e6
  return rounded.toLocaleString('en-US', { maximumFractionDigits: 6 })
}

// ---------------- Focus sessions and keeping awake ----------------

const NUM: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, ten: 10, fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty-five': 45, fifty: 50, sixty: 60, ninety: 90 }
const n = (w: string) => (/^\d+$/.test(w) ? Number(w) : (NUM[w] ?? NaN))

const clean = (text: string) => text.toLowerCase().replace(/[.!?,]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(hey |ok |okay )?watson /, '').replace(/^please /, '')

/** "Start a focus session", "pomodoro", "focus for 50 minutes", "stop focusing". */
export function matchFocus(text: string): { action: 'start'; minutes: number } | { action: 'stop' } | null {
  const t = clean(text)
  if (/^(stop|end|cancel|finish) (the |my |this )?(focus|pomodoro)( session| timer)?$|^stop focusing$/.test(t)) return { action: 'stop' }
  const m = /^(?:start |begin )?(?:a |my )?(?:focus|pomodoro)(?: session| timer)?(?: for (\S+) (?:minutes?|mins?))?$|^(?:let'?s |i want to |help me )?focus for (\S+) (?:minutes?|mins?)$/.exec(t)
  if (!m) return null
  const minutes = m[1] ?? m[2] ? n(m[1] ?? m[2]) : 25
  return Number.isFinite(minutes) && minutes > 0 && minutes <= 240 ? { action: 'start', minutes } : null
}

/** "Keep my Mac awake (for 2 hours)", "let my Mac sleep". minutes 0 = until told otherwise (12 h at most). */
export function matchAwake(text: string): { action: 'start'; minutes: number } | { action: 'stop' } | null {
  const t = clean(text)
  if (/^(let|allow) (my |the )?(mac|computer|screen) (go to )?sleep( again| now)?$|^stop keeping (my |the )?(mac|computer|screen) awake$|^(you can )?let it sleep$/.test(t)) return { action: 'stop' }
  const m = /^(?:keep|stay) (?:my |the )?(?:mac |computer |screen )?awake(?: for (\S+) (hours?|hrs?|minutes?|mins?))?$|^don'?t let (?:my |the )?(?:mac|computer|screen) sleep(?: for (\S+) (hours?|hrs?|minutes?|mins?))?$/.exec(t)
  if (!m) return null
  const amount = m[1] ?? m[3]
  const unit = m[2] ?? m[4]
  if (!amount) return { action: 'start', minutes: 0 }
  const v = n(amount)
  if (!Number.isFinite(v) || v <= 0) return null
  const minutes = /^h/.test(unit) ? v * 60 : v
  return minutes <= 24 * 60 ? { action: 'start', minutes } : null
}
