// Watson's particle orb: where each dot sits for a shape. Every shape is n points inside the unit
// sphere (x, y, z in [-1, 1]; y up), placed along edges for the wireframes and on surfaces for the
// rest, deterministic (no randomness) so the same shape always looks the same. Pure; colours and dot
// counts come from the shared design (design/watson-design.json).

import { DESIGN } from './design.ts'

export const ORB_SHAPES = ['sphere', 'icosahedron', 'cube', 'octahedron', 'tetrahedron', 'helix', 'torus', 'disc', 'clusters'] as const
export type OrbShape = (typeof ORB_SHAPES)[number]

export const isOrbShape = (v: unknown): v is OrbShape => typeof v === 'string' && (ORB_SHAPES as readonly string[]).includes(v)

/** The colours an area can take (the Brain page's palette). The first is Watson's own. */
export const ORB_COLORS = DESIGN.orb.palette
export const ORB_DEFAULT_COLOR = ORB_COLORS[0]

export const SHAPE_LABEL: Record<OrbShape, string> = {
  sphere: 'Sphere',
  icosahedron: 'Icosahedron',
  cube: 'Cube',
  octahedron: 'Diamond',
  tetrahedron: 'Pyramid',
  helix: 'Helix',
  torus: 'Ring',
  disc: 'Wave',
  clusters: 'Clusters',
}

/** How many dots an orb of this size (CSS px) draws: about 120 at 22 px, 900 at the 220 px hero. */
export const dotCount = (size: number) => Math.round(Math.max(DESIGN.orb.dots.min, Math.min(DESIGN.orb.dots.max, DESIGN.orb.dots.base + size * DESIGN.orb.dots.perPoint)))

type V = [number, number, number]

/** A small, fixed pseudo-random sequence (so shapes don't change between runs). */
function rand(seed: number) {
  let s = seed >>> 0 || 1
  return () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return ((s >>> 0) % 100000) / 100000
  }
}

function fibonacci(n: number, r = 1): V[] {
  const out: V[] = []
  const golden = Math.PI * (3 - Math.sqrt(5))
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n
    const rad = Math.sqrt(1 - y * y)
    const t = golden * i
    out.push([Math.cos(t) * rad * r, y * r, Math.sin(t) * rad * r])
  }
  return out
}

/** n points spread evenly along the edges (by length), the vertices scaled to fit the unit sphere. */
function onEdges(verts: V[], edges: [number, number][], n: number): V[] {
  const max = Math.max(...verts.map((v) => Math.hypot(...v)))
  const vs = verts.map((v) => v.map((c) => (c / max) * 0.92) as V)
  const lens = edges.map(([a, b]) => Math.hypot(vs[a][0] - vs[b][0], vs[a][1] - vs[b][1], vs[a][2] - vs[b][2]))
  const total = lens.reduce((x, y) => x + y, 0)
  const out: V[] = []
  for (let i = 0; i < n; i++) {
    let d = ((i + 0.5) / n) * total
    let e = 0
    while (e < edges.length - 1 && d > lens[e]) d -= lens[e++]
    const t = Math.min(1, d / lens[e])
    const [a, b] = edges[e]
    out.push([vs[a][0] + (vs[b][0] - vs[a][0]) * t, vs[a][1] + (vs[b][1] - vs[a][1]) * t, vs[a][2] + (vs[b][2] - vs[a][2]) * t])
  }
  return out
}

/** Every pair of vertices at the shortest distance: the edges of a regular solid. */
function shortEdges(vs: V[]): [number, number][] {
  let min = Infinity
  for (let i = 0; i < vs.length; i++) for (let j = i + 1; j < vs.length; j++) min = Math.min(min, Math.hypot(vs[i][0] - vs[j][0], vs[i][1] - vs[j][1], vs[i][2] - vs[j][2]))
  const out: [number, number][] = []
  for (let i = 0; i < vs.length; i++) for (let j = i + 1; j < vs.length; j++) if (Math.hypot(vs[i][0] - vs[j][0], vs[i][1] - vs[j][1], vs[i][2] - vs[j][2]) < min * 1.01) out.push([i, j])
  return out
}

const PHI = (1 + Math.sqrt(5)) / 2

const SOLIDS: Record<'icosahedron' | 'cube' | 'octahedron' | 'tetrahedron', V[]> = {
  icosahedron: [
    [-1, PHI, 0], [1, PHI, 0], [-1, -PHI, 0], [1, -PHI, 0],
    [0, -1, PHI], [0, 1, PHI], [0, -1, -PHI], [0, 1, -PHI],
    [PHI, 0, -1], [PHI, 0, 1], [-PHI, 0, -1], [-PHI, 0, 1],
  ],
  cube: [
    [-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1],
    [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1],
  ],
  octahedron: [[1, 0, 0], [-1, 0, 0], [0, 1.25, 0], [0, -1.25, 0], [0, 0, 1], [0, 0, -1]],
  tetrahedron: [
    [0, 1, 0],
    [0.943, -0.333, 0],
    [-0.471, -0.333, 0.816],
    [-0.471, -0.333, -0.816],
  ],
}

