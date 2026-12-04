// Watson's face: a soft round shell, a shield-shaped glass visor, two eyes and a small status lamp. Moods come from
// shared/mascot.ts (`moodOf`). Moving from one mood to the next, the eyes cross-fade and the head settles back to its
// shape before the new motion starts, so nothing jumps. Only listening, thinking and speaking move all the time; the
// quiet moods are still (an endless animation keeps the Mac's GPU drawing) and blink now and then on a timer.
// The eyes follow the pointer when it comes near; a tap gives a small squash.
import { useEffect, useId, useRef, useState, type CSSProperties } from 'react'
import { BADGE, gaze, LAMP, type Badge, type Mood } from '@shared/mascot'
import { TRICK_MS, type Trick } from '@shared/delight'
import './mascot.css'
import type { FaceExtra, FaceHat, FaceShell } from '@shared/types'
import { useFaceLook } from '../faceLook'
import { Bow, Hat, Mustache, partDefs, SHELL_COLOURS, ShellTexture } from './faceParts'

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
  /** Head, hat and extras for this face only (the editor's option tiles); else the window's chosen look. */
  shell?: FaceShell
  hat?: FaceHat
  extras?: FaceExtra[]
  /** A status badge on the face's corner (working / needs you / done / went wrong), from the mood. */
  badge?: boolean
  /** A little surprise (shared/delight.ts): plays once when `at` changes, then the face is back to its mood. */
  trick?: { kind: Trick; at: number } | null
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

