// Graphs of functions in Watson's panel (show_panel `graph`): a small, safe math reader (never eval) and the sampling
// that turns "x^2 - 3x + 2" into points, with breaks at jumps (1/x, tan x). Pure, unit-tested.

type Node = (x: number) => number

const FUNCS: Record<string, (v: number) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  arcsin: Math.asin,
  arccos: Math.acos,
  arctan: Math.atan,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  sqrt: Math.sqrt,
  abs: Math.abs,
  ln: Math.log,
  log: Math.log10,
  exp: Math.exp,
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
  sec: (v) => 1 / Math.cos(v),
  csc: (v) => 1 / Math.sin(v),
  cot: (v) => 1 / Math.tan(v),
}
const CONSTS: Record<string, number> = { pi: Math.PI, e: Math.E, tau: 2 * Math.PI }

/**
 * Reads a formula in x: + − × ÷ ^, parentheses, implicit multiplication ("2x", "3(x+1)", "x sin x"), functions above,
 * pi and e, "y =" or "f(x) =" in front. Throws on anything else.
 */
export function compile(src: string): Node {
  const s = src
    .replace(/^\s*(?:y|f\s*\(\s*x\s*\)|g\s*\(\s*x\s*\)|h\s*\(\s*x\s*\))\s*=/i, '')
    .replace(/[−–]/g, '-')
    .replace(/[×·*]/g, '*')
    .replace(/÷/g, '/')
    .replace(/π/g, 'pi')
    .replace(/√/g, 'sqrt')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/\\(?:left|right)/g, '')
    .replace(/\\cdot/g, '*')
    .replace(/\\(sin|cos|tan|ln|log|exp|sqrt|pi)/g, '$1')
    .replace(/\\frac\s*{([^{}]*)}\s*{([^{}]*)}/g, '(($1)/($2))')
    .replace(/[{}]/g, (c) => (c === '{' ? '(' : ')'))
    .toLowerCase()
  let i = 0
  const peek = () => s[i]
  const space = () => {
    while (s[i] === ' ') i++
  }
  const fail = (): never => {
    throw new Error(`Can't read "${src}"`)
  }

  // expr := term (('+'|'-') term)*
  const expr = (): Node => {
    let left = term()
    for (;;) {
      space()
      const c = peek()
      if (c !== '+' && c !== '-') return left
      i++
      const right = term()
      const l = left
      left = c === '+' ? (x) => l(x) + right(x) : (x) => l(x) - right(x)
    }
  }
  // term := unary (('*'|'/'|implicit) unary)*
  const term = (): Node => {
    let left = unary()
    for (;;) {
      space()
      const c = peek()
      if (c === '*' || c === '/') {
        i++
        const right = unary()
        const l = left
        left = c === '*' ? (x) => l(x) * right(x) : (x) => l(x) / right(x)
        continue
      }
      // Implicit: a number, a letter or "(" right after something ("2x", "x(x+1)", "3 sin x").
      if (c !== undefined && /[a-z0-9.(]/.test(c)) {
        const right = unary()
        const l = left
        left = (x) => l(x) * right(x)
        continue
      }
      return left
    }
  }
  // unary := '-' unary | power
  const unary = (): Node => {
    space()
    if (peek() === '-') {
      i++
      const v = unary()
      return (x) => -v(x)
    }
    if (peek() === '+') {
      i++
      return unary()
    }
    return power()
  }
  // power := atom ('^' unary)?   (right-associative: 2^3^2 = 2^9)
  const power = (): Node => {
    const base = atom()
    space()
    if (peek() === '^') {
      i++
      const exp = unary()
      return (x) => Math.pow(base(x), exp(x))
    }
    return base
  }
  const atom = (): Node => {
    space()
    const c = peek()
    if (c === undefined) return fail()
    if (c === '(') {
      i++
      const v = expr()
      space()
      if (peek() !== ')') return fail()
      i++
      return v
    }
    if (c === '|') {
      i++
      const v = expr()
      space()
      if (peek() !== '|') return fail()
      i++
      return (x) => Math.abs(v(x))
    }
    const num = /^\d*\.?\d+(?:e[+-]?\d+)?/.exec(s.slice(i))
    if (num) {
      i += num[0].length
      const n = Number(num[0])
      return () => n
    }
    const word = /^[a-z]+/.exec(s.slice(i))
    if (word) {
      const w = word[0]
      // The longest known name at this point ("sinx" = sin x, "xsin" isn't a thing, "pix" = pi·x).
      const fn = Object.keys(FUNCS).sort((a, b) => b.length - a.length).find((f) => w.startsWith(f))
      if (fn) {
        i += fn.length
        const arg = power()
        const f = FUNCS[fn]
        return (x) => f(arg(x))
      }
      const k = Object.keys(CONSTS).sort((a, b) => b.length - a.length).find((name) => w.startsWith(name))
      if (k) {
        i += k.length
        const v = CONSTS[k]
        return () => v
      }
      if (w[0] === 'x') {
        i += 1
        return (x) => x
      }
    }
    return fail()
  }

  const f = expr()
  space()
  if (i < s.length) fail()
  return f
}

export type GraphLine = { label: string; points: ({ x: number; y: number } | null)[] }

/**
 * Samples each formula across [from, to] (300 steps). A jump past the visible range (an asymptote) or a value that
 * isn't a number breaks the line (null), so 1/x isn't drawn as a wall.
 */
export function sample(exprs: string[], from: number, to: number, steps = 300): { lines: GraphLine[]; yMin: number; yMax: number } {
  const lines: GraphLine[] = []
  const all: number[] = []
  for (const e of exprs) {
    const f = compile(e)
    const pts: ({ x: number; y: number } | null)[] = []
    for (let k = 0; k <= steps; k++) {
      const x = from + ((to - from) * k) / steps
      const y = f(x)
      pts.push(Number.isFinite(y) ? { x, y } : null)
      if (Number.isFinite(y)) all.push(y)
    }
    lines.push({ label: e, points: pts })
  }
  // The y range: the middle 96% of values (a tan x spike doesn't flatten everything else), a little room around.
  const sorted = all.sort((a, b) => a - b)
  let yMin = sorted.length ? sorted[Math.floor(sorted.length * 0.02)] : -1
  let yMax = sorted.length ? sorted[Math.ceil(sorted.length * 0.98) - 1] : 1
  if (yMin === yMax) {
    yMin -= 1
    yMax += 1
  }
  const pad = (yMax - yMin) * 0.08
  yMin -= pad
  yMax += pad
  const span = yMax - yMin
  for (const l of lines)
    for (let k = 1; k < l.points.length; k++) {
      const a = l.points[k - 1]
      const b = l.points[k]
      if (a && b && Math.abs(b.y - a.y) > span * 1.5) l.points[k] = null
    }
  return { lines, yMin, yMax }
}

/** Round tick values for an axis: about `count` of them, at 1, 2 or 5 × a power of ten. */
export function ticks(min: number, max: number, count = 6): number[] {
  const raw = (max - min) / count
  const mag = Math.pow(10, Math.floor(Math.log10(raw)))
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw
  const out: number[] = []
  if (!Number.isFinite(min) || !Number.isFinite(max) || !(step > 0) || !Number.isFinite(step)) return out
  // Capped, and stopped when a step no longer moves the value (a range like 1e16…1e16+5 once looped forever).
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9 && out.length < 50; v += step) {
    out.push(Math.abs(v) < step * 1e-9 ? 0 : Number(v.toPrecision(12)))
    if (v + step === v) break
  }
  return out
}
