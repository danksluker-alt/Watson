// A graph of functions in Watson's panel (show_panel `graph`): axes through the origin when it's in view, a light grid
// on round numbers, each formula in its own colour (legend in math type), and marked points (roots, a vertex) with
// their coordinates. Drawn here from the formulas (shared/graph.ts), never an image.
import { useMemo } from 'react'
import { sample, ticks } from '@shared/graph'
import { Markdown } from './Markdown'

const COLORS = ['#64d2ff', '#ff9f0a', '#30d158', '#bf5af2']
const W = 560
const H = 230
const PAD = { l: 34, r: 12, t: 12, b: 24 }

const fmt = (v: number) => {
  const r = Math.round(v * 100) / 100
  return Object.is(r, -0) ? '0' : String(r)
}

/**
 * Each marked point's label goes where it overlaps no other label: beside it above or below, right or left, then
 * stacked higher when points sit close together; always inside the graph.
 */
function placeLabels(points: { x: number; y: number; label?: string }[], sx: (v: number) => number, sy: (v: number) => number) {
  const boxes: { x1: number; y1: number; x2: number; y2: number }[] = []
  return points.map((p) => {
    const text = `${p.label ? `${p.label} ` : ''}(${fmt(p.x)}, ${fmt(p.y)})`
    const w = text.length * 6.3
    const cx = sx(p.x)
    const cy = sy(p.y)
    // Beside the point first, then a step further up (points close together stack their labels), right then left.
    const tries = [-8, 17, -24, -40, -56].flatMap((dy) => [
      { dx: 7, dy, anchor: 'start' as const },
      { dx: -7, dy, anchor: 'end' as const },
    ])
    const boxOf = (t: (typeof tries)[number]) => {
      const x1 = t.anchor === 'start' ? cx + t.dx : cx + t.dx - w
      return { x1, x2: x1 + w, y1: cy + t.dy - 11, y2: cy + t.dy + 2 }
    }
    const inside = (b: ReturnType<typeof boxOf>) => b.x1 >= PAD.l && b.x2 <= W - PAD.r && b.y1 >= 0 && b.y2 <= H - PAD.b
    const free = (b: ReturnType<typeof boxOf>) => !boxes.some((o) => b.x1 < o.x2 && b.x2 > o.x1 && b.y1 < o.y2 && b.y2 > o.y1)
    const pick = tries.find((t) => inside(boxOf(t)) && free(boxOf(t))) ?? tries.find((t) => inside(boxOf(t))) ?? tries[0]
    boxes.push(boxOf(pick))
    return { p, text, tx: cx + pick.dx, ty: cy + pick.dy, anchor: pick.anchor }
  })
}

/** "x^2 - 3x + 2" → a legend label in math type ("x^{2} - 3x + 2"). */
const asTex = (e: string) => `$${e.replace(/^\s*(?:y|f\s*\(\s*x\s*\))\s*=\s*/i, '').replace(/\*/g, ' \\cdot ').replace(/\^(\w+|\([^)]*\))/g, (_m, p: string) => `^{${p.replace(/^\(|\)$/g, '')}}`).replace(/sqrt\(([^)]*)\)/g, '\\sqrt{$1}').replace(/\bpi\b/g, '\\pi ')}$`

export function Graph({ functions, x, points, yLabel }: { functions: string[]; x?: [number, number]; points?: { x: number; y: number; label?: string }[]; yLabel?: string }) {
  const [from, to] = x && x[1] > x[0] ? x : [-10, 10]
  const data = useMemo(() => {
    try {
      return sample(functions, from, to)
    } catch {
      return null
    }
  }, [functions.join('|'), from, to])
  if (!data) return <div className="card muted small">That formula couldn’t be drawn.</div>
  // Marked points widen the y range so they're always in view.
  let { yMin, yMax } = data
  for (const p of points ?? []) {
    if (p.y < yMin) yMin = p.y - (yMax - yMin) * 0.08
    if (p.y > yMax) yMax = p.y + (yMax - yMin) * 0.08
  }
  const sx = (v: number) => PAD.l + ((v - from) / (to - from)) * (W - PAD.l - PAD.r)
  const sy = (v: number) => PAD.t + (1 - (v - yMin) / (yMax - yMin)) * (H - PAD.t - PAD.b)
  const xt = ticks(from, to, 8)
  const yt = ticks(yMin, yMax, 6)
  const axisX = yMin <= 0 && yMax >= 0 ? sy(0) : H - PAD.b
  const axisY = from <= 0 && to >= 0 ? sx(0) : PAD.l
  const path = (pts: ({ x: number; y: number } | null)[]) => {
    let d = ''
    let pen = false
    for (const p of pts) {
      if (!p || p.y < yMin - (yMax - yMin) || p.y > yMax + (yMax - yMin)) {
        pen = false
        continue
      }
      d += `${pen ? 'L' : 'M'}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`
      pen = true
    }
    return d
  }
  return (
    <div className="card graph-card">
      {yLabel && <div className="muted small chart-ylabel">{yLabel}</div>}
      <svg viewBox={`0 0 ${W} ${H}`} className="graph" role="img" aria-label={`Graph of ${functions.join(', ')}`}>
        <defs>
          <clipPath id="graph-area">
            <rect x={PAD.l} y={PAD.t} width={W - PAD.l - PAD.r} height={H - PAD.t - PAD.b} />
          </clipPath>
        </defs>
        {xt.map((v) => (
          <line key={`gx${v}`} className="graph-grid" x1={sx(v)} x2={sx(v)} y1={PAD.t} y2={H - PAD.b} />
        ))}
        {yt.map((v) => (
          <line key={`gy${v}`} className="graph-grid" x1={PAD.l} x2={W - PAD.r} y1={sy(v)} y2={sy(v)} />
        ))}
        <line className="graph-axis" x1={PAD.l} x2={W - PAD.r} y1={axisX} y2={axisX} />
        <line className="graph-axis" x1={axisY} x2={axisY} y1={PAD.t} y2={H - PAD.b} />
        {xt.map((v) => (
          <text key={`tx${v}`} className="graph-tick" x={sx(v)} y={H - 8} textAnchor="middle">
            {fmt(v)}
          </text>
        ))}
        {yt.map((v) => (
          <text key={`ty${v}`} className="graph-tick" x={PAD.l - 6} y={sy(v) + 3.5} textAnchor="end">
            {fmt(v)}
          </text>
        ))}
        <g clipPath="url(#graph-area)">
          {data.lines.map((l, i) => (
            <path key={i} className="graph-line" d={path(l.points)} stroke={COLORS[i % COLORS.length]} />
          ))}
        </g>
        {placeLabels(points ?? [], sx, sy).map(({ p, tx, ty, anchor, text }, i) => (
          <g key={`p${i}`} className="graph-point">
            <circle cx={sx(p.x)} cy={sy(p.y)} r={4} />
            <text x={tx} y={ty} textAnchor={anchor}>
              {text}
            </text>
          </g>
        ))}
      </svg>
      <div className="graph-legend">
        {functions.map((f, i) => (
          <span key={f} className="graph-key">
            <i style={{ background: COLORS[i % COLORS.length] }} />
            <Markdown text={asTex(f)} />
          </span>
        ))}
      </div>
    </div>
  )
}
