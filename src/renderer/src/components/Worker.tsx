// A little pixel worker at a desk: one per AI on the dashboard's agents room. Our own characters, drawn
// as SVG pixels (no images): side view, sitting at a desk facing the monitor. The pose comes from
// `poseOf` and, when idle, the activity from `idleActivity` (src/shared/agentRoom.ts): asleep on the desk,
// a game of pong, a book, a coffee, headphones on, a wave hello, or an empty chair on a day off.
// Working poses always animate; idle activities only while the room is awake (`.room-awake`: the
// dashboard focused and touched in the last 90 s), so a dashboard left open costs nothing.
import { useId, type ReactNode } from 'react'
import type { Activity, Look, Pose } from '@shared/agentRoom'

// The scene is 48×34 "pixels"; the worker is drawn at (OX, OY). The room is a little retro office: striped
// wallpaper over wood panelling, a plank floor, a window whose sky follows the real time of day, a brass wall
// clock showing the real time, a plant, a beige CRT whose status lamp says what the AI is doing, and an in-tray
// whose stack of paper grows with today's requests.
const W = 48
const H = 34
const OX = 8
const OY = 7

type Palette = Record<string, string>

/** Rows of characters → one rect per horizontal run of the same colour. */
function pixels(rows: string[], pal: Palette, ox = 0, oy = 0): ReactNode[] {
  const out: ReactNode[] = []
  rows.forEach((row, y) => {
    let x = 0
    while (x < row.length) {
      const c = row[x]
      let n = 1
      while (row[x + n] === c) n++
      if (c !== '.' && pal[c]) out.push(<rect key={`${x}-${y}`} x={ox + x} y={oy + y} width={n} height={1} fill={pal[c]} />)
      x += n
    }
  })
  return out
}

/**
 * The same rows drawn at twice the resolution, shaded: each pixel becomes four half-pixels, edges next to empty space
 * get a darker outline on the far side and a rim of the screen's light (`rim`) on the side facing the monitor (right),
 * and the top edge a soft highlight. The shapes and every animation stay exactly as they were; only the detail inside
 * gets finer.
 */
function pixelsHD(rows: string[], pal: Palette, ox = 0, oy = 0, rim?: string): ReactNode[] {
  const at = (x: number, y: number) => (y >= 0 && y < rows.length && x >= 0 && x < rows[y].length ? rows[y][x] : '.')
  const empty = (c: string) => c === '.' || !pal[c]
  const grid: (string | null)[][] = []
  rows.forEach((row, y) => {
    const top: (string | null)[] = []
    const low: (string | null)[] = []
    for (let x = 0; x < row.length; x++) {
      const c = row[x]
      if (empty(c)) {
        top.push(null, null)
        low.push(null, null)
        continue
      }
      const base = pal[c]
      const L = empty(at(x - 1, y)), R = empty(at(x + 1, y)), U = empty(at(x, y - 1)), D = empty(at(x, y + 1))
      // A change of colour inside the shape is an edge too (hair against skin): a softer line there.
      const inner = (n: string) => !empty(n) && n !== c
      const outline = (f: number) => shade(base, f)
      const lit = rim ? shade(base, 0.32, rim) : shade(base, 0.12, '#ffffff')
      const tl = U ? shade(base, 0.14, '#ffffff') : L ? outline(-0.22) : inner(at(x - 1, y)) ? outline(-0.1) : base
      const tr = R ? lit : U ? shade(base, 0.1, '#ffffff') : base
      const bl = L || D ? outline(-0.26) : inner(at(x, y + 1)) ? outline(-0.08) : base
      const br = R ? (D ? outline(-0.12) : lit) : D ? outline(-0.2) : base
      top.push(tl, tr)
      low.push(bl, br)
    }
    grid.push(top, low)
  })
  const out: ReactNode[] = []
  grid.forEach((row, y) => {
    let x = 0
    while (x < row.length) {
      const c = row[x]
      let n = 1
      while (x + n < row.length && row[x + n] === c) n++
      if (c) out.push(<rect key={`${x}-${y}`} x={ox + x / 2} y={oy + y / 2} width={n / 2} height={0.5} fill={c} />)
      x += n
    }
  })
  return out
}

/** A colour moved toward black (f < 0) or toward `to` (f > 0). */
export function shade(hex: string, f: number, to = '#000000'): string {
  const n = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
  const a = n(hex)
  const b = f < 0 ? [0, 0, 0] : n(to)
  const k = Math.abs(f)
  return `#${a
    .map((v, i) =>
      Math.round(v + (b[i] - v) * k)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`
}