/** The points of a shape, flat [x0, y0, z0, x1, …], every coordinate within [-1, 1]. */
export function shapePoints(shape: OrbShape, n: number): Float32Array {
  const count = Math.max(1, Math.floor(n))
  let pts: V[]
  switch (shape) {
    case 'icosahedron':
    case 'cube':
    case 'tetrahedron': {
      const vs = SOLIDS[shape]
      pts = onEdges(vs, shortEdges(vs), count)
      break
    }
    case 'octahedron': {
      const vs = SOLIDS.octahedron
      // A diamond: the long vertical axis, so the edges are listed by hand.
      const edges: [number, number][] = [[0, 2], [0, 3], [0, 4], [0, 5], [1, 2], [1, 3], [1, 4], [1, 5], [4, 2], [4, 3], [5, 2], [5, 3]]
      pts = onEdges(vs, edges, count)
      break
    }
    case 'helix': {
      // Two strands, three turns, top to bottom.
      pts = []
      for (let i = 0; i < count; i++) {
        const strand = i % 2
        const t = Math.floor(i / 2) / Math.max(1, Math.ceil(count / 2) - 1)
        const a = t * Math.PI * 6 + strand * Math.PI
        pts.push([Math.cos(a) * 0.55, 0.92 - t * 1.84, Math.sin(a) * 0.55])
      }
      break
    }
    case 'torus': {
      // An even ring surface: around the ring in order, around the tube by the golden ratio.
      const R = 0.66
      const r = 0.26
      const g = (Math.sqrt(5) - 1) / 2
      pts = []
      for (let i = 0; i < count; i++) {
        const v = (i / count) * Math.PI * 2
        const u = ((i * g * 9) % 1) * Math.PI * 2
        pts.push([(R + r * Math.cos(u)) * Math.cos(v), r * Math.sin(u), (R + r * Math.cos(u)) * Math.sin(v)])
      }
      break
    }
    case 'disc': {
      // A flat disc with a soft wave across it (sunflower spacing).
      const golden = Math.PI * (3 - Math.sqrt(5))
      pts = []
      for (let i = 0; i < count; i++) {
        const rad = Math.sqrt((i + 0.5) / count) * 0.95
        const a = i * golden
        const x = Math.cos(a) * rad
        const z = Math.sin(a) * rad
        pts.push([x, Math.sin(x * 3.2) * 0.12 + Math.cos(z * 2.6) * 0.08, z])
      }
      break
    }
    case 'clusters': {
      // Two loose balls side by side, denser in the middle.
      const r = rand(7)
      pts = fibonacci(count, 1).map((p, i) => {
        const k = 0.18 + 0.24 * Math.cbrt(r())
        const c = i % 2 ? 0.46 : -0.46
        return [c + p[0] * k * 1.25, p[1] * k * 1.25 + (i % 2 ? 0.12 : -0.12), p[2] * k * 1.25] as V
      })
      break
    }
    default:
      pts = fibonacci(count, 0.92)
  }
  const out = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    out[i * 3] = Math.max(-1, Math.min(1, pts[i][0]))
    out[i * 3 + 1] = Math.max(-1, Math.min(1, pts[i][1]))
    out[i * 3 + 2] = Math.max(-1, Math.min(1, pts[i][2]))
  }
  return out
}

/** An area's look from its name, before the user picks one (the shapes the owner chose). */
export function defaultLook(name: string): { shape: OrbShape; color: string } {
  const n = name.toLowerCase()
  if (/school|class|course|study|college|uni/.test(n)) return { shape: 'icosahedron', color: '#8fd6a0' }
  if (/app|code|dev|project|software|bloom/.test(n)) return { shape: 'cube', color: '#7fe0c4' }
  if (/business|work|job|company|startup|client/.test(n)) return { shape: 'octahedron', color: '#f2a0b6' }
  if (/financ|money|invest|stock|budget/.test(n)) return { shape: 'helix', color: '#5fd0e0' }
  if (/health|fitness|gym|run|sport|diet/.test(n)) return { shape: 'torus', color: '#ff9f8a' }
  if (/personal|family|friend|home|life/.test(n)) return { shape: 'disc', color: '#f4c08a' }
  if (/prefer/.test(n)) return { shape: 'sphere', color: ORB_DEFAULT_COLOR }
  return { shape: 'tetrahedron', color: '#c9a6ff' }
}
