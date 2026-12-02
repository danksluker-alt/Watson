// Watson's face: a soft round shell, a shield-shaped glass visor, two eyes and a small status lamp. Moods come from
// shared/mascot.ts (`moodOf`). Moving from one mood to the next, the eyes cross-fade and the head settles back to its
// shape before the new motion starts, so nothing jumps. Only listening, thinking and speaking move all the time; the
// quiet moods are still (an endless animation keeps the Mac's GPU drawing) and blink now and then on a timer.
// The eyes follow the pointer when it comes near; a tap gives a small squash.
import { useEffect, useId, useRef, useState, type CSSProperties } from 'react'
import { gaze, LAMP, type Mood } from '@shared/mascot'
import './mascot.css'

type Props = {
  mood: Mood
  size: number
  /** A mode's or topic's colour (the lamp and the visor's rim). */
  modeColor?: string | null
  /** No blinking or glancing (tests and Reduce Motion). */
  still?: boolean
  /** Where to look (−1…1 each way), e.g. toward the side a file is held over; else the pointer when it's near. */
  lookAt?: { x: number; y: number } | null
  /** The screen's look: green phosphor (default), amber terminal, or the classic blue. */
  finish?: 'phosphor' | 'amber' | 'classic'
  className?: string
}

// One pointer listener for every face on the page (each face measures itself at most once a frame), and a reset when the
// pointer leaves the window, so eyes never stay turned toward where it was.
type PointerSub = (p: { x: number; y: number } | null) => void
const subs = new Set<PointerSub>()
let pending: { x: number; y: number } | null | undefined
let frame = 0
const flush = () => {
  frame = 0
  const p = pending ?? null
  pending = undefined
  for (const s of subs) s(p)
}
const queue = (p: { x: number; y: number } | null) => {
  pending = p
  if (!frame) frame = requestAnimationFrame(flush)
}
const onMove = (e: PointerEvent) => queue({ x: e.clientX, y: e.clientY })
const onOut = (e: PointerEvent) => {
  if (!e.relatedTarget) queue(null)
}
const onBlur = () => queue(null)
function watchPointer(s: PointerSub): () => void {
  if (!subs.size) {
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerout', onOut)
    window.addEventListener('blur', onBlur)
  }
  subs.add(s)
  return () => {
    subs.delete(s)
    if (!subs.size) {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerout', onOut)
      window.removeEventListener('blur', onBlur)
    }
  }
}

