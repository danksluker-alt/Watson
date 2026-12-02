// Watson's face: a soft round shell, a shield-shaped glass visor, two eyes and a small status lamp. Moods come from
// shared/mascot.ts (`moodOf`). Moving from one mood to the next, the eyes cross-fade and the head settles back to its
// shape before the new motion starts, so nothing jumps. Only listening, thinking and speaking move all the time; the
// quiet moods are still (an endless animation keeps the Mac's GPU drawing) and blink now and then on a timer.
// The eyes follow the pointer when it comes near; a tap gives a small squash.
import { useEffect, useId, useRef, useState } from 'react'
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

export function Mascot({ mood, size, modeColor, still = false, className = '', lookAt = null }: Props) {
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
  const lookX = lookAt ? lookAt.x * 4 : shown === 'think' ? 3 : glance ? 4.5 : look.x * 3
  const lookY = lookAt ? lookAt.y * 2.2 : shown === 'think' ? -3 : shown === 'ok' ? 3 : look.y * 2.2
  const visor = 'M24 31 H76 Q87 31 87 42 V54 Q87 73 50 75 Q13 73 13 54 V42 Q13 31 24 31 Z'
  return (
    <span
      ref={ref}
      className={`mascot ${className}`}
      data-mood={shown}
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
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="0.5" stopColor="#f1f2f9" />
            <stop offset="0.82" stopColor="#d3d7ea" />
            <stop offset="1" stopColor="#b4b9d4" />
          </radialGradient>
          <linearGradient id={`${id}g`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#1c2033" />
            <stop offset="0.45" stopColor="#0a0b16" />
            <stop offset="1" stopColor="#04050b" />
          </linearGradient>
          <linearGradient id={`${id}h`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#fff" stopOpacity="0" />
            <stop offset="0.5" stopColor="#fff" stopOpacity="0.2" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          <filter id={`${id}w`} x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur stdDeviation="1.3" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <filter id={`${id}f`} x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="2.6" />
          </filter>
        </defs>
        <g className="m-head">
          <ellipse className="m-shell" cx="50" cy="50" rx="45" ry="45" fill={`url(#${id}s)`} />
          <ellipse cx="50" cy="50" rx="44.4" ry="44.4" fill="none" stroke="#fff" strokeOpacity="0.55" strokeWidth="0.9" />
          <circle className="m-lamp" cx="74" cy="19" r="2.6" />
          <path className="m-halo" d={visor} fill="none" strokeWidth="4" filter={`url(#${id}f)`} />
          <path d={visor} fill={`url(#${id}g)`} />
          <path d={visor} fill="none" stroke="#000" strokeOpacity="0.4" strokeWidth="0.8" />
          <rect x="22" y="33.5" width="56" height="7" rx="3.5" fill={`url(#${id}h)`} />
          <g className="m-look" style={{ transform: `translate(${lookX}px, ${lookY}px)` }}>
            <g filter={`url(#${id}w)`} fill="#bfe5ff" stroke="#bfe5ff">
              <g className="m-set m-open" stroke="none">
                <g className="m-eye">
                  <rect x="33.5" y="42" width="10" height="16" rx="5" />
                  <circle cx="36.6" cy="45.6" r="1.4" fill="#fff" />
                </g>
                <g className="m-eye">
                  <rect x="56.5" y="42" width="10" height="16" rx="5" />
                  <circle cx="59.6" cy="45.6" r="1.4" fill="#fff" />
                </g>
              </g>
              <g className="m-set m-smile" fill="none" strokeWidth="4.2" strokeLinecap="round">
                <path className="m-eye" d="M33 54 Q38.5 45 44 54" />
                <path className="m-eye" d="M56 54 Q61.5 45 67 54" />
              </g>
              <g className="m-set m-content" fill="none" strokeWidth="3.6" strokeLinecap="round">
                <path className="m-eye" d="M33 50 Q38.5 55 44 50" />
                <path className="m-eye" d="M56 50 Q61.5 55 67 50" />
              </g>
              <g className="m-set m-shut" fill="none" strokeWidth="3" strokeLinecap="round">
                <path className="m-eye" d="M33 52 Q38.5 55 44 52" />
                <path className="m-eye" d="M56 52 Q61.5 55 67 52" />
              </g>
              <g className="m-set m-worry" stroke="none">
                <g transform="rotate(-16 38.5 51)">
                  <rect className="m-eye" x="34" y="46" width="9" height="11" rx="4.5" />
                </g>
                <g transform="rotate(16 61.5 51)">
                  <rect className="m-eye" x="57" y="46" width="9" height="11" rx="4.5" />
                </g>
              </g>
            </g>
          </g>
        </g>
      </svg>
    </span>
  )
}