// Side view, facing right. The eye is drawn on its own (it blinks, and moods move it).
const HEAD = ['...hhhhh.....', '..hhhhhhh....', '.hhhhhhhhh...', '.hhhhsssss...', '.hhhsssssss..', '.hhhsrsscss..', '..hhssssm....', '...ssssss....', '....sss......']
const LONG_HAIR = ['', '', '', '', '', '', 'h', 'hh', 'hh', 'hh', 'hh', 'h']
const BODY = [
  '..dbbbbb.....',
  '.dbbbbbbb....',
  '.dbbbbbtb....',
  '.dbbbbbtb....',
  '.dbbbbbbb....',
  '.dbbbbbbb....',
  '.tttttttt....',
  '.pppppppppppp',
  '.qqqqqqqqqqqp',
  '..........pq.',
  '..........pq.',
  '..........pq.',
  '..........pq.',
  '.........kkkk',
]
const PLANT = ['..g...', '.gGg..', 'gGgGg.', '.gGGg.', 'gg.Gg.', '.g.g..']
const CLOCK = ['.ooo.', 'offfo', 'offfo', 'offfo', '.ooo.']

// Arms, relative to the worker. Each is a list of [x, y, w, h, colourKey].
type Part = [number, number, number, number, string]
const ARMS: Record<string, Part[]> = {
  rest: [
    [5, 11, 2, 3, 'b'],
    [6, 14, 3, 1, 'b'],
    [9, 14, 1, 1, 's'],
  ],
  typeA: [
    [5, 11, 8, 2, 'b'],
    [13, 11, 2, 1, 's'],
  ],
  typeB: [
    [5, 11, 8, 2, 'b'],
    [13, 12, 2, 1, 's'],
  ],
  chin: [
    [6, 10, 2, 3, 'b'],
    [8, 9, 1, 2, 'b'],
    [9, 8, 1, 1, 's'],
  ],
  upLeft: [
    [2, 3, 2, 7, 'b'],
    [2, 2, 2, 1, 's'],
  ],
  upRight: [
    [9, 3, 2, 7, 'b'],
    [9, 2, 2, 1, 's'],
  ],
  waveA: [
    [9, 3, 2, 7, 'b'],
    [9, 2, 2, 1, 's'],
  ],
  waveB: [
    [10, 4, 2, 6, 'b'],
    [11, 3, 2, 1, 's'],
  ],
  scratch: [
    [8, 4, 2, 6, 'b'],
    [7, 1, 2, 2, 's'],
  ],
  hand: [
    [5, 11, 7, 2, 'b'],
    [12, 10, 1, 2, 's'],
  ],
  reach: [
    [1, 9, 5, 2, 'b'],
    [0, 8, 2, 2, 's'],
  ],
  fold: [
    [5, 11, 10, 2, 'b'],
    [15, 11, 1, 2, 's'],
  ],
  book: [
    [5, 10, 2, 3, 'b'],
    [7, 9, 3, 2, 'b'],
    [10, 8, 1, 2, 's'],
  ],
  sip: [
    [6, 10, 2, 3, 'b'],
    [8, 8, 2, 2, 'b'],
    [10, 7, 1, 1, 's'],
  ],
}

function arm(name: keyof typeof ARMS, pal: Palette, cls?: string) {
  return (
    <g className={cls}>
      {ARMS[name].map(([x, y, w, h, c], i) => (
        <g key={i}>
          <rect x={OX + x} y={OY + y} width={w} height={h} fill={pal[c]} />
          {/* Half-pixel shading, like the body: a lit top edge and a shadow underneath. */}
          {h >= 1 && <rect x={OX + x} y={OY + y + h - 0.5} width={w} height={0.5} fill={shade(pal[c], -0.2)} />}
          {h >= 1.5 && <rect x={OX + x} y={OY + y} width={w} height={0.5} fill={shade(pal[c], 0.1, '#ffffff')} />}
        </g>
      ))}
    </g>
  )
}