export function Mascot({ mood, size, modeColor, still = false, className = '', lookAt = null, finish = 'phosphor' }: Props) {
  const id = useId().replace(/:/g, '')
  const ref = useRef<HTMLSpanElement>(null)
  // The mood on screen trails the asked one by a short settle, so the head eases back to round between motions.
  const [shown, setShown] = useState<Mood>(mood)
  const [settling, setSettling] = useState(false)
  useEffect(() => {
    // Back to the mood already shown (A→B→A within the settle): nothing to settle, so never stay frozen.
    if (mood === shown) return setSettling(false)
    setSettling(true)
    const t = setTimeout(() => {
      setShown(mood)
      setSettling(false)
    }, 180)
    return () => clearTimeout(t)
  }, [mood, shown])

  // A blink every few seconds while the face is still (not while it sleeps, smiles or looks down).
  const [blink, setBlink] = useState(false)
  useEffect(() => {
    if (still || !['rest', 'mode', 'wait', 'listen'].includes(shown)) return
    let t: ReturnType<typeof setTimeout>
    const next = () => {
      t = setTimeout(
        () => {
          if (document.hidden) return next()
          setBlink(true)
          t = setTimeout(() => {
            setBlink(false)
            next()
          }, 130)
        },
        3500 + Math.random() * 3500,
      )
    }
    next()
    return () => {
      clearTimeout(t)
      setBlink(false) // a mood change mid-blink must not leave the eyes shut
    }
  }, [shown, still])

  // Waiting on another AI: a glance toward it now and then (a timer, not an endless animation).
  const [glance, setGlance] = useState(false)
  useEffect(() => {
    if (still || shown !== 'wait') return setGlance(false)
    const i = setInterval(() => setGlance((g) => !g), 2600)
    return () => clearInterval(i)
  }, [shown, still])

  // Now and then at rest, a look around: left, right, back (a timer every minute or two, nothing running between).
  const [wander, setWander] = useState(0)
  useEffect(() => {
    if (still || shown !== 'rest') return setWander(0)
    let t: ReturnType<typeof setTimeout>
    const steps = [-1, 0.9, 0]
    const next = () => {
      t = setTimeout(() => {
        if (document.hidden) return next()
        let i = 0
        const step = () => {
          setWander(steps[i])
          if (++i < steps.length) t = setTimeout(step, 750)
          else next()
        }
        step()
      }, 50_000 + Math.random() * 60_000)
    }
    next()
    return () => {
      clearTimeout(t)
      setWander(0)
    }
  }, [shown, still])

  // Eyes follow the pointer when it's near (window-wide pointer moves; nothing when it's far).
  const [look, setLook] = useState({ x: 0, y: 0 })
  useEffect(() => {
    if (still) return
    return watchPointer((p) => {
      const r = p && ref.current?.getBoundingClientRect()
      const g = p && r ? gaze(p.x - (r.left + r.width / 2), p.y - (r.top + r.height / 2), Math.max(120, size * 3)) : { x: 0, y: 0 }
      setLook((o) => (Math.abs(o.x - g.x) < 0.05 && Math.abs(o.y - g.y) < 0.05 ? o : g))
    })
  }, [size, still])

  // A tap: a small squash and spring back.
  const [poke, setPoke] = useState(0)
  useEffect(() => {
    if (!poke) return
    const t = setTimeout(() => setPoke(0), 520)
    return () => clearTimeout(t)
  }, [poke])

  const lamp = shown === 'mode' && modeColor ? modeColor : LAMP[shown]
  // The expression: eyes (size, lift, sideways look) and the eyelids that cut into them.
  const ex = EXPRESSIONS[shown]
  const gx = lookAt ? lookAt.x * 4 : glance ? 4.5 : wander && !look.x ? wander * 4 : (ex.dx ?? 0) + (shown === 'rest' || shown === 'listen' || shown === 'eager' ? look.x * 3 : 0)
  const gy = lookAt ? lookAt.y * 2.2 : shown === 'rest' || shown === 'listen' ? look.y * 2.2 : 0
  const fine = size >= 40 // scanlines and grain only where there are enough pixels to see them
  const visor = 'M24 31 H76 Q87 31 87 42 V54 Q87 73 50 75 Q13 73 13 54 V42 Q13 31 24 31 Z'
  const lidTop = (side: 0 | 1): CSSProperties => ({
    transform: `translateY(${ex.lid[side]}px) rotate(${ex.tilt?.[side] ?? 0}deg)`,
    transformOrigin: side ? '62px 41px' : '38px 41px',
  })
  const lidLow = (side: 0 | 1): CSSProperties => ({ transform: `translateY(${-ex.low[side]}px)` })
  const eye = (side: 0 | 1): CSSProperties => ({ transform: `translate(${gx}px, ${ex.lift[side] + gy}px) scale(${ex.eyes[side]})` })
  return (
    <span
      ref={ref}
      className={`mascot ${className}`}
      data-mood={shown}
      data-finish={finish}
      data-settle={settling ? '' : undefined}
      data-blink={blink ? '' : undefined}
      data-poke={poke ? '' : undefined}
      data-near={look.x || look.y ? '' : undefined}
      style={{ width: size, height: size, ['--lamp' as string]: lamp }}
      onPointerDown={() => setPoke(Date.now())}
      aria-hidden
    >
      <svg viewBox="0 0 100 100">
        <defs>
          <radialGradient id={`${id}s`} cx="38%" cy="28%" r="80%">
            <stop offset="0" stopColor="var(--m-shell1)" />
            <stop offset="0.55" stopColor="var(--m-shell1)" stopOpacity="0.93" />
            <stop offset="1" stopColor="var(--m-shell2)" />
          </radialGradient>
          <linearGradient id={`${id}g`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--m-glass1)" />
            <stop offset="1" stopColor="var(--m-glass2)" />
          </linearGradient>
          <linearGradient id={`${id}h`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#fff" stopOpacity="0" />
            <stop offset="0.5" stopColor="#fff" stopOpacity="0.18" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          <pattern id={`${id}l`} width="2" height="1.6" patternUnits="userSpaceOnUse">
            <rect width="2" height="0.6" fill="#000" />
          </pattern>
          <filter id={`${id}w`} x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur stdDeviation="1.4" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <filter id={`${id}f`} x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="2.6" />
          </filter>
          <clipPath id={`${id}c`}>
            <path d={visor} />
          </clipPath>
          {/* Eyelids: shapes that hide part of each eye; sliding and tilting them makes the expression. */}
          <mask id={`${id}m`} maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
            <rect x="0" y="0" width="100" height="100" fill="#fff" />
            <rect className="m-lid" x="26" y="22" width="24" height="18" fill="#000" style={lidTop(0)} />
            <rect className="m-lid" x="50" y="22" width="24" height="18" fill="#000" style={lidTop(1)} />
            <rect className="m-lid" x="26" y="60" width="24" height="16" fill="#000" style={lidLow(0)} />
            <rect className="m-lid" x="50" y="60" width="24" height="16" fill="#000" style={lidLow(1)} />
          </mask>
        </defs>
        <g className="m-head">
          <ellipse className="m-shell" cx="50" cy="50" rx="45" ry="45" fill={`url(#${id}s)`} />
          <ellipse cx="50" cy="50" rx="44.4" ry="44.4" fill="none" stroke="#fff" strokeOpacity="0.45" strokeWidth="0.9" />
          {/* A built thing: a faint seam and two rivets. */}
          <path d="M10 50 Q50 58 90 50" fill="none" stroke="#000" strokeOpacity="0.07" strokeWidth="0.8" />
          <circle cx="9.5" cy="50" r="1.2" fill="#000" opacity="0.12" />
          <circle cx="90.5" cy="50" r="1.2" fill="#000" opacity="0.12" />
          <circle className="m-lamp" cx="74" cy="19" r="2.6" />
          <path className="m-halo" d={visor} fill="none" strokeWidth="4" filter={`url(#${id}f)`} />
          <path d={visor} fill={`url(#${id}g)`} />
          <g clipPath={`url(#${id}c)`}>
            <rect className="m-screen" x="13" y="31" width="74" height="44" />
            <g className="m-x m-x-cheeks">
              <ellipse cx="27" cy="63.5" rx="5.6" ry="3.1" fill="#ff8fb4" opacity="0.62" />
              <ellipse cx="73" cy="63.5" rx="5.6" ry="3.1" fill="#ff8fb4" opacity="0.62" />
            </g>
            <g mask={`url(#${id}m)`}>
              <g className="m-eyes" filter={`url(#${id}w)`}>
                <g className="m-eyepos" style={eye(0)}>
                  <rect className="m-eye" x="32" y="41" width="12" height="17" rx="5.5" />
                </g>
                <g className="m-eyepos" style={eye(1)}>
                  <rect className="m-eye" x="56" y="41" width="12" height="17" rx="5.5" />
                </g>
              </g>
              {/* Eyelashes: crisp (outside the glow), on each eye's outer corner, under the lids so they blink with it. */}
              <g className="m-x m-x-lashes">
                <g className="m-eyepos" style={eye(0)}>
                  <path className="m-lash" d="M32.4 45.2 Q30.4 44.6 29 43.2 M33.4 42.7 Q31.6 41.6 30.7 40.4" />
                </g>
                <g className="m-eyepos" style={eye(1)}>
                  <path className="m-lash" d="M67.6 45.2 Q69.6 44.6 71 43.2 M66.6 42.7 Q68.4 41.6 69.3 40.4" />
                </g>
              </g>
            </g>
            {fine && <rect className="m-scan" x="13" y="31" width="74" height="44" fill={`url(#${id}l)`} />}
          </g>
          <path d={visor} fill="none" stroke="#000" strokeOpacity="0.4" strokeWidth="0.8" />
          <rect x="22" y="33.5" width="56" height="7" rx="3.5" fill={`url(#${id}h)`} />
          {/* Extras (Today → the face's pen), shown by html[data-face-extras] (mascot.css). They're part of the head, so they
              hop, squash and tilt with it; the lashes ride on the eyes (below), so they blink with them. */}
          <g className="m-x m-x-mustache">
            <path d="M50 79.5 C46 76.5 40 76 35.5 78.5 C32 80.5 30 84 26.5 83.6 C29 87.5 36 88 41 85.8 C45 84 48 82.5 50 82 C52 82.5 55 84 59 85.8 C64 88 71 87.5 73.5 83.6 C70 84 68 80.5 64.5 78.5 C60 76 54 76.5 50 79.5 Z" fill="#4a3426" />
            <path d="M37 79.8 C41 78.6 45 79 48 80.4" stroke="#fff" strokeOpacity="0.16" strokeWidth="0.9" fill="none" strokeLinecap="round" />
          </g>
          {/* Hats (Today → the face's pen): all drawn here, the chosen one shown by html[data-face-hat] (mascot.css). */}
        <g className="m-hats">
          <g className="m-hat m-hat-beanie">
            <path d="M11 33 Q12 3 50 3 Q88 3 89 33 Z" fill="#3a5bd9" />
            <path d="M22 9 Q50 -1 78 9" stroke="#fff" strokeOpacity="0.18" strokeWidth="3" fill="none" />
            <rect x="9" y="26" width="82" height="11" rx="5.5" fill="#2c46b0" />
            <path d="M14 31.5 H86" stroke="#fff" strokeOpacity="0.15" strokeWidth="1.2" strokeDasharray="2 2.4" />
            <circle cx="50" cy="1" r="6" fill="#f2f2f2" />
          </g>
          <g className="m-hat m-hat-top">
            <ellipse cx="50" cy="15" rx="31" ry="5.5" fill="#17171b" />
            <rect x="33" y="-17" width="34" height="32" rx="3" fill="#202026" />
            <rect x="33" y="6" width="34" height="6" fill="#b3263a" />
            <rect x="36" y="-14" width="6" height="26" rx="3" fill="#fff" opacity="0.08" />
          </g>
          <g className="m-hat m-hat-cap">
            <path d="M14 30 Q15 4 50 4 Q85 4 86 30 Z" fill="#e0433b" />
            <path d="M60 27 Q92 24 99 33 Q84 35 60 33 Z" fill="#b8302a" />
            <path d="M50 4 V29" stroke="#000" strokeOpacity="0.12" strokeWidth="1" />
            <circle cx="50" cy="4.5" r="2.4" fill="#b8302a" />
          </g>
          <g className="m-hat m-hat-santa">
            <path d="M14 28 Q26 -16 70 -9 Q86 -5 92 9 Q74 6 86 28 Z" fill="#d8262e" />
            <path d="M30 10 Q50 -8 74 -4" stroke="#fff" strokeOpacity="0.15" strokeWidth="3" fill="none" />
            <rect x="8" y="23" width="84" height="12" rx="6" fill="#f7f4ef" />
            <circle cx="92" cy="9" r="6.5" fill="#f7f4ef" />
          </g>
          <g className="m-hat m-hat-crown">
            <path d="M23 24 L26 2 L38 13 L50 -3 L62 13 L74 2 L77 24 Z" fill="#f0c247" stroke="#b48a1c" strokeWidth="1" strokeLinejoin="round" />
            <rect x="22" y="21" width="56" height="7" rx="2" fill="#e0ae2c" />
            <circle cx="50" cy="24.5" r="2.2" fill="#d23a4a" />
            <circle cx="36" cy="24.5" r="1.6" fill="#3a7bd5" />
            <circle cx="64" cy="24.5" r="1.6" fill="#3a7bd5" />
          </g>
          <g className="m-hat m-hat-headphones">
            <path d="M9 52 Q8 2 50 2 Q92 2 91 52" stroke="#2a2a30" strokeWidth="6" fill="none" strokeLinecap="round" />
            <rect x="0" y="40" width="14" height="25" rx="6" fill="#33333a" />
            <rect x="86" y="40" width="14" height="25" rx="6" fill="#33333a" />
            <rect x="3" y="44" width="4" height="17" rx="2" fill="var(--accent, #0a84ff)" opacity="0.8" />
            <rect x="93" y="44" width="4" height="17" rx="2" fill="var(--accent, #0a84ff)" opacity="0.8" />
          </g>
        </g>
        <g className="m-x m-x-bow">
          <path d="M24 13.5 L12.5 6.5 Q9.5 13.5 12 20.5 Z" fill="#f2668b" />
          <path d="M24 13.5 L35.5 6.5 Q38.5 13.5 36 20.5 Z" fill="#f2668b" />
          <path d="M13.5 9.5 Q12 13.5 13.6 17.6 M34.5 9.5 Q36 13.5 34.4 17.6" stroke="#fff" strokeOpacity="0.3" strokeWidth="1" fill="none" />
          <circle cx="24" cy="13.5" r="3.8" fill="#d9466d" />
        </g>
        </g>
      </svg>
    </span>
  )
}

type Expression = { eyes: [number, number]; lift: [number, number]; lid: [number, number]; low: [number, number]; tilt?: [number, number]; dx?: number }
/** Each mood's eyes and lids (from the retro study the owner picked): lids slide and tilt; eyes grow, shrink and look. */
const EXPRESSIONS: Record<Mood, Expression> = {
  rest: { eyes: [1, 1], lift: [0, 0], lid: [0, 0], low: [0, 0] },
  hello: { eyes: [1.05, 1.05], lift: [-2, -2], lid: [0, 0], low: [7, 7] },
  listen: { eyes: [1.12, 1.12], lift: [-1, -1], lid: [0, 0], low: [0, 0] },
  think: { eyes: [0.9, 0.9], lift: [-3, -3], lid: [5, 5], low: [0, 0], dx: 3 },
  mode: { eyes: [1, 1], lift: [0, 0], lid: [3, 3], low: [0, 0] },
  speak: { eyes: [1.02, 1.02], lift: [-1, -1], lid: [0, 0], low: [5, 5] },
  wait: { eyes: [1.15, 0.9], lift: [-1, 1], lid: [0, 5], low: [0, 0] },
  ok: { eyes: [1, 1], lift: [2, 2], lid: [3, -3], low: [0, 0], tilt: [-8, 0] },
  done: { eyes: [1, 1], lift: [-1, -1], lid: [0, 0], low: [9, 9] },
  music: { eyes: [1, 1], lift: [0, 0], lid: [5, 5], low: [8, 8] },
  error: { eyes: [0.95, 0.95], lift: [2, 2], lid: [7, 7], low: [0, 0], tilt: [-16, 16] },
  sleep: { eyes: [1, 1], lift: [0, 0], lid: [14, 14], low: [0, 0] },
  eager: { eyes: [1.25, 1.25], lift: [-2, -2], lid: [0, 0], low: [0, 0] },
}
