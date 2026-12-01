// A little pixel worker at a desk: one per AI on the dashboard's agents room. Our own characters, drawn
// as SVG pixels (no images): side view, sitting at a desk facing the monitor. The pose comes from
// `poseOf` and, when idle, the activity from `idleActivity` (src/shared/agentRoom.ts): asleep on the desk,
// a game of pong, a book, a coffee, headphones on, a wave hello, or an empty chair on a day off.
// Working poses always animate; idle activities only while the room is awake (`.room-awake`: the
// dashboard focused and touched in the last 90 s), so a dashboard left open costs nothing.
import type { ReactNode } from 'react'
import type { Activity, Look, Pose } from '@shared/agentRoom'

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
  fold: [[5, 11, 10, 2, 'b'], [15, 11, 1, 2, 's']],
  book: [[5, 10, 2, 3, 'b'], [7, 9, 3, 2, 'b'], [10, 8, 1, 2, 's']],
  sip: [[6, 10, 2, 3, 'b'], [8, 8, 2, 2, 'b'], [10, 7, 1, 1, 's']],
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
  if (pose === 'idle' && activity === 'reading')
    return <rect className="wk-saver" x={x + 6} y={y + 4} width={2} height={2} fill={glow} opacity={0.5} />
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

export function Worker({ pose, look, live, activity }: { pose: Pose; look: Look; live: boolean; activity?: Activity }) {
  const pal: Palette = { h: look.hair, s: look.skin, e: '#1A1A1F', b: look.hoodie, t: look.trim, p: '#2D3142', k: '#16171C' }
  const glow = look.trim
  const act = pose === 'idle' ? activity : undefined
  const lit = pose !== 'idle' || act === 'gaming' || act === 'music'
  const away = act === 'away'
  const asleep = act === 'sleeping'
  // Headphones while vibing (the headset wearer already has some).
  const phones = act === 'music' && look.extra !== 'headset'
  return (
    <svg className={`worker pose-${pose}${act ? ` act-${act}` : ''}${live ? ' live' : ''}`} viewBox={`0 0 ${W} ${H}`} shapeRendering="crispEdges" aria-hidden>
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
      {/* A day off: the hoodie hangs on the empty chair */}
      {away && (
        <g fill={look.hoodie}>
          <rect x={5.5} y={14} width={3} height={7} />
          <rect x={8.5} y={15} width={1} height={5} fill={look.trim} />
        </g>
      )}
      {/* The worker (body bobs as one group) */}
      {!away && (
        <g className="wk-body">
          {pixels(BODY, pal, OX, OY + 9)}
          {/* Asleep: the head rests on the folded arms on the desk */}
          <g className="wk-head" transform={asleep ? 'translate(6 6)' : undefined}>
            {look.long && pixels(LONG_HAIR, pal, OX, OY)}
            {pixels(HEAD, pal, OX, OY)}
            {extra(look, pal)}
            {phones && (
              <g fill="#26262c">
                <rect x={OX + 2} y={OY - 1} width={7} height={1} />
                <rect x={OX + 2} y={OY} width={1} height={3} />
                <rect x={OX + 2} y={OY + 3} width={2} height={3} fill={look.trim} />
              </g>
            )}
          </g>
          {arms(pose, pal, act)}
          {act === 'reading' && (
            <g>
              <rect x={OX + 10} y={OY + 4} width={3.4} height={5} fill="#b5483f" />
              <rect x={OX + 10} y={OY + 4} width={0.6} height={5} fill="#7a2f29" />
              <rect className="wk-page" x={OX + 10.8} y={OY + 4.6} width={2} height={3.8} fill="#f4f1ea" opacity={0} />
            </g>
          )}
          {act === 'coffee' && (
            <g>
              <rect x={OX + 10} y={OY + 6} width={2.4} height={3} fill="#e8e1d6" />
              <rect x={OX + 12.4} y={OY + 6.6} width={0.8} height={1.6} fill="#e8e1d6" />
              <rect className="wk-steam s0" x={OX + 10.6} y={OY + 4.2} width={0.6} height={1.2} fill="#cfd6e2" opacity={0.6} />
              <rect className="wk-steam s1" x={OX + 11.6} y={OY + 3.4} width={0.6} height={1.2} fill="#cfd6e2" opacity={0.4} />
            </g>
          )}
        </g>
      )}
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
        {screen(pose, glow, act)}
        {/* Off for the night or the day: a standby light; a day off also leaves a note on the screen */}
        {(asleep || away) && <rect x={35.2} y={15.2} width={0.6} height={0.5} fill={asleep ? '#ffb84c' : '#5a5f70'} />}
        {away && <rect x={39.5} y={6} width={3} height={3} fill="#ffd45c" />}
        {act !== 'coffee' && (
          <>
            <rect x={41} y={18} width={2.4} height={3} fill="#e8e1d6" />
            <rect x={43.4} y={18.6} width={0.8} height={1.6} fill="#e8e1d6" />
          </>
        )}
      </g>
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
      {pose === 'handing' && <rect className="wk-paper" x={OX + 12} y={OY + 6} width={3} height={4} fill="#f4f1ea" />}
      {pose === 'stuck' && (
        <text className="wk-mark" x={OX + 12} y={OY - 1} fontSize={5} fill="#ffb4a8" fontFamily="ui-monospace, monospace">
          ?
        </text>
      )}
    </svg>
  )
}