function extra(look: Look, pal: Palette): ReactNode {
  const r = (x: number, y: number, w: number, h: number, fill: string, k: string) => <rect key={k} x={OX + x} y={OY + y} width={w} height={h} fill={fill} />
  switch (look.extra) {
    case 'headset':
      return [r(2, -1, 7, 1, '#2A2A30', 'b'), r(2, 0, 1, 3, '#2A2A30', 's'), r(2, 3, 2, 3, '#2A2A30', 'c'), r(4, 6, 1, 1, '#2A2A30', 'm1'), r(5, 7, 4, 1, '#2A2A30', 'm2'), r(9, 7, 1, 1, pal.t, 'mic')]
    case 'glasses':
      return [r(6, 3, 5, 1, '#1B1B20', 'f'), r(7, 4, 3, 1, '#BFE6FF', 'l'), r(6, 4, 1, 1, '#1B1B20', 'e')]
    case 'cap':
      return [r(1, -1, 8, 3, pal.t, 'c'), r(8, 1, 4, 1, pal.t, 'brim'), r(2, -1, 2, 1, pal.b, 'band')]
    case 'beanie':
      return [r(1, -1, 9, 3, pal.t, 'b'), r(1, 1, 9, 1, pal.b, 'cuff'), r(4, -2, 2, 1, pal.t, 'pom')]
    case 'clip':
      return [r(3, 1, 2, 1, '#FFD45C', 'c1'), r(4, 0, 1, 3, '#FFD45C', 'c2')]
    default:
      return null
  }
}

/** The worker's arms for each pose; two groups take turns for a two-frame animation. */
function arms(pose: Pose, pal: Palette, activity?: Activity): ReactNode {
  if (pose === 'idle') {
    switch (activity) {
      case 'gaming':
        return (
          <>
            {arm('typeA', pal, 'wk-frame-a')}
            {arm('typeB', pal, 'wk-frame-b')}
          </>
        )
      case 'hello':
        return (
          <>
            {arm('waveA', pal, 'wk-frame-a')}
            {arm('waveB', pal, 'wk-frame-b')}
          </>
        )
      case 'sleeping':
        return arm('fold', pal)
      case 'reading':
        return arm('book', pal)
      case 'coffee':
        return arm('sip', pal)
      default:
        return arm('rest', pal)
    }
  }
  switch (pose) {
    case 'typing':
      return (
        <>
          {arm('typeA', pal, 'wk-frame-a')}
          {arm('typeB', pal, 'wk-frame-b')}
        </>
      )
    case 'thinking':
      return arm('chin', pal)
    case 'cheer':
      return (
        <>
          {arm('upLeft', pal)}
          {arm('upRight', pal)}
        </>
      )
    case 'asking':
      return (
        <>
          {arm('waveA', pal, 'wk-frame-a')}
          {arm('waveB', pal, 'wk-frame-b')}
        </>
      )
    case 'stuck':
      return arm('scratch', pal)
    case 'handing':
      return arm('hand', pal)
    case 'grab':
      return arm('reach', pal)
    default:
      return arm('rest', pal)
  }
}

/** The monitor's screen, by pose (drawn in pixels; the AI's logo sits over it in HTML when idle). */
function screen(pose: Pose, glow: string, activity?: Activity): ReactNode {
  const x = 28
  const y = 5
  if (pose === 'idle' && activity === 'gaming')
    return (
      <g className="wk-pong">
        <rect x={x + 7.3} y={y + 1} width={0.4} height={8} fill="#3a4256" />
        <rect className="wk-pad-l" x={x + 1} y={y + 3.5} width={0.8} height={3} fill="#e8eef8" />
        <rect className="wk-pad-r" x={x + 13.2} y={y + 3.5} width={0.8} height={3} fill="#e8eef8" />
        <rect className="wk-ball" x={x + 2.2} y={y + 4.6} width={1} height={1} fill={glow} />
      </g>
    )
  if (pose === 'idle' && activity === 'music')
    return (
      <g className="wk-notes" fontFamily="ui-monospace, monospace" fill={glow}>
        <text className="wk-note n0" x={x + 3} y={y + 7} fontSize={4.5}>
          ♪
        </text>
        <text className="wk-note n1" x={x + 8.5} y={y + 6} fontSize={4.5}>
          ♫
        </text>
      </g>
    )
  if (pose === 'idle' && activity === 'reading') return <rect className="wk-saver" x={x + 6} y={y + 4} width={2} height={2} fill={glow} opacity={0.5} />
  if (pose === 'typing' || pose === 'handing')
    return (
      <g className={pose === 'typing' ? 'wk-lines' : undefined}>
        {[0, 1, 2, 3, 4].map((i) => (
          <rect key={i} className={`wk-line l${i}`} x={x + 2} y={y + 1.5 + i * 1.8} width={[10, 7, 12, 5, 9][i]} height={0.9} fill={i % 2 ? '#9fb3c8' : glow} />
        ))}
      </g>
    )
  if (pose === 'thinking' || pose === 'grab')
    return (
      <g className="wk-dots">
        {[0, 1, 2].map((i) => (
          <rect key={i} className={`wk-dot d${i}`} x={x + 5 + i * 2.2} y={y + 4.5} width={1.2} height={1.2} fill={glow} />
        ))}
      </g>
    )
  return null
}

