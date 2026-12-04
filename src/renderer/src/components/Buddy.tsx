// The personal agent's buddy (shared/buddy.ts): a plush little creature (shape, colour, eyes, one extra) peeking up from
// the bottom of its box, like a toy at the edge of a shelf. Soft shading and, from 28 px up, a fuzzy edge (an SVG
// displacement of noise), so it reads as felt rather than Watson's screen-and-shell face. Still by default: the only
// motion is CSS on hover and the door's one-shot hop/wake.
import { useId, type ReactNode } from 'react'
import { BUDDY_NAMES, isDark, shade, type BuddyLook } from '@shared/buddy'
import { AgentMark } from './AgentMark'

type Pt = [number, number]

const BODY: Record<BuddyLook['shape'], string> = {
  cloud: 'M6 48C2 48 1.5 38 6 34.5 2 28 6.5 18.5 14 20 14.5 12 22.5 8 28.5 12.5 35 8.5 44.5 14 42 22.5 47.5 25 47 34 42 36.5 45.5 40.5 44 48 40 48Z',
  frog: 'M5 48C3 35 5.5 25 10.5 22.5 7.5 15 11.5 8.5 17 8.5 21.5 8.5 24 11.5 24 15 24 11.5 26.5 8.5 31 8.5 36.5 8.5 40.5 15 37.5 22.5 42.5 25 45 35 43 48Z',
  drop: 'M5 48C6 36 15 9.5 24 9 33 9.5 42 36 43 48Z',
  heart: 'M24 19C20.5 8.5 4 8.5 4 22.5 4 33.5 15 41 24 48 33 41 44 33.5 44 22.5 44 8.5 27.5 8.5 24 19Z',
  bean: 'M6 48C3.5 30 8 11.5 24 11 40 11.5 44.5 30 42 48Z',
}

/** Where the eyes sit and where the top of the head is (for hats), per shape. */
const EYES_AT: Record<BuddyLook['shape'], { l: Pt; r: Pt; top: number; big?: boolean }> = {
  cloud: { l: [19, 29], r: [29, 29], top: 11 },
  frog: { l: [17, 15], r: [31, 15], top: 8.5, big: true },
  drop: { l: [19.5, 28], r: [28.5, 28], top: 9 },
  heart: { l: [18, 25], r: [30, 25], top: 11 },
  bean: { l: [19, 27], r: [29, 27], top: 11 },
}

function Eyes({ look, ink }: { look: BuddyLook; ink: string }) {
  const { l, r, big } = EYES_AT[look.shape]
  const both = (draw: (p: Pt) => ReactNode) => (
    <>
      {draw(l)}
      {draw(r)}
    </>
  )
  const closed = (p: Pt) => <path d={`M${p[0] - 2.8} ${p[1] - 0.6}Q${p[0]} ${p[1] + 2.4} ${p[0] + 2.8} ${p[1] - 0.6}`} fill="none" stroke={ink} strokeWidth="1.5" strokeLinecap="round" />
  switch (look.eyes) {
    case 'dots':
      return both((p) => <ellipse cx={p[0]} cy={p[1]} rx="1.9" ry="2.9" fill={ink} />)
    case 'googly': {
      const R = big ? 5 : 4.2
      return both((p) => (
        <g>
          <circle cx={p[0]} cy={p[1]} r={R} fill="#FAFAF7" />
          <circle cx={p[0] + 0.7} cy={p[1] + 0.5} r={R * 0.5} fill="#141414" />
          <circle cx={p[0] - 0.2} cy={p[1] - 0.7} r={R * 0.16} fill="#fff" />
        </g>
      ))
    }
    case 'sleepy':
      return both(closed)
    case 'specs':
      return (
        <>
          {both(closed)}
          {both((p) => <circle cx={p[0]} cy={p[1]} r="5" fill="none" stroke={ink} strokeWidth="1.3" />)}
          <path d={`M${l[0] + 5} ${l[1]}Q24 ${l[1] - 1.6} ${r[0] - 5} ${r[1]}`} fill="none" stroke={ink} strokeWidth="1.3" />
        </>
      )
    case 'shades':
      return (
        <>
          {both((p) => (
            <g>
              <circle cx={p[0]} cy={p[1]} r="4.6" fill="#101012" />
              <ellipse cx={p[0] - 1.6} cy={p[1] - 1.7} rx="1.3" ry="0.8" fill="rgba(255,255,255,.35)" />
            </g>
          ))}
          <path d={`M${l[0] + 4.4} ${l[1] - 0.6}H${r[0] - 4.4}`} stroke="#101012" strokeWidth="1.3" />
        </>
      )
  }
}

