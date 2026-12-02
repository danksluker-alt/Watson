// Watson's head finishes, hats and extras (Mascot.tsx draws the chosen ones). Every part is lit the same way: light
// from above and a little to the left (a gloss on top, shade underneath) and a soft shadow where it sits on the head,
// so they read as small solid objects. Textured heads (fluffy, rusty, scratched armour, polished gold) use SVG filters
// only when the face is big enough to show them (`rich`); small faces get the same colours without the texture.
import type { ReactNode } from 'react'
import type { FaceExtra, FaceHat, FaceShell } from '@shared/types'

/** Each head's two colours (light, dark) for the shell's own gradient. */
export const SHELL_COLOURS: Record<FaceShell, [string, string]> = {
  cream: ['#f4efe2', '#b9ae95'],
  white: ['#ffffff', '#c3c6d0'],
  graphite: ['#6f737d', '#2b2d33'],
  sky: ['#c4e2ff', '#5b8fd6'],
  mint: ['#cdf3df', '#5fae86'],
  rose: ['#ffd9e1', '#d07a8c'],
  gold: ['#fff1b8', '#a8721a'],
  fluffy: ['#f3ecff', '#b9a6dc'],
  rust: ['#d98a52', '#6b3418'],
  armor: ['#e6e9ee', '#636a76'],
}