/** The window's sky for the hour: night, dawn or dusk, or day. */
function sky(hour: number): ReactNode {
  const x = 1.7
  const y = 8.7
  const w = 5.6
  const h = 7.6
  if (hour < 6 || hour >= 21)
    return (
      <g>
        <rect x={x} y={y} width={w} height={h} fill="#141a33" />
        <rect x={5.2} y={9.4} width={1.2} height={1.2} fill="#f3ebc8" />
        <rect x={5.6} y={9.4} width={0.8} height={0.5} fill="#141a33" />
        <rect className="wk-star s0" x={2.4} y={10} width={0.4} height={0.4} fill="#c9d2ff" />
        <rect className="wk-star s1" x={3.2} y={13.6} width={0.4} height={0.4} fill="#c9d2ff" />
        <rect className="wk-star s2" x={6.1} y={14.4} width={0.4} height={0.4} fill="#c9d2ff" />
      </g>
    )
  if (hour < 8 || hour >= 18)
    return (
      <g>
        <rect x={x} y={y} width={w} height={h / 2} fill="#5b4677" />
        <rect x={x} y={y + h / 2} width={w} height={h / 2} fill="#e08f62" />
        <rect x={4.8} y={14.2} width={1.6} height={1} fill="#ffd27a" />
      </g>
    )
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} fill="#86b9da" />
      <rect x={x} y={y + h - 2.4} width={w} height={2.4} fill="#a9d0e6" />
      <g className="wk-cloud" fill="#eef5fa">
        <rect x={2.2} y={10.4} width={2.8} height={0.8} />
        <rect x={2.8} y={9.8} width={1.4} height={0.6} />
      </g>
    </g>
  )
}

/** A brass wall clock with the real time on it (hands to the nearest step). */
function clock(now: Date): ReactNode {
  const cx = 23.5
  const cy = 4.5
  const m = now.getMinutes()
  const hr = (now.getHours() % 12) + m / 60
  const hand = (deg: number, len: number, w: number) => {
    const a = (deg * Math.PI) / 180
    return <line x1={cx} y1={cy} x2={cx + Math.sin(a) * len} y2={cy - Math.cos(a) * len} stroke="#2a2320" strokeWidth={w} strokeLinecap="round" />
  }
  return (
    <g className="wk-clock">
      <rect x={23.3} y={1.2} width={0.4} height={0.8} fill="#8a6a3c" />
      {pixels(CLOCK, { o: '#c49a52', f: '#efe6d2' }, 21, 2)}
      <rect x={21.6} y={2.6} width={0.4} height={0.4} fill="#e2bf7c" />
      {hand(m * 6, 1.35, 0.32)}
      {hand(hr * 30, 0.9, 0.42)}
      <rect x={23.35} y={4.35} width={0.3} height={0.3} fill="#b5483f" />
    </g>
  )
}

/** The lamp on the CRT's chin: what the AI is doing at a glance. */
function lamp(pose: Pose, act?: Activity): { color: string; blink: boolean } {
  if (pose === 'asking' || pose === 'waitingOnYou') return { color: '#ffb84c', blink: true }
  if (pose === 'stuck') return { color: '#ff6a5f', blink: false }
  if (pose !== 'idle') return { color: '#7cfc9a', blink: pose !== 'cheer' }
  if (act === 'sleeping') return { color: '#ffb84c', blink: false }
  if (act === 'away') return { color: '#4c4f5c', blink: false }
  if (act === 'gaming' || act === 'music') return { color: '#5fcf7f', blink: false }
  return { color: '#3f7a52', blink: false }
}

const CONFETTI = ['#ffd45c', '#7cfc9a', '#ff8fa3', '#8fd3ff', '#c9b6f2', '#ffb84c', '#7cfc9a', '#ff8fa3']

