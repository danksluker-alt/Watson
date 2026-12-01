// A little pixel worker at a desk: one per AI on the dashboard's agents room. Our own characters, drawn
// as SVG pixels (no images): side view, sitting at a desk facing the monitor. The pose comes from
// `poseOf` (src/shared/agentRoom.ts); only working poses animate (CSS, steps), so an idle room is still.
import type { ReactNode } from 'react'
import type { Look, Pose } from '@shared/agentRoom'

// The scene is 48×34 "pixels"; the worker is drawn at (OX, OY).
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

const HEAD = [
  '...hhhhh.....',
  '..hhhhhhh....',
  '.hhhhhhhhh...',
  '.hhhhsssss...',
  '.hhhssssess..',
  '.hhhsssssss..',
  '..hhsssss....',
  '...ssssss....',
  '....sss......',
]
const LONG_HAIR = ['', '', '', '', '', '', 'h', 'hh', 'hh', 'hh', 'hh', 'h']
const BODY = [
  '..bbbbbb.....',
  '.bbbbbbbb....',
  '.bbbbbbbb....',
  '.bbbbbbbt....',
  '.bbbbbbbb....',
  '.bbbbbbbb....',
  '.tttttttt....',
  '.pppppppppppp',
  '.pppppppppppp',
  '..........pp.',
  '..........pp.',
  '..........pp.',
  '..........pp.',
  '.........kkkk',
]

// Arms, relative to the worker. Each is a list of [x, y, w, h, colourKey].
type Part = [number, number, number, number, string]
const ARMS: Record<string, Part[]> = {
  rest: [[5, 11, 2, 3, 'b'], [6, 14, 3, 1, 'b'], [9, 14, 1, 1, 's']],
  typeA: [[5, 11, 8, 2, 'b'], [13, 11, 2, 1, 's']],
  typeB: [[5, 11, 8, 2, 'b'], [13, 12, 2, 1, 's']],
  chin: [[6, 10, 2, 3, 'b'], [8, 9, 1, 2, 'b'], [9, 8, 1, 1, 's']],
  upLeft: [[2, 3, 2, 7, 'b'], [2, 2, 2, 1, 's']],
  upRight: [[9, 3, 2, 7, 'b'], [9, 2, 2, 1, 's']],
  waveA: [[9, 3, 2, 7, 'b'], [9, 2, 2, 1, 's']],
  waveB: [[10, 4, 2, 6, 'b'], [11, 3, 2, 1, 's']],
  scratch: [[8, 4, 2, 6, 'b'], [7, 1, 2, 2, 's']],
  hand: [[5, 11, 7, 2, 'b'], [12, 10, 1, 2, 's']],
  reach: [[1, 9, 5, 2, 'b'], [0, 8, 2, 2, 's']],
}

function arm(name: keyof typeof ARMS, pal: Palette, cls?: string) {
  return (
    <g className={cls}>
      {ARMS[name].map(([x, y, w, h, c], i) => (
        <rect key={i} x={OX + x} y={OY + y} width={w} height={h} fill={pal[c]} />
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
function arms(pose: Pose, pal: Palette): ReactNode {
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
function screen(pose: Pose, glow: string): ReactNode {
  const x = 28
  const y = 5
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

export function Worker({ pose, look, live }: { pose: Pose; look: Look; live: boolean }) {
  const pal: Palette = { h: look.hair, s: look.skin, e: '#1A1A1F', b: look.hoodie, t: look.trim, p: '#2D3142', k: '#16171C' }
  const glow = look.trim
  const lit = pose !== 'idle'
  return (
    <svg className={`worker pose-${pose}${live ? ' live' : ''}`} viewBox={`0 0 ${W} ${H}`} shapeRendering="crispEdges" aria-hidden>
      {/* Floor and wall */}
      <rect x={0} y={30} width={W} height={4} fill="#1d1f27" />
      <rect x={0} y={29.6} width={W} height={0.4} fill="#2b2e3a" />
      {/* Chair */}
      <g fill="#3a3d4d">
        <rect x={6} y={14} width={2} height={11} />
        <rect x={7} y={24} width={11} height={2} />
        <rect x={11} y={26} width={2} height={3} />
        <rect x={8} y={29} width={8} height={1} />
      </g>
      {/* The worker (body bobs as one group) */}
      <g className="wk-body">
        {pixels(BODY, pal, OX, OY + 9)}
        {look.long && pixels(LONG_HAIR.map((r) => r.padEnd(1, '.')), pal, OX, OY)}
        <g className="wk-head">
          {pixels(HEAD, pal, OX, OY)}
          {extra(look, pal)}
        </g>
        {arms(pose, pal)}
      </g>
      {/* Desk, keyboard, monitor, mug */}
      <g>
        <rect x={23} y={21} width={24} height={1.4} fill="#7a5a43" />
        <rect x={23} y={22.4} width={24} height={0.6} fill="#5d4433" />
        <rect x={25} y={23} width={1.4} height={7} fill="#5d4433" />
        <rect x={44} y={23} width={1.4} height={7} fill="#5d4433" />
        <rect x={23} y={20} width={8} height={1} fill="#c9ccd6" />
        <rect x={34.5} y={16} width={2} height={5} fill="#4a4e5e" />
        <rect x={32} y={20} width={7} height={1} fill="#4a4e5e" />
        <rect x={27} y={4} width={17} height={12} fill="#4a4e5e" />
        <rect x={28} y={5} width={15} height={10} fill={lit ? '#0f1522' : '#0b0d12'} />
        {lit && <rect className="wk-glow" x={28} y={5} width={15} height={10} fill={glow} opacity={0.12} />}
        {screen(pose, glow)}
        <rect x={41} y={18} width={2.4} height={3} fill="#e8e1d6" />
        <rect x={43.4} y={18.6} width={0.8} height={1.6} fill="#e8e1d6" />
      </g>
      {/* A request card on its way in, or the answer held up */}
      {pose === 'grab' && <rect className="wk-card" x={OX - 1} y={OY + 7} width={3} height={2.2} fill="#f4f1ea" />}
      {pose === 'handing' && <rect className="wk-paper" x={OX + 12} y={OY + 6} width={3} height={4} fill="#f4f1ea" />}
      {pose === 'stuck' && (
        <text className="wk-mark" x={OX + 12} y={OY - 1} fontSize={5} fill="#ffb4a8" fontFamily="ui-monospace, monospace">
          ?
        </text>
      )}
    </svg>
  )
}