function Extra({ look }: { look: BuddyLook }) {
  const t = EYES_AT[look.shape].top
  switch (look.extra) {
    case 'none':
      return null
    case 'beret':
      return (
        <g className="b-hat">
          <ellipse cx="21" cy={t + 1} rx="13" ry="5.2" fill="#1d1d21" />
          <ellipse cx="19" cy={t - 0.6} rx="8" ry="2" fill="rgba(255,255,255,.07)" />
          <circle cx="19.5" cy={t - 4.4} r="1.9" fill="#1d1d21" />
        </g>
      )
    case 'beanie':
      return (
        <g className="b-hat">
          <path d={`M11 ${t + 5}Q12 ${t - 9} 24 ${t - 9}Q36 ${t - 9} 37 ${t + 5}Z`} fill="#E9E4D8" />
          <rect x="10" y={t + 2} width="28" height="4.6" rx="2.3" fill="#D8D1C1" />
          <circle cx="24" cy={t - 10} r="3" fill="#E9E4D8" />
        </g>
      )
    case 'antenna':
      return (
        <g className="b-hat">
          <path d={`M24 ${t + 1}V${t - 7}`} stroke="#2a2a2e" strokeWidth="1.4" strokeLinecap="round" />
          <circle cx="24" cy={t - 8.4} r="2.4" fill="#FF5A5A" />
          <circle cx="23.3" cy={t - 9.1} r="0.7" fill="#fff" opacity="0.7" />
        </g>
      )
    case 'bow':
      return (
        <g className="b-hat">
          <path d={`M33 ${t + 4}l-6 -4.5v9Z M33 ${t + 4}l6 -4.5v9Z`} fill="#FF4F8B" />
          <circle cx="33" cy={t + 4} r="2" fill="#E23A76" />
        </g>
      )
    case 'helmet': {
      // A glass bubble over the head; its rim sits under the eyes, never across them.
      const rim = Math.max(t + 19, EYES_AT[look.shape].l[1] + 6)
      const R = rim - t + 2
      return (
        <g className="b-hat">
          <path d={`M${24 - R} ${rim}A${R} ${R} 0 0 1 ${24 + R} ${rim}`} fill="rgba(190,225,255,.14)" stroke="rgba(220,240,255,.7)" strokeWidth="1.3" />
          <path d={`M${24 - R * 0.6} ${rim - R * 0.55}Q${24 - R * 0.35} ${rim - R * 0.85} ${24 - R * 0.05} ${rim - R * 0.92}`} fill="none" stroke="rgba(255,255,255,.75)" strokeWidth="1.6" strokeLinecap="round" />
          <rect x={24 - R - 1} y={rim - 1.7} width={2 * R + 2} height="3.4" rx="1.7" fill="#C9CDD6" />
        </g>
      )
    }
  }
}

export function Buddy({ look, size, agentMark, className = '' }: { look: BuddyLook; size: number; /** The agent's logo as a small badge (which agent this is). */ agentMark?: string; className?: string }) {
  const id = useId().replace(/:/g, '')
  const rich = size >= 28
  const ink = isDark(look.color) ? '#F4F4F2' : '#141414'
  const label = `${BUDDY_NAMES[look.shape]}, ${BUDDY_NAMES[look.eyes].toLowerCase()} eyes${look.extra === 'none' ? '' : `, ${BUDDY_NAMES[look.extra].toLowerCase()}`}`
  return (
    <span className={`buddy ${className}`} style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg viewBox="-4 -8 56 56" width={size} height={size} aria-hidden>
        <defs>
          <radialGradient id={`${id}-fur`} cx="0.36" cy="0.3" r="0.8">
            <stop offset="0" stopColor={shade(look.color, 0.32)} />
            <stop offset="0.55" stopColor={look.color} />
            <stop offset="1" stopColor={shade(look.color, -0.3)} />
          </radialGradient>
          {rich && (
            <filter id={`${id}-fuzz`} x="-10%" y="-10%" width="120%" height="120%">
              <feTurbulence type="fractalNoise" baseFrequency="1.2" numOctaves="2" seed="3" result="n" />
              <feDisplacementMap in="SourceGraphic" in2="n" scale="1.2" />
            </filter>
          )}
        </defs>
        <g className="b-body" filter={rich ? `url(#${id}-fuzz)` : undefined}>
          <path d={BODY[look.shape]} fill={`url(#${id}-fur)`} />
        </g>
        <g className="b-eyes">
          <Eyes look={look} ink={ink} />
        </g>
        <Extra look={look} />
      </svg>
      {agentMark && size >= 24 && (
        <span className="buddy-badge">
          <AgentMark name={agentMark} size={Math.round(size * 0.34)} />
        </span>
      )}
    </span>
  )
}