export function Worker({ pose, look, live, activity, now, done = 0 }: { pose: Pose; look: Look; live: boolean; activity?: Activity; now?: number; done?: number }) {
  const pal: Palette = {
    h: look.hair,
    s: look.skin,
    e: '#1A1A1F',
    b: look.hoodie,
    d: shade(look.hoodie, -0.24),
    t: look.trim,
    p: '#2f3a55',
    q: '#252e45',
    k: '#ece6da',
    r: shade(look.skin, -0.14),
    c: shade(look.skin, 0.3, '#ff8a80'),
    m: shade(look.skin, -0.38),
  }
  const glow = look.trim
  const act = pose === 'idle' ? activity : undefined
  const lit = pose !== 'idle' || act === 'gaming' || act === 'music'
  const away = act === 'away'
  const asleep = act === 'sleeping'
  const date = new Date(now ?? Date.now())
  const led = lamp(pose, act)
  const glowId = `wk-wall-${useId().replace(/:/g, '')}`
  // Headphones while vibing (the headset wearer already has some).
  const phones = act === 'music' && look.extra !== 'headset'
  const papers = Math.min(6, done)
  // The eye: closed asleep, a happy squint when done, looking up while thinking.
  const eye = asleep ? { y: OY + 4.6, h: 0.35 } : pose === 'cheer' ? { y: OY + 4.3, h: 0.45 } : pose === 'thinking' ? { y: OY + 3.8, h: 0.8 } : { y: OY + 4, h: 1 }
  return (
    <svg className={`worker pose-${pose}${act ? ` act-${act}` : ''}${live ? ' live' : ''}`} viewBox={`0 0 ${W} ${H}`} shapeRendering="crispEdges" aria-hidden>
      <defs>
        <radialGradient id={glowId}>
          <stop offset="0" stopColor={glow} stopOpacity={0.22} />
          <stop offset="1" stopColor={glow} stopOpacity={0} />
        </radialGradient>
      </defs>
      {/* Wall: striped paper over wood panelling */}
      <rect x={0} y={0} width={W} height={22} fill="#25212b" />
      {Array.from({ length: 12 }, (_, i) => (
        <rect key={i} x={i * 4 + 2} y={0} width={1} height={22} fill="#29242f" />
      ))}
      {/* Small diamonds between the stripes (half-pixel). */}
      {Array.from({ length: 12 }, (_, i) =>
        Array.from({ length: 5 }, (_, j) => <rect key={`dm${i}-${j}`} x={i * 4 + 0.25 + (j % 2) * 2} y={1.5 + j * 4} width={0.5} height={0.5} fill="#2f2936" />),
      )}
      <rect x={0} y={22} width={W} height={8} fill="#2c2420" />
      {/* Wood grain in the panelling. */}
      {[22.9, 24.6, 26.2, 27.9].map((y, i) => (
        <rect key={`pg${y}`} x={i % 2 ? 1 : 5} y={y} width={i % 2 ? 9 : 12} height={0.25} fill="#33291f" />
      ))}
      <rect x={0} y={21.6} width={W} height={0.8} fill="#3d3029" />
      {[3, 15, 27, 39].map((x) => (
        <rect key={x} x={x} y={23.4} width={8.6} height={5} fill="none" stroke="#241d1a" strokeWidth={0.35} />
      ))}
      <rect x={0} y={29.2} width={W} height={0.8} fill="#3d3029" />
      {/* Plank floor */}
      <rect x={0} y={30} width={W} height={4} fill="#3b2d23" />
      <rect x={0} y={30} width={W} height={0.4} fill="#4c3a2d" />
      <rect x={0} y={32} width={W} height={0.3} fill="#2c2119" />
      {[7, 21, 35].map((x) => (
        <rect key={`a${x}`} x={x} y={30.4} width={0.3} height={1.6} fill="#2c2119" />
      ))}
      {[14, 28, 42].map((x) => (
        <rect key={`b${x}`} x={x} y={32.3} width={0.3} height={1.7} fill="#2c2119" />
      ))}
      {/* Grain and knots in the planks (half-pixel). */}
      {[
        [2, 31, 3.5],
        [10, 31.2, 5],
        [24, 30.9, 4],
        [31, 31.3, 3],
        [40, 31, 4.5],
        [4, 33, 4],
        [17, 33.2, 6],
        [32, 32.9, 3.5],
        [44, 33.1, 3],
      ].map(([x, y, w]) => (
        <rect key={`fg${x}`} x={x} y={y} width={w} height={0.25} fill="#33261d" />
      ))}
      <rect x={12} y={30.9} width={0.5} height={0.5} fill="#2c2119" />
      <rect x={37.5} y={33} width={0.5} height={0.5} fill="#2c2119" />
      {/* The screen's light on the wall */}
      {lit && <ellipse className="wk-wallglow" cx={35.5} cy={10} rx={13} ry={9} fill={`url(#${glowId})`} />}
      {/* Window (the sky follows the time of day), with a valance and a sill */}
      <rect x={1} y={8} width={7} height={9} fill="#6b5340" />
      {sky(date.getHours())}
      <rect x={4.3} y={8.7} width={0.4} height={7.6} fill="#6b5340" />
      <rect x={1.7} y={12.3} width={5.6} height={0.4} fill="#6b5340" />
      <rect x={1.7} y={8.7} width={5.6} height={0.5} fill="#000" opacity={0.18} />
      <rect x={0.6} y={7.2} width={7.8} height={1.4} fill="#9a4a3a" />
      {[0.9, 2.9, 4.9, 6.9].map((x) => (
        <rect key={x} x={x} y={8.6} width={1.2} height={0.5} fill="#9a4a3a" />
      ))}
      <rect x={0.4} y={17} width={8.2} height={0.9} fill="#7d6249" />
      {clock(date)}
      {/* A plant by the window */}
      {pixelsHD(PLANT, { g: '#4f8a4a', G: '#6fae5e' }, -0.2, 20.2, '#f5d98a')}
      <rect x={0.4} y={26} width={4.4} height={0.8} fill="#c77a50" />
      <rect x={0.8} y={26.8} width={3.6} height={3.2} fill="#b0643f" />
      <rect x={3.8} y={26.8} width={0.6} height={3.2} fill="#8e4f31" />
      {/* Chair */}
      <g fill="#3a3d4d">
        <rect x={6} y={14} width={2} height={11} />
        <rect x={7} y={24} width={11} height={2} />
        <rect x={11} y={26} width={2} height={3} />
        <rect x={8} y={29} width={8} height={1} />
      </g>
      <rect x={6} y={14} width={0.6} height={11} fill="#4a4e60" />
      <rect x={7.5} y={24} width={10} height={0.5} fill="#4a4e60" />
      <rect x={6.5} y={17} width={1} height={0.25} fill="#2e3140" />
      <rect x={6.5} y={21} width={1} height={0.25} fill="#2e3140" />
      <rect x={8.5} y={29} width={1.5} height={0.5} fill="#4a4e60" />
      <rect x={8} y={29.6} width={8} height={0.4} fill="#000" opacity={0.25} />
      {/* A day off: the hoodie hangs on the empty chair */}
      {away && (
        <g fill={look.hoodie}>
          <rect x={5.5} y={14} width={3} height={7} />
          <rect x={8.5} y={15} width={1} height={5} fill={look.trim} />
          <rect x={5.5} y={14} width={0.8} height={7} fill={pal.d} />
        </g>
      )}
      {/* The worker (body bobs as one group) */}
      {!away && (
        <g className="wk-body">
          {pixelsHD(BODY, pal, OX, OY + 9, lit ? glow : undefined)}
          <rect x={OX + 9} y={OY + 22.7} width={4} height={0.3} fill="#8f897c" />
          {/* Asleep: the head rests on the folded arms on the desk */}
          <g className="wk-head" transform={asleep ? 'translate(6 6)' : undefined}>
            {look.long && pixelsHD(LONG_HAIR, pal, OX, OY, lit ? glow : undefined)}
            {pixelsHD(HEAD, pal, OX, OY, lit ? glow : undefined)}
            {/* A shine on the hair and a soft shadow under the jaw. */}
            <rect x={OX + 3.5} y={OY + 0.5} width={2} height={0.5} fill={shade(look.hair, 0.28, '#ffffff')} />
            <rect x={OX + 2.5} y={OY + 1} width={1} height={0.5} fill={shade(look.hair, 0.16, '#ffffff')} />
            <rect className="wk-eye" x={OX + 8} y={eye.y} width={1} height={eye.h} fill={pal.e} />
            {/* A catchlight (not when the eye is shut). */}
            {eye.h >= 0.8 && <rect className="wk-eye" x={OX + 8.5} y={eye.y} width={0.5} height={0.5} fill="#ffffff" opacity={0.75} />}
            {pose === 'cheer' && <rect x={OX + 7} y={OY + 6} width={2} height={0.6} fill={pal.m} />}
            {(pose === 'asking' || pose === 'waitingOnYou') && <rect x={OX + 8} y={OY + 6} width={0.8} height={0.8} fill={pal.m} />}
            {extra(look, pal)}
            {phones && (
              <g fill="#26262c">
                <rect x={OX + 2} y={OY - 1} width={7} height={1} />
                <rect x={OX + 2} y={OY} width={1} height={3} />
                <rect x={OX + 2} y={OY + 3} width={2} height={3} fill={look.trim} />
              </g>
            )}
            {pose === 'stuck' && <rect className="wk-sweat" x={OX + 11} y={OY + 2} width={0.6} height={0.9} fill="#9fd3ff" />}
          </g>
          {arms(pose, pal, act)}
          {act === 'reading' && (
            <g>
              <rect x={OX + 10} y={OY + 4} width={3.4} height={5} fill="#b5483f" />
              <rect x={OX + 10} y={OY + 4} width={0.6} height={5} fill="#7a2f29" />
              <rect x={OX + 11} y={OY + 5} width={1.8} height={0.3} fill="#e6c27a" />
              <rect className="wk-page" x={OX + 10.8} y={OY + 4.6} width={2} height={3.8} fill="#f4f1ea" opacity={0} />
            </g>
          )}
          {act === 'coffee' && (
            <g>
              <rect x={OX + 10} y={OY + 6} width={2.4} height={3} fill="#e8e1d6" />
              <rect x={OX + 10} y={OY + 7} width={2.4} height={0.5} fill="#b5483f" />
              <rect x={OX + 12.4} y={OY + 6.6} width={0.8} height={1.6} fill="#e8e1d6" />
              <rect className="wk-steam s0" x={OX + 10.6} y={OY + 4.2} width={0.6} height={1.2} fill="#cfd6e2" opacity={0.6} />
              <rect className="wk-steam s1" x={OX + 11.6} y={OY + 3.4} width={0.6} height={1.2} fill="#cfd6e2" opacity={0.4} />
            </g>
          )}
        </g>
      )}
      {/* Desk: a wooden top, a leg and a pedestal of drawers */}
      <g>
        <rect x={20} y={29.6} width={27.4} height={0.4} fill="#000" opacity={0.22} />
        <rect x={22} y={23} width={1.4} height={7} fill="#6a4a34" />
        <rect x={37} y={23} width={9.4} height={7} fill="#7a573e" />
        <rect x={37} y={23} width={0.5} height={7} fill="#8b6448" />
        <rect x={37.5} y={26.3} width={8.9} height={0.35} fill="#5c412e" />
        <rect x={40.9} y={24.4} width={1.6} height={0.45} fill="#d4b483" />
        <rect x={40.9} y={27.9} width={1.6} height={0.45} fill="#d4b483" />
        <rect x={20} y={21} width={27.4} height={1.3} fill="#8b6448" />
        <rect x={20} y={21} width={27.4} height={0.35} fill="#a8805e" />
        <rect x={20} y={22.3} width={27.4} height={0.7} fill="#6a4a34" />
        {[
          [22, 21.6, 6],
          [31, 21.8, 5],
          [41, 21.5, 4.5],
        ].map(([x, y, w]) => (
          <rect key={`dg${x}`} x={x} y={y} width={w} height={0.25} fill="#7d5a40" />
        ))}
        {[24.2, 25.5, 28.6, 29.2].map((y) => (
          <rect key={`pd${y}`} x={38} y={y} width={7.5} height={0.2} fill="#6e4f38" />
        ))}
      </g>
      {/* Keyboard */}
      <rect x={21} y={19.9} width={9} height={1.1} fill="#d4cab1" />
      <rect x={21} y={20.7} width={9} height={0.3} fill="#a99f87" />
      {Array.from({ length: 16 }, (_, i) => (
        <rect key={`k1${i}`} x={21.3 + i * 0.53} y={20.05} width={0.38} height={0.28} fill="#aea48b" />
      ))}
      {Array.from({ length: 15 }, (_, i) => (
        <rect key={`k2${i}`} x={21.55 + i * 0.53} y={20.42} width={0.38} height={0.26} fill={i === 6 || i === 7 ? '#c2b89f' : '#aea48b'} />
      ))}
      {/* A beige CRT: rounded case, recessed glass, scanlines, a status lamp on its chin */}
      <g>
        <rect x={33} y={17} width={5} height={1.8} fill="#b9ad92" />
        <rect x={31} y={18.6} width={9} height={2.4} fill="#d9cfb6" />
        <rect x={31} y={18.6} width={9} height={0.4} fill="#ece4cf" />
        <rect x={39.3} y={18.6} width={0.7} height={2.4} fill="#b9ad92" />
        <rect x={27.6} y={4} width={15.8} height={13} fill="#d9cfb6" />
        <rect x={27} y={4.6} width={17} height={11.8} fill="#d9cfb6" />
        <rect x={27.6} y={4} width={15.8} height={0.5} fill="#ece4cf" />
        <rect x={27} y={4.6} width={0.5} height={11.8} fill="#e6dcc4" />
        <rect x={43.3} y={4.6} width={0.7} height={11.8} fill="#b9ad92" />
        <rect x={27.6} y={16.4} width={15.8} height={0.6} fill="#b9ad92" />
        <rect x={27.7} y={4.7} width={15.6} height={10.6} fill="#8f8573" />
        <rect x={27.7} y={4.7} width={15.6} height={0.35} fill="#776e5f" />
        <rect x={27.7} y={4.7} width={0.35} height={10.6} fill="#776e5f" />
        <rect x={28.4} y={5} width={14.2} height={10} fill={lit ? '#0c1713' : '#0a0c0b'} />
        <rect x={28} y={5.4} width={15} height={9.2} fill={lit ? '#0c1713' : '#0a0c0b'} />
        {lit && <rect className="wk-glow" x={28} y={5} width={15} height={10} fill={glow} opacity={0.12} />}
        {screen(pose, glow, act)}
        {Array.from({ length: 10 }, (_, i) => (
          <rect key={i} x={28} y={5.6 + i} width={15} height={0.25} fill="#000" opacity={0.28} />
        ))}
        <rect className="wk-glass" x={29} y={5.6} width={4} height={0.5} fill="#fff" opacity={0.08} />
        <rect x={29} y={6.1} width={1.4} height={0.4} fill="#fff" opacity={0.05} />
        <rect x={29.2} y={15.8} width={3} height={0.5} fill="#a39880" />
        <rect x={39.6} y={15.8} width={1.4} height={0.6} fill="#c4b99f" />
        <rect className={`wk-led${led.blink ? ' blink' : ''}`} x={41.7} y={15.85} width={0.9} height={0.5} fill={led.color} />
        {/* A day off leaves a note on the screen */}
        {away && (
          <g>
            <rect x={39.4} y={6} width={3} height={3} fill="#ffd45c" />
            <rect x={39.9} y={7} width={2} height={0.3} fill="#b38f2e" />
            <rect x={39.9} y={7.8} width={1.4} height={0.3} fill="#b38f2e" />
          </g>
        )}
      </g>
      {/* The in-tray: one sheet per request today (up to six) */}
      <g>
        {Array.from({ length: papers }, (_, i) => (
          <rect key={i} x={40.9 + (i % 2) * 0.2} y={20.3 - (i + 1) * 0.45} width={2.8} height={0.42} fill={i % 2 ? '#e3ddd0' : '#f4f1ea'} />
        ))}
        <rect x={40.5} y={20.3} width={3.8} height={0.7} fill="#5f4b3a" />
        <rect x={40.5} y={19.4} width={0.4} height={1} fill="#5f4b3a" />
        <rect x={43.9} y={19.4} width={0.4} height={1} fill="#5f4b3a" />
      </g>
      {/* The mug (in hand during a coffee break), steaming while they work */}
      {act !== 'coffee' && (
        <g>
          <rect x={44.9} y={18.4} width={1.8} height={2.6} fill="#e8e1d6" />
          <rect x={44.9} y={19.3} width={1.8} height={0.45} fill={look.hoodie} />
          <rect x={46.7} y={19} width={0.6} height={1.2} fill="#e8e1d6" />
          <rect x={45.1} y={18.6} width={0.4} height={0.6} fill="#ffffff" opacity={0.7} />
          <rect x={46.2} y={18.4} width={0.5} height={2.6} fill="#000" opacity={0.08} />
          {live && (
            <>
              <rect className="wk-steam s0" x={45.3} y={16.8} width={0.5} height={1} fill="#cfd6e2" opacity={0.5} />
              <rect className="wk-steam s1" x={46} y={16.1} width={0.5} height={1} fill="#cfd6e2" opacity={0.35} />
            </>
          )}
        </g>
      )}
      {asleep && (
        <g className="wk-zs" fill="#cfd6ff" fontFamily="ui-monospace, monospace" fontWeight={700}>
          <text className="wk-z z0" x={OX + 12} y={OY + 4} fontSize={3}>
            z
          </text>
          <text className="wk-z z1" x={OX + 14.5} y={OY + 1} fontSize={4}>
            Z
          </text>
        </g>
      )}
      {/* A request card on its way in, or the answer held up */}
      {pose === 'grab' && <rect className="wk-card" x={OX - 1} y={OY + 7} width={3} height={2.2} fill="#f4f1ea" />}
      {pose === 'handing' && (
        <g className="wk-paper">
          <rect x={OX + 12} y={OY + 6} width={3} height={4} fill="#f4f1ea" />
          <rect x={OX + 12.5} y={OY + 7} width={2} height={0.3} fill="#9fb3c8" />
          <rect x={OX + 12.5} y={OY + 8} width={1.4} height={0.3} fill="#9fb3c8" />
        </g>
      )}
      {pose === 'stuck' && (
        <text className="wk-mark" x={OX + 12} y={OY - 1} fontSize={5} fill="#ffb4a8" fontFamily="ui-monospace, monospace">
          ?
        </text>
      )}
      {/* Done: a little burst of confetti, once */}
      {pose === 'cheer' && (
        <g className="wk-confetti">
          {CONFETTI.map((c, i) => (
            <rect key={i} className={`wk-conf c${i}`} x={10 + i * 3.4} y={1 + (i % 3)} width={0.8} height={0.8} fill={c} />
          ))}
        </g>
      )}
    </svg>
  )
}