/** Shared lighting for this face's parts: a top gloss, a soft drop shadow, a metal sheen. */
export function partDefs(id: string): ReactNode {
  return (
    <>
      <linearGradient id={`${id}gl`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#fff" stopOpacity="0.42" />
        <stop offset="0.38" stopColor="#fff" stopOpacity="0.06" />
        <stop offset="0.62" stopColor="#000" stopOpacity="0" />
        <stop offset="1" stopColor="#000" stopOpacity="0.32" />
      </linearGradient>
      <linearGradient id={`${id}mt`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#fff" stopOpacity="0.7" />
        <stop offset="0.3" stopColor="#fff" stopOpacity="0.05" />
        <stop offset="0.55" stopColor="#fff" stopOpacity="0.35" />
        <stop offset="0.75" stopColor="#000" stopOpacity="0.1" />
        <stop offset="1" stopColor="#000" stopOpacity="0.35" />
      </linearGradient>
      <filter id={`${id}ds`} x="-30%" y="-30%" width="160%" height="170%">
        <feDropShadow dx="0" dy="1.6" stdDeviation="1.3" floodColor="#000" floodOpacity="0.38" />
      </filter>
    </>
  )
}

/** A shape in its colour, then the same shape lit (gloss on top, shade below). */
const Lit = ({ id, d, fill, metal }: { id: string; d: string; fill: string; metal?: boolean }) => (
  <>
    <path d={d} fill={fill} />
    <path d={d} fill={`url(#${id}${metal ? 'mt' : 'gl'})`} />
  </>
)

/**
 * The texture over the shell for a textured head (drawn inside the head's circle). Fluffy also softens the head's
 * edge with a fuzzy fur rim.
 */
export function ShellTexture({ id, shell, rich }: { id: string; shell: FaceShell; rich: boolean }): ReactNode {
  const clip = `url(#${id}sc)`
  const defs = (
    <clipPath id={`${id}sc`}>
      <circle cx="50" cy="50" r="45" />
    </clipPath>
  )
  if (shell === 'gold')
    return (
      <>
        <defs>{defs}</defs>
        <g clipPath={clip}>
          <circle cx="50" cy="50" r="45" fill={`url(#${id}mt)`} opacity="0.85" />
          <ellipse cx="34" cy="24" rx="16" ry="9" fill="#fff" opacity="0.45" transform="rotate(-28 34 24)" />
          <ellipse cx="68" cy="84" rx="26" ry="10" fill="#6b4208" opacity="0.28" />
        </g>
        <circle cx="50" cy="50" r="44.6" fill="none" stroke="#8a5a12" strokeOpacity="0.55" strokeWidth="1.1" />
      </>
    )
  if (shell === 'armor')
    return (
      <>
        <defs>{defs}</defs>
        <g clipPath={clip}>
          <circle cx="50" cy="50" r="45" fill={`url(#${id}mt)`} opacity="0.75" />
          {/* Scratches: thin bright cuts with a dark edge. */}
          {[
            'M16 30 L34 22',
            'M62 14 L80 26',
            'M20 72 L31 64',
            'M70 78 L86 66',
            'M58 86 L64 80',
            'M12 52 L22 46',
          ].map((d, i) => (
            <g key={i}>
              <path d={d} stroke="#3e434c" strokeWidth="0.9" strokeOpacity="0.5" transform="translate(0.5 0.6)" />
              <path d={d} stroke="#fff" strokeWidth="0.6" strokeOpacity="0.8" />
            </g>
          ))}
          <path d="M5 50 H95" stroke="#4b5059" strokeWidth="1" strokeOpacity="0.45" />
          {[18, 82].map((x) => (
            <g key={x}>
              <circle cx={x} cy="86" r="2.3" fill="#8b919c" />
              <circle cx={x - 0.6} cy="85.4" r="0.9" fill="#fff" opacity="0.7" />
            </g>
          ))}
        </g>
      </>
    )
  if (shell === 'rust')
    return (
      <>
        <defs>
          {defs}
          {rich && (
            <filter id={`${id}rs`} x="0" y="0" width="100%" height="100%">
              <feTurbulence type="fractalNoise" baseFrequency="0.09" numOctaves="3" seed="7" result="n" />
              <feColorMatrix in="n" type="matrix" values="0 0 0 0 0.32  0 0 0 0 0.14  0 0 0 0 0.05  0 0 0 2.6 -1.1" />
            </filter>
          )}
        </defs>
        <g clipPath={clip}>
          {rich && <rect x="5" y="5" width="90" height="90" filter={`url(#${id}rs)`} />}
          {/* Bare steel showing through where it's worn, and pits. */}
          <ellipse cx="30" cy="22" rx="10" ry="5" fill="#c9c2b8" opacity="0.35" transform="rotate(-24 30 22)" />
          {[
            [70, 20, 1.6],
            [22, 70, 1.3],
            [80, 60, 1.1],
            [58, 88, 1.4],
          ].map(([x, y, r]) => (
            <circle key={x} cx={x} cy={y} r={r} fill="#3d1c0b" opacity="0.6" />
          ))}
          <circle cx="50" cy="50" r="45" fill={`url(#${id}gl)`} opacity="0.7" />
        </g>
      </>
    )
  if (shell === 'fluffy')
    return (
      <>
        <defs>
          {defs}
          {rich && (
            <>
              <filter id={`${id}fz`} x="-10%" y="-10%" width="120%" height="120%">
                <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="3" result="n" />
                <feDisplacementMap in="SourceGraphic" in2="n" scale="4.2" xChannelSelector="R" yChannelSelector="G" />
              </filter>
              <filter id={`${id}fr`} x="0" y="0" width="100%" height="100%">
                <feTurbulence type="fractalNoise" baseFrequency="1.4" numOctaves="2" seed="5" result="n" />
                <feColorMatrix in="n" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 1.4 -0.62" />
              </filter>
            </>
          )}
        </defs>
        {/* A fuzzy rim of fur around the head, then soft fur on it. */}
        {rich && <circle cx="50" cy="50" r="46" fill="#e7dcfa" filter={`url(#${id}fz)`} opacity="0.95" />}
        <g clipPath={clip}>
          <circle cx="50" cy="50" r="45" fill="#efe6ff" opacity="0.55" />
          {rich && <rect x="5" y="5" width="90" height="90" filter={`url(#${id}fr)`} opacity="0.55" />}
          <circle cx="50" cy="50" r="45" fill={`url(#${id}gl)`} opacity="0.8" />
        </g>
      </>
    )
  return null
}

export function Hat({ id, hat }: { id: string; hat: FaceHat }): ReactNode {
  const shadow = `url(#${id}ds)`
  switch (hat) {
    case 'beanie':
      return (
        <g className="m-hat" filter={shadow}>
          <Lit id={id} d="M11 33 Q12 3 50 3 Q88 3 89 33 Z" fill="#3a5bd9" />
          {/* Knit ribs */}
          {Array.from({ length: 9 }, (_, i) => 18 + i * 8).map((x) => (
            <path key={x} d={`M${x} 27 Q${x + (x - 50) * 0.08} 14 ${50 + (x - 50) * 0.55} 6`} stroke="#000" strokeOpacity="0.12" strokeWidth="1" fill="none" />
          ))}
          <Lit id={id} d="M9 31.5 Q9 26 14.5 26 H85.5 Q91 26 91 31.5 Q91 37 85.5 37 H14.5 Q9 37 9 31.5 Z" fill="#2c46b0" />
          <path d="M14 31.5 H86" stroke="#fff" strokeOpacity="0.18" strokeWidth="1.2" strokeDasharray="2 2.4" />
          <circle cx="50" cy="1" r="6.5" fill="#eeeef2" />
          <circle cx="48" cy="-1" r="3" fill="#fff" />
          <circle cx="50" cy="1" r="6.5" fill={`url(#${id}gl)`} />
        </g>
      )
    case 'top':
      return (
        <g className="m-hat" filter={shadow}>
          <ellipse cx="50" cy="15.5" rx="31" ry="5.5" fill="#151519" />
          <ellipse cx="50" cy="14.6" rx="30" ry="4.6" fill="#24242b" />
          <Lit id={id} d="M33 -15 Q33 -18 36 -18 H64 Q67 -18 67 -15 V15 H33 Z" fill="#212128" />
          <rect x="33" y="6" width="34" height="6.5" fill="#b3263a" />
          <rect x="33" y="6" width="34" height="2" fill="#fff" opacity="0.18" />
          <rect x="36.5" y="-15" width="4" height="20" rx="2" fill="#fff" opacity="0.12" />
        </g>
      )
    case 'cap':
      return (
        <g className="m-hat" filter={shadow}>
          <Lit id={id} d="M14 30 Q15 4 50 4 Q85 4 86 30 Z" fill="#e0433b" />
          <path d="M50 4 V29 M30 9 Q36 18 34 29 M70 9 Q64 18 66 29" stroke="#000" strokeOpacity="0.13" strokeWidth="1" fill="none" />
          <Lit id={id} d="M60 27 Q92 23 99 32.5 Q84 36 60 33.5 Z" fill="#b8302a" />
          <path d="M62 28.5 Q88 25.5 96 31" stroke="#fff" strokeOpacity="0.25" strokeWidth="0.9" fill="none" />
          <circle cx="50" cy="4.5" r="2.6" fill="#b8302a" />
        </g>
      )
    case 'santa':
      return (
        <g className="m-hat" filter={shadow}>
          <Lit id={id} d="M14 28 Q26 -16 70 -9 Q86 -5 92 9 Q74 6 86 28 Z" fill="#d8262e" />
          <path d="M28 12 Q48 -8 74 -4" stroke="#fff" strokeOpacity="0.22" strokeWidth="2.6" fill="none" strokeLinecap="round" />
          {/* Fluffy trim: soft bumps */}
          <path d="M8 29 Q8 23 14 23 Q18 21 22 23 Q27 21 32 23 Q37 21 42 23 Q47 21 52 23 Q57 21 62 23 Q67 21 72 23 Q77 21 82 23 Q86 21 88 23 Q92 23 92 29 Q92 35 86 35 H14 Q8 35 8 29 Z" fill="#f7f4ef" />
          <path d="M8 29 Q8 23 14 23 H86 Q92 23 92 29 Q92 35 86 35 H14 Q8 35 8 29 Z" fill={`url(#${id}gl)`} />
          <circle cx="92" cy="9" r="7" fill="#f7f4ef" />
          <circle cx="90" cy="7" r="3" fill="#fff" />
          <circle cx="92" cy="9" r="7" fill={`url(#${id}gl)`} />
        </g>
      )
    case 'crown':
      return (
        <g className="m-hat" filter={shadow}>
          <Lit id={id} d="M23 24 L26 2 L38 13 L50 -3 L62 13 L74 2 L77 24 Z" fill="#f0c247" metal />
          <path d="M23 24 L26 2 L38 13 L50 -3 L62 13 L74 2 L77 24 Z" fill="none" stroke="#a87b12" strokeWidth="0.9" strokeLinejoin="round" />
          <Lit id={id} d="M22 21 H78 V28 H22 Z" fill="#dba52a" metal />
          {[
            [50, 24.5, 2.4, '#d23a4a'],
            [36, 24.5, 1.7, '#3a7bd5'],
            [64, 24.5, 1.7, '#3a7bd5'],
          ].map(([x, y, r, c]) => (
            <g key={String(x)}>
              <circle cx={Number(x)} cy={Number(y)} r={Number(r)} fill={String(c)} />
              <circle cx={Number(x) - 0.6} cy={Number(y) - 0.6} r={Number(r) * 0.4} fill="#fff" opacity="0.8" />
            </g>
          ))}
          {[26, 50, 74].map((x, i) => (
            <circle key={x} cx={x} cy={[2, -3, 2][i]} r="2" fill="#fff6cf" />
          ))}
        </g>
      )
    case 'headphones':
      return (
        <g className="m-hat" filter={shadow}>
          <path d="M9 52 Q8 2 50 2 Q92 2 91 52" stroke="#26262c" strokeWidth="6.4" fill="none" strokeLinecap="round" />
          <path d="M12 40 Q14 6 50 6" stroke="#fff" strokeOpacity="0.14" strokeWidth="1.4" fill="none" strokeLinecap="round" />
          {[0, 86].map((x) => (
            <g key={x}>
              <Lit id={id} d={`M${x + 6} 40 H${x + 8} Q${x + 14} 40 ${x + 14} 46 V59 Q${x + 14} 65 ${x + 8} 65 H${x + 6} Q${x} 65 ${x} 59 V46 Q${x} 40 ${x + 6} 40 Z`} fill="#34343c" />
              <rect x={x + (x ? 7 : 3)} y="44" width="4" height="17" rx="2" fill="var(--accent, #0a84ff)" opacity="0.85" />
            </g>
          ))}
        </g>
      )
    default:
      return null
  }
}

export function Mustache({ id }: { id: string }) {
  const d =
    'M50 79.5 C46 76.5 40 76 35.5 78.5 C32 80.5 30 84 26.5 83.6 C29 87.5 36 88 41 85.8 C45 84 48 82.5 50 82 C52 82.5 55 84 59 85.8 C64 88 71 87.5 73.5 83.6 C70 84 68 80.5 64.5 78.5 C60 76 54 76.5 50 79.5 Z'
  return (
    <g filter={`url(#${id}ds)`}>
      <Lit id={id} d={d} fill="#4a3426" />
      <path d="M37 79.6 C41 78.4 45 78.8 48 80.2 M52 80.2 C55 78.8 59 78.4 63 79.6" stroke="#fff" strokeOpacity="0.22" strokeWidth="0.8" fill="none" strokeLinecap="round" />
    </g>
  )
}

export function Bow({ id, onHat }: { id: string; onHat: boolean }) {
  return (
    <g filter={`url(#${id}ds)`} transform={onHat ? 'translate(3 17)' : undefined}>
      <Lit id={id} d="M24 13.5 L12.5 6.5 Q9.5 13.5 12 20.5 Z" fill="#f2668b" />
      <Lit id={id} d="M24 13.5 L35.5 6.5 Q38.5 13.5 36 20.5 Z" fill="#f2668b" />
      <path d="M13.5 9.5 Q12 13.5 13.6 17.6 M34.5 9.5 Q36 13.5 34.4 17.6" stroke="#fff" strokeOpacity="0.35" strokeWidth="0.9" fill="none" />
      <circle cx="24" cy="13.5" r="3.8" fill="#d9466d" />
      <circle cx="23.2" cy="12.6" r="1.3" fill="#fff" opacity="0.55" />
    </g>
  )
}

export const hasExtra = (extras: FaceExtra[], x: FaceExtra) => extras.includes(x)