export function Mascot({ mood, size, modeColor, still = false, className = '', lookAt = null, finish = 'phosphor', shell: shellProp, hat: hatProp, extras: extrasProp, badge = false, trick = null }: Props) {
  const id = useId().replace(/:/g, '')
  const chosen = useFaceLook()
  const shell = shellProp ?? chosen.shell
  const hat = hatProp ?? chosen.hat
  const extras = extrasProp ?? chosen.extras
  // Textures, lashes and fine shading only where there are pixels enough to see them.
  const rich = size >= 30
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

  // Signs of life in every quiet mood (rest, music, waiting, done…): now and then a blink, a double blink, a slow breath,
  // a glance or a little tilt, picked at random every few seconds, and with a song a small bob to the music. Each is a
  // short CSS transition set by a timer, so nothing runs in between (an endless animation keeps the Mac's GPU drawing).
  const [blink, setBlink] = useState(false)
  const [life, setLife] = useState<Life | null>(null)
  const [peek, setPeek] = useState(0)
  useEffect(() => {
    if (still || MOVING_MOODS.has(shown) || shown === 'sleep' || shown === 'error') return
    let t: ReturnType<typeof setTimeout>
    const timers: ReturnType<typeof setTimeout>[] = []
    const later = (f: () => void, ms: number) => timers.push(setTimeout(f, ms))
    const doBlink = (at = 0) => {
      later(() => setBlink(true), at)
      later(() => setBlink(false), at + 130)
    }
    const act = () => {
      const r = Math.random()
      if (shown === 'music' && r < 0.55) {
        // A little bob with the song: four beats, side to side.
        ;['tilt-l', 'tilt-r', 'tilt-l', 'tilt-r'].forEach((l, i) => later(() => setLife(l as Life), i * 520))
        later(() => setLife(null), 4 * 520)
        return 2600
      }
      if (r < 0.38) doBlink()
      else if (r < 0.48) {
        doBlink()
        doBlink(260)
      } else if (r < 0.72) {
        setLife('breath')
        later(() => setLife(null), 1300)
        return 2600
      } else if (r < 0.88) {
        const side = Math.random() < 0.5 ? -0.8 : 0.8
        setPeek(side)
        later(() => setPeek(0), 900 + Math.random() * 500)
        if (Math.random() < 0.5) doBlink(1500)
      } else {
        setLife(Math.random() < 0.5 ? 'tilt-l' : 'tilt-r')
        later(() => setLife(null), 1100)
      }
      return 1200
    }
    const next = (min: number) => {
      t = setTimeout(() => {
        if (document.hidden) return next(2000)
        next(act())
      }, min + 2200 + Math.random() * 4300)
    }
    next(800)
    return () => {
      clearTimeout(t)
      timers.forEach(clearTimeout)
      setBlink(false) // a mood change mid-blink must not leave the eyes shut
      setLife(null)
      setPeek(0)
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

  // A little surprise: cheer (a big hop and sparkles), blush (pink cheeks, happy eyes) or yawn (slow sleepy eyes). Once.
  const [playing, setPlaying] = useState<Trick | null>(null)
  useEffect(() => {
    if (!trick || Date.now() - trick.at > TRICK_MS[trick.kind]) return
    setPlaying(trick.kind)
    const t = setTimeout(() => setPlaying(null), TRICK_MS[trick.kind])
    return () => clearTimeout(t)
  }, [trick?.at, trick?.kind])

  // A tap: a squash and spring back. Taps in quick succession get livelier: a bigger boing with wide eyes, then a dizzy
  // spin with the eyes swirling (and a laugh-squint afterwards).
  const [poke, setPoke] = useState(0)
  const taps = useRef<number[]>([])
  const tap = () => {
    if (still) return
    const now = Date.now()
    taps.current = [...taps.current.filter((x) => now - x < 1600), now]
    setPoke(Math.min(3, taps.current.length))
  }
  useEffect(() => {
    if (!poke) return
    const t = setTimeout(() => setPoke(0), POKE_MS[poke])
    return () => clearTimeout(t)
  }, [poke, taps.current.length])

  const lamp = shown === 'mode' && modeColor ? modeColor : LAMP[shown]
  // The expression: eyes (size, lift, sideways look) and the eyelids that cut into them.
  const ex = playing ? TRICK_FACE[playing] : poke >= 2 ? POKE_FACE[poke] : EXPRESSIONS[shown]
  const gx = lookAt ? lookAt.x * 4 : glance ? 4.5 : wander && !look.x ? wander * 4 : peek && !look.x ? peek * 4 : (ex.dx ?? 0) + (shown === 'rest' || shown === 'listen' || shown === 'eager' || shown === 'music' || shown === 'done' ? look.x * 3 : 0)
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
      data-poke={poke ? poke : undefined}
      data-life={life ?? undefined}
      data-trick={playing ?? undefined}
      data-near={look.x || look.y ? '' : undefined}
      data-shell={shell}
      data-hat={hat !== 'none' ? hat : undefined}
      style={{
        width: size,
        height: size,
        ['--lamp' as string]: lamp,
        // A head colour other than the finish's own cream.
        ...(shell !== 'cream' ? { ['--m-shell1' as string]: SHELL_COLOURS[shell][0], ['--m-shell2' as string]: SHELL_COLOURS[shell][1] } : {}),
      }}
      onPointerDown={tap}
      aria-hidden
    >
      <svg viewBox="0 0 100 100">
        <defs>
          {partDefs(id)}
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
        <g className="m-life">
        <g className="m-head">
          <ellipse className="m-shell" cx="50" cy="50" rx="45" ry="45" fill={`url(#${id}s)`} />
          <ShellTexture id={id} shell={shell} rich={rich} />
          <ellipse cx="50" cy="50" rx="44.4" ry="44.4" fill="none" stroke="#fff" strokeOpacity="0.45" strokeWidth="0.9" />
          {/* A built thing: a faint seam and two rivets. */}
          <path d="M10 50 Q50 58 90 50" fill="none" stroke="#000" strokeOpacity="0.07" strokeWidth="0.8" />
          <circle cx="9.5" cy="50" r="1.2" fill="#000" opacity="0.12" />
          <circle cx="90.5" cy="50" r="1.2" fill="#000" opacity="0.12" />
          {hat === 'none' && <circle className="m-lamp" cx="74" cy="19" r="2.6" />}
          <path className="m-halo" d={visor} fill="none" strokeWidth="4" filter={`url(#${id}f)`} />
          <path d={visor} fill={`url(#${id}g)`} />
          <g clipPath={`url(#${id}c)`}>
            <rect className="m-screen" x="13" y="31" width="74" height="44" />
            {playing === 'blush' && !extras.includes('cheeks') && (
            <g className="m-blush">
              <ellipse cx="27" cy="63.5" rx="6.2" ry="3.4" fill="#ff8fb4" />
              <ellipse cx="73" cy="63.5" rx="6.2" ry="3.4" fill="#ff8fb4" />
            </g>
            )}
            {extras.includes('cheeks') && (
            <g>
              <ellipse cx="27" cy="63.5" rx="5.6" ry="3.1" fill="#ff8fb4" opacity="0.62" />
              <ellipse cx="73" cy="63.5" rx="5.6" ry="3.1" fill="#ff8fb4" opacity="0.62" />
            </g>
            )}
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
              {rich && extras.includes('lashes') && (
              <g>
                <g className="m-eyepos" style={eye(0)}>
                  <path className="m-lash" d="M32.4 45.2 Q30.4 44.6 29 43.2 M33.4 42.7 Q31.6 41.6 30.7 40.4" />
                </g>
                <g className="m-eyepos" style={eye(1)}>
                  <path className="m-lash" d="M67.6 45.2 Q69.6 44.6 71 43.2 M66.6 42.7 Q68.4 41.6 69.3 40.4" />
                </g>
              </g>
              )}
            </g>
            {fine && <rect className="m-scan" x="13" y="31" width="74" height="44" fill={`url(#${id}l)`} />}
          </g>
          <path d={visor} fill="none" stroke="#000" strokeOpacity="0.4" strokeWidth="0.8" />
          <rect x="22" y="33.5" width="56" height="7" rx="3.5" fill={`url(#${id}h)`} />
          {/* Extras and the hat (Today → the face's pen; faceParts.tsx): part of the head, so they hop, squash and tilt with it. */}
          {extras.includes('mustache') && <Mustache id={id} />}
        <Hat id={id} hat={hat} />
        {extras.includes('bow') && <Bow id={id} onHat={hat !== 'none' && hat !== 'headphones'} />}
        </g>
        </g>
      </svg>
      {playing === 'cheer' && (
        <span className="m-sparkles">
          {[0, 1, 2, 3, 4].map((i) => (
            <i key={i} style={{ ['--i' as string]: i }} />
          ))}
        </span>
      )}
      {playing === 'yawn' && <span className="m-zz">z</span>}
      {badge && BADGE[shown] && <StatusBadge key={BADGE[shown]} kind={BADGE[shown]!} size={size} />}
    </span>
  )
}

/** A small round badge on the face's corner. It pops in once and then stays still (nothing runs at rest). */
function StatusBadge({ kind, size }: { kind: Badge; size: number }) {
  const d = Math.max(9, Math.round(size * 0.4))
  return (
    <span className="m-badge" data-kind={kind} style={{ width: d, height: d }}>
      <svg viewBox="0 0 12 12">
        {kind === 'working' && (
          <g fill="currentColor">
            <circle cx="3.2" cy="6" r="1.15" />
            <circle cx="6" cy="6" r="1.15" />
            <circle cx="8.8" cy="6" r="1.15" />
          </g>
        )}
        {kind === 'needs' && (
          <g fill="currentColor">
            <rect x="5.1" y="2.4" width="1.8" height="4.8" rx="0.9" />
            <circle cx="6" cy="9.1" r="1.05" />
          </g>
        )}
        {kind === 'done' && <path d="M3.2 6.3 L5.2 8.2 L8.9 3.9" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />}
        {kind === 'error' && <path d="M4 4 L8 8 M8 4 L4 8" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />}
      </svg>
    </span>
  )
}

type Life = 'breath' | 'tilt-l' | 'tilt-r'
/** Moods that already move on their own (listening, thinking, speaking): no extra fidgets. */
const MOVING_MOODS: ReadonlySet<Mood> = new Set(['listen', 'think', 'speak'])
/** How long each tap level plays: a squash, a boing, a dizzy spin. */
const POKE_MS: Record<number, number> = { 1: 520, 2: 700, 3: 1300 }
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

/** The eyes for the livelier taps: wide for a boing, small and swirling (CSS) for the dizzy spin. */
const POKE_FACE: Record<number, Expression> = {
  2: { eyes: [1.25, 1.25], lift: [-2, -2], lid: [0, 0], low: [0, 0] },
  3: { eyes: [0.8, 0.8], lift: [0, 0], lid: [2, 2], low: [2, 2] },
}

/** The eyes during a surprise: a happy squint for a cheer and a blush, slow heavy lids for a yawn. */
const TRICK_FACE: Record<Trick, Expression> = {
  cheer: { eyes: [1.08, 1.08], lift: [-2, -2], lid: [0, 0], low: [9, 9] },
  blush: { eyes: [1, 1], lift: [-1, -1], lid: [2, 2], low: [8, 8] },
  yawn: { eyes: [0.95, 0.95], lift: [1, 1], lid: [11, 11], low: [0, 0], tilt: [6, -6] },
  dance: { eyes: [1.05, 1.05], lift: [-2, -2], lid: [0, 0], low: [9, 9] },
  spin: { eyes: [1.15, 1.15], lift: [-1, -1], lid: [0, 0], low: [0, 0] },
  wink: { eyes: [1, 1.05], lift: [0, -1], lid: [14, 0], low: [0, 6] },
  peekaboo: { eyes: [1.25, 1.25], lift: [-2, -2], lid: [0, 0], low: [0, 0] },
}
