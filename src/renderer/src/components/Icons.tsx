// Small SF Symbols–style icons, drawn as SVG so nothing needs downloading.
import type { CSSProperties } from 'react'
import { skyOf, type Sky } from '@shared/weather'

type P = { size?: number; style?: CSSProperties; className?: string }

const base = (size = 16) => ({ width: size, height: size, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true })

export const Close = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p} stroke="currentColor" strokeWidth={2.2} strokeLinecap="round">
    <path d="M7 7l10 10M17 7L7 17" />
  </svg>
)

export const Gear = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p} stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
  </svg>
)

export const Keyboard = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p} stroke="currentColor" strokeWidth={1.8} strokeLinecap="round">
    <rect x="2.5" y="6" width="19" height="12" rx="2.5" />
    <path d="M6.5 10h.01M10 10h.01M13.5 10h.01M17 10h.01M8 14h8" />
  </svg>
)

export const Mic = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p} stroke="currentColor" strokeWidth={1.9} strokeLinecap="round">
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
  </svg>
)

export const Speaker = ({ size, off, ...p }: P & { off?: boolean }) => (
  <svg {...base(size)} {...p} stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
    {off ? <path d="M16 9.5l5 5M21 9.5l-5 5" /> : <path d="M16 9a4.5 4.5 0 0 1 0 6M18.6 6.5a8 8 0 0 1 0 11" />}
  </svg>
)

/** Live talk: a small waveform. */
export const Wave = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p} stroke="currentColor" strokeWidth={2.1} strokeLinecap="round">
    <path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4" />
  </svg>
)

export const Grid = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p} stroke="currentColor" strokeWidth={1.9} strokeLinejoin="round">
    <rect x="4" y="4" width="6.5" height="6.5" rx="1.8" />
    <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.8" />
    <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.8" />
    <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.8" />
  </svg>
)

export const Trash = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p} stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
    <path d="M4.5 7h15M10 4h4M6.5 7l.9 12a2 2 0 0 0 2 1.8h5.2a2 2 0 0 0 2-1.8l.9-12" />
  </svg>
)

export const Bubble = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p} stroke="currentColor" strokeWidth={1.9} strokeLinejoin="round">
    <path d="M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-8l-4.5 3.5V17H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z" />
  </svg>
)

export const Bolt = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p} stroke="currentColor" strokeWidth={1.9} strokeLinejoin="round">
    <path d="M13 3L5 13.5h6L10 21l8-10.5h-6L13 3z" />
  </svg>
)

export const Power = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p} stroke="currentColor" strokeWidth={2} strokeLinecap="round">
    <path d="M12 3.5v8M7 6.3a7.5 7.5 0 1 0 10 0" />
  </svg>
)

export const Moon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p} stroke="currentColor" strokeWidth={1.9} strokeLinejoin="round">
    <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />
  </svg>
)

export const Clock = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p} stroke="currentColor" strokeWidth={1.9} strokeLinecap="round">
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </svg>
)

export const ArrowUp = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p} stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 19V5M6 11l6-6 6 6" />
  </svg>
)

export const Check = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p} stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
)

export const Warning = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p} fill="currentColor">
    <path d="M10.3 3.9a2 2 0 0 1 3.4 0l8 13.6A2 2 0 0 1 20 20.5H4a2 2 0 0 1-1.7-3l8-13.6zM12 9a1 1 0 0 0-1 1v4a1 1 0 1 0 2 0v-4a1 1 0 0 0-1-1zm0 7.2a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4z" />
  </svg>
)

export const Play = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p} fill="currentColor">
    <path d="M7 4.8v14.4a1 1 0 0 0 1.5.9l11.6-7.2a1 1 0 0 0 0-1.8L8.5 3.9A1 1 0 0 0 7 4.8z" />
  </svg>
)

export const Pause = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p} fill="currentColor">
    <rect x="6" y="4" width="4.2" height="16" rx="1.3" />
    <rect x="13.8" y="4" width="4.2" height="16" rx="1.3" />
  </svg>
)

export const Next = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p} fill="currentColor">
    <path d="M3 6.2v11.6a.9.9 0 0 0 1.4.7l8.1-5.8a.9.9 0 0 0 0-1.4L4.4 5.5A.9.9 0 0 0 3 6.2zM12 6.2v11.6a.9.9 0 0 0 1.4.7l8.1-5.8a.9.9 0 0 0 0-1.4l-8.1-5.8a.9.9 0 0 0-1.4.7z" />
  </svg>
)

export const Prev = ({ size, style, ...p }: P) => <Next size={size} {...p} style={{ ...style, transform: 'scaleX(-1)' }} />

export const Chevron = ({ size, open, ...p }: P & { open?: boolean }) => (
  <svg {...base(size)} {...p} stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" style={{ transition: 'transform .25s', transform: open ? 'rotate(90deg)' : 'none' }}>
    <path d="M9 6l6 6-6 6" />
  </svg>
)

export const Sparkle = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p} fill="currentColor">
    <path d="M12 2.5c.4 3.9 1.6 6.2 3.2 7.6 1.5 1.3 3.6 1.9 6.3 1.9-2.7 0-4.8.6-6.3 1.9-1.6 1.4-2.8 3.7-3.2 7.6-.4-3.9-1.6-6.2-3.2-7.6C7.3 12.6 5.2 12 2.5 12c2.7 0 4.8-.6 6.3-1.9C10.4 8.7 11.6 6.4 12 2.5z" />
  </svg>
)

export const Pin = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p} fill="currentColor">
    <path d="M14.8 2.6a1.2 1.2 0 0 1 1.7 0l4.9 4.9a1.2 1.2 0 0 1 0 1.7l-1.1 1.1a1.2 1.2 0 0 1-1.1.3l-3.6 3.6.2 3.2a1.2 1.2 0 0 1-.4 1l-.9.8a1.2 1.2 0 0 1-1.7 0l-3.3-3.3-4.4 4.4a1 1 0 0 1-1.4-1.4l4.4-4.4-3.3-3.3a1.2 1.2 0 0 1 0-1.7l.8-.9a1.2 1.2 0 0 1 1-.4l3.2.2 3.6-3.6a1.2 1.2 0 0 1 .3-1.1z" />
  </svg>
)

/** The location arrow (as next to a city in the Weather app). */
export const Location = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p} fill="currentColor">
    <path d="M20.6 3.4a.8.8 0 0 0-.9-.2L3.9 9.9c-.7.3-.6 1.3.1 1.5l6.6 1.9 1.9 6.6c.2.7 1.2.8 1.5.1l6.7-15.8a.8.8 0 0 0-.1-.8z" />
  </svg>
)

export const Pencil = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p} stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4z" />
    <path d="M13.5 6.5l4 4" />
  </svg>
)

export const InsertText = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p} stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 7V5h16v2M12 5v14M9 19h6" />
  </svg>
)

const line = (size: number | undefined, p: Omit<P, 'size'>, w = 1.9) => ({ ...base(size), ...p, stroke: 'currentColor', strokeWidth: w, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const })

export const Monitor = ({ size, ...p }: P) => (
  <svg {...line(size, p)}>
    <rect x="2.5" y="4" width="19" height="12.5" rx="2.2" />
    <path d="M9 20.5h6M12 16.5v4" />
  </svg>
)

export const Plus = ({ size, ...p }: P) => (
  <svg {...line(size, p, 2.2)}>
    <path d="M12 5v14M5 12h14" />
  </svg>
)

export const Refresh = ({ size, ...p }: P) => (
  <svg {...line(size, p)}>
    <path d="M20 11.5A8 8 0 1 0 17.7 17" />
    <path d="M20 5v6.5h-6.5" />
  </svg>
)

export const Search = ({ size, ...p }: P) => (
  <svg {...line(size, p, 2)}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="M16 16l4.5 4.5" />
  </svg>
)

/** A pointer clicking: "right-click". */
export const PointerClick = ({ size, ...p }: P) => (
  <svg {...line(size, p)}>
    <path d="M9 9l10 3.6-4.3 1.6L13 18.6z" fill="currentColor" fillOpacity={0.18} />
    <path d="M5.5 3.5l1 2.2M3 7.5l2.3.6M9.5 2.5l-.5 2.4" />
  </svg>
)

/** Dragging something into place. */
export const Drag = ({ size, ...p }: P) => (
  <svg {...line(size, p)}>
    <rect x="3" y="3" width="9" height="9" rx="2.2" strokeDasharray="2.4 2.2" />
    <rect x="11" y="11" width="10" height="10" rx="2.6" fill="currentColor" fillOpacity={0.18} />
  </svg>
)

export const Lock = ({ size, ...p }: P) => (
  <svg {...line(size, p)}>
    <rect x="5" y="10.5" width="14" height="10" rx="2.4" />
    <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
  </svg>
)

export const Key = ({ size, ...p }: P) => (
  <svg {...line(size, p)}>
    <circle cx="8" cy="15" r="4.5" />
    <path d="M11.3 11.7L20 3M16.5 6.5l2.5 2.5M14.5 8.5l2 2" />
  </svg>
)

export const Globe = ({ size, ...p }: P) => (
  <svg {...line(size, p)}>
    <circle cx="12" cy="12" r="9" />
    <path d="M3 12h18M12 3c2.6 2.5 3.8 5.5 3.8 9s-1.2 6.5-3.8 9c-2.6-2.5-3.8-5.5-3.8-9S9.4 5.5 12 3z" />
  </svg>
)

export const Hand = ({ size, ...p }: P) => (
  <svg {...line(size, p)}>
    <path d="M8 12.5V5.8a1.6 1.6 0 0 1 3.2 0V11M11.2 10.5V4.6a1.6 1.6 0 0 1 3.2 0v6M14.4 10.8V6.2a1.6 1.6 0 0 1 3.2 0v7.3c0 4-2.6 7-6.6 7-2.6 0-4.3-1.3-5.6-3.4L3.6 14a1.6 1.6 0 0 1 2.6-1.8L8 14.3" />
  </svg>
)

export const Calendar = ({ size, ...p }: P) => (
  <svg {...line(size, p)}>
    <rect x="3.5" y="5" width="17" height="15.5" rx="2.6" />
    <path d="M3.5 10h17M8 3v4M16 3v4" />
  </svg>
)

export const Checklist = ({ size, ...p }: P) => (
  <svg {...line(size, p)}>
    <path d="M4 6.5l1.5 1.5L8 5.5M4 13.5l1.5 1.5L8 12.5M11.5 7h8.5M11.5 14h8.5M4.5 19.5h.1M11.5 19.5h8.5" />
  </svg>
)

export const Person = ({ size, ...p }: P) => (
  <svg {...line(size, p)}>
    <circle cx="12" cy="7.5" r="3.5" />
    <path d="M5 20.5c.8-3.8 3.6-6 7-6s6.2 2.2 7 6" />
  </svg>
)

// ---------------- Weather (multicolor, like SF Symbols) ----------------

const SUN = '#FFD60A'
const CLOUD = '#FFFFFF'
const RAIN = '#64D2FF'
// Moonlight, so a moon behind a white cloud still reads as a moon.
const MOON = '#FFE7A3'

function SunShape({ cx = 12, cy = 12, r = 4.5 }) {
  return (
    <g>
      <circle cx={cx} cy={cy} r={r} fill={SUN} />
      {Array.from({ length: 8 }).map((_, i) => {
        const a = (i * Math.PI) / 4
        return (
          <line key={i} x1={cx + Math.cos(a) * (r + 2)} y1={cy + Math.sin(a) * (r + 2)} x2={cx + Math.cos(a) * (r + 4)} y2={cy + Math.sin(a) * (r + 4)} stroke={SUN} strokeWidth={1.8} strokeLinecap="round" />
        )
      })}
    </g>
  )
}

const CloudShape = ({ y = 0, fill = CLOUD }: { y?: number; fill?: string }) => (
  <path transform={`translate(0 ${y})`} d="M7.5 18.5h9.8a4.2 4.2 0 0 0 .6-8.4A5.6 5.6 0 0 0 7.1 9.4a4.6 4.6 0 0 0 .4 9.1z" fill={fill} />
)

export function WeatherIcon({ code, isDay = true, size = 24 }: { code: number; isDay?: boolean; size?: number }) {
  const sky: Sky = skyOf(code)
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      {sky === 'clear' && (isDay ? <SunShape /> : <path d="M15.5 3.5A8.5 8.5 0 1 0 20.5 15a7 7 0 0 1-5-11.5z" fill={MOON} />)}
      {sky === 'partly' && (
        <>
          {isDay ? <SunShape cx={15} cy={8} r={3.4} /> : <path d="M17.5 2.5a5.5 5.5 0 1 0 4 8 4.6 4.6 0 0 1-4-8z" fill={MOON} />}
          <CloudShape y={2} />
        </>
      )}
      {(sky === 'cloudy' || sky === 'fog') && <CloudShape y={-1} fill={sky === 'fog' ? '#D1D1D6' : CLOUD} />}
      {sky === 'fog' && <path d="M5 20.5h14M7 23h10" stroke="#D1D1D6" strokeWidth={1.6} strokeLinecap="round" />}
      {(sky === 'rain' || sky === 'drizzle' || sky === 'storm') && (
        <>
          <CloudShape y={-4} />
          {sky !== 'storm' ? (
            <path d={sky === 'rain' ? 'M8 17l-1 3M12 17l-1 3M16 17l-1 3' : 'M9 17.5l-.6 1.6M13 17.5l-.6 1.6M17 17.5l-.6 1.6'} stroke={RAIN} strokeWidth={1.8} strokeLinecap="round" />
          ) : (
            <path d="M12.5 15l-2.5 4h3l-2 4" stroke={SUN} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          )}
        </>
      )}
      {sky === 'snow' && (
        <>
          <CloudShape y={-4} />
          {[8, 12, 16].map((x) => (
            <circle key={x} cx={x} cy={19} r={1.1} fill="#FFFFFF" />
          ))}
        </>
      )}
    </svg>
  )
}

export const Chart = ({ size, ...p }: P) => (
  <svg {...line(size, p)}>
    <path d="M3.5 17l5-5.5 4 3.5 7.5-8.5M15 6.5h5v5" />
  </svg>
)

export const Envelope = ({ size, ...p }: P) => (
  <svg {...line(size, p)}>
    <rect x="3" y="5.5" width="18" height="13" rx="2.4" />
    <path d="M3.8 7l8.2 6 8.2-6" />
  </svg>
)

export const Note = ({ size, ...p }: P) => (
  <svg {...line(size, p)}>
    <rect x="4.5" y="3.5" width="15" height="17" rx="2.6" />
    <path d="M8 8.5h8M8 12h8M8 15.5h5" />
  </svg>
)

export const BatteryIcon = ({ size, ...p }: P) => (
  <svg {...line(size, p)}>
    <rect x="2.5" y="7" width="17" height="10" rx="2.6" />
    <path d="M22 10.5v3" />
    <rect x="5" y="9.5" width="9" height="5" rx="1" fill="currentColor" stroke="none" />
  </svg>
)

export const MusicNote = ({ size, ...p }: P) => (
  <svg {...line(size, p)}>
    <path d="M9 18V5.5l11-2V16" />
    <circle cx="6.5" cy="18" r="2.5" />
    <circle cx="17.5" cy="16" r="2.5" />
  </svg>
)

export const Hourglass = ({ size, ...p }: P) => (
  <svg {...line(size, p)}>
    <path d="M6.5 3.5h11M6.5 20.5h11M7.5 3.5c0 4.5 4.5 5.5 4.5 8.5s-4.5 4-4.5 8.5M16.5 3.5c0 4.5-4.5 5.5-4.5 8.5s4.5 4 4.5 8.5" />
  </svg>
)

export const Minus = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p} stroke="currentColor" strokeWidth={2.6} strokeLinecap="round">
    <path d="M6 12h12" />
  </svg>
)

export const Back = ({ size, ...p }: P) => (
  <svg {...line(size, p)}>
    <path d="M15 5l-7 7 7 7" />
  </svg>
)

export const Crop = ({ size, ...p }: P) => (
  <svg {...line(size, p)}>
    <path d="M6 2.5V18h15.5M2.5 6H18v15.5" />
  </svg>
)

export const Bell = ({ size, ...p }: P) => (
  <svg {...line(size, p)}>
    <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" />
    <path d="M10 20.5a2 2 0 0 0 4 0" />
  </svg>
)

export const Expand = ({ size, ...p }: P) => (
  <svg {...line(size, p)}>
    <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
  </svg>
)

export const Folder = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p} stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
    <path d="M3.5 7.5a2 2 0 0 1 2-2h3.6l2 2h7.4a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />
  </svg>
)

export const List = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p} stroke="currentColor" strokeWidth={1.9} strokeLinecap="round">
    <path d="M8.5 7h11M8.5 12h11M8.5 17h11M4.5 7h.01M4.5 12h.01M4.5 17h.01" />
  </svg>
)

/**
 * The dashboard's section glyphs: one family, drawn on the same 24-pt grid with the same 1.8 stroke
 * and about the same optical size, so the sidebar squares all look alike.
 */
export type TabKey = 'today' | 'chat' | 'handoffs' | 'partners' | 'skills' | 'connections' | 'library' | 'files' | 'widgets' | 'automations' | 'brain' | 'modes' | 'calendar' | 'reminders' | 'alerts' | 'clipboard' | 'shelf' | 'timer' | 'prompter'

export function TabGlyph({ tab, size = 14 }: { tab: TabKey; size?: number }) {
  const line = { ...base(size), stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
  switch (tab) {
    case 'today':
      return (
        <svg {...line}>
          <circle cx="12" cy="12" r="3.2" />
          <path d="M12 3.8v1.8M12 18.4v1.8M3.8 12h1.8M18.4 12h1.8M6.2 6.2l1.3 1.3M16.5 16.5l1.3 1.3M6.2 17.8l1.3-1.3M16.5 7.5l1.3-1.3" />
        </svg>
      )
    case 'chat':
      return (
        <svg {...line}>
          <path d="M7 4.5h10A2.5 2.5 0 0 1 19.5 7v6.5A2.5 2.5 0 0 1 17 16h-5.2L8 19.2V16H7a2.5 2.5 0 0 1-2.5-2.5V7A2.5 2.5 0 0 1 7 4.5z" />
          <path d="M8.5 9.2h7M8.5 12h4.5" />
        </svg>
      )
    case 'partners':
      // A little round buddy with two tall eyes.
      return (
        <svg {...line}>
          <path d="M5 17.5C5 11.4 8 6 12 6s7 5.4 7 11.5c0 1-.8 1.5-1.7 1.5H6.7C5.8 19 5 18.5 5 17.5z" />
          <path d="M10.2 12v2M13.8 12v2" />
        </svg>
      )
    case 'handoffs':
      return (
        <svg {...line}>
          <path d="M11 4.5l1.5 4.3 4.3 1.5-4.3 1.5L11 16.1l-1.5-4.3-4.3-1.5 4.3-1.5z" />
          <path d="M17.5 14.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" />
        </svg>
      )
    case 'skills':
      // A spark on a card: a way of doing things you can hand to any AI.
      return (
        <svg {...line}>
          <rect x="4.5" y="6" width="11" height="13.5" rx="2" />
          <path d="M7.5 11h5M7.5 14.5h3.5" />
          <path d="M18 3.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" />
        </svg>
      )
    case 'connections':
      return (
        <svg {...line}>
          <path d="M9.5 14.5l5-5" />
          <path d="M11 7.2l1.6-1.6a3.6 3.6 0 0 1 5.1 5.1L16.1 12.3" />
          <path d="M13 16.8l-1.6 1.6a3.6 3.6 0 0 1-5.1-5.1L7.9 11.7" />
        </svg>
      )
    case 'library':
      return (
        <svg {...line}>
          <rect x="4.5" y="5" width="4" height="14" rx="1.2" />
          <rect x="10" y="5" width="4" height="14" rx="1.2" />
          <path d="M15.6 6.2l3.6-1 3 12.6-3.6 1z" />
        </svg>
      )
    case 'files':
      return (
        <svg {...line}>
          <path d="M4.5 8A2 2 0 0 1 6.5 6h3.2l2 2h5.8a2 2 0 0 1 2 2v6.5a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2z" />
          <path d="M4.5 11h15" />
        </svg>
      )
    case 'widgets':
      return (
        <svg {...line}>
          <rect x="4.5" y="4.5" width="6.2" height="6.2" rx="1.7" />
          <rect x="13.3" y="4.5" width="6.2" height="6.2" rx="1.7" />
          <rect x="4.5" y="13.3" width="6.2" height="6.2" rx="1.7" />
          <rect x="13.3" y="13.3" width="6.2" height="6.2" rx="1.7" />
        </svg>
      )
    case 'automations':
      return (
        <svg {...line}>
          <path d="M13.2 4L6.5 13h5l-.9 7 6.9-9.2h-5z" />
        </svg>
      )
    case 'brain':
      return (
        <svg {...line}>
          <circle cx="12" cy="12" r="2.3" />
          <circle cx="6" cy="6.5" r="1.6" />
          <circle cx="18" cy="6.5" r="1.6" />
          <circle cx="6.5" cy="17.8" r="1.6" />
          <circle cx="17.5" cy="17.8" r="1.6" />
          <path d="M7.2 7.6l3 2.7M16.8 7.6l-3 2.7M7.7 16.6l2.6-2.9M16.3 16.6l-2.6-2.9" />
        </svg>
      )
    case 'modes':
      return (
        <svg {...line}>
          <circle cx="12" cy="12" r="7.5" />
          <path d="M10.4 9.2v5.6l4.6-2.8z" />
        </svg>
      )
    case 'calendar':
      return (
        <svg {...line}>
          <rect x="4.5" y="5.5" width="15" height="14" rx="2.4" />
          <path d="M4.5 10h15M8.5 3.8v3.2M15.5 3.8v3.2" />
        </svg>
      )
    case 'reminders':
      return (
        <svg {...line}>
          <path d="M5 7.5l1.4 1.4L9 6.3M5 14.5l1.4 1.4L9 13.3M12 7.8h7M12 14.8h7" />
        </svg>
      )
    case 'alerts':
      return (
        <svg {...line}>
          <path d="M7 16.5V11a5 5 0 0 1 10 0v5.5l1.5 1.5h-13z" />
          <path d="M10.3 20h3.4" />
        </svg>
      )
    case 'clipboard':
      return (
        <svg {...line}>
          <rect x="6" y="5" width="12" height="15" rx="2.2" />
          <path d="M9.5 5V4h5v1M9 10.5h6M9 14h4" />
        </svg>
      )
    case 'shelf':
      return (
        <svg {...line}>
          <path d="M4.5 13l2.4-6.5h10.2L19.5 13v5a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 18z" />
          <path d="M4.5 13h4l1 2h5l1-2h4" />
        </svg>
      )
    case 'timer':
      return (
        <svg {...line}>
          <path d="M7 4.5h10M7 19.5h10M8 4.5c0 4 4 4.8 4 7.5s-4 3.5-4 7.5M16 4.5c0 4-4 4.8-4 7.5s4 3.5 4 7.5" />
        </svg>
      )
    case 'prompter':
      return (
        <svg {...line}>
          <path d="M5 6.5h14M5 10.5h14M5 14.5h9M5 18.5h6" />
        </svg>
      )
  }
}

export const House = ({ size, ...p }: P) => (
  <svg {...line(size, p)}>
    <path d="M4 10.5L12 4l8 6.5M6.5 9v10.5h11V9" />
    <path d="M10 19.5v-5h4v5" />
  </svg>
)

export const Clipboard = ({ size, ...p }: P) => (
  <svg {...line(size, p)}>
    <rect x="5.5" y="5" width="13" height="16" rx="2.5" />
    <path d="M9 5a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 5v1H9zM9 11h6M9 15h4" />
  </svg>
)

/** A tray holding files (the shelf). */
export const ShelfTray = ({ size, ...p }: P) => (
  <svg {...line(size, p)}>
    <path d="M3.5 13.5l2.4-7.2A2 2 0 0 1 7.8 5h8.4a2 2 0 0 1 1.9 1.3l2.4 7.2V18a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />
    <path d="M3.5 13.5h4.5l1.2 2.2h5.6l1.2-2.2h4.5" />
  </svg>
)

export const LinkIcon = ({ size, ...p }: P) => (
  <svg {...line(size, p)}>
    <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
    <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
  </svg>
)

export const TextLines = ({ size, ...p }: P) => (
  <svg {...line(size, p)}>
    <path d="M5 6.5h14M5 10.5h14M5 14.5h14M5 18.5h9" />
  </svg>
)

export const ArrowOut = ({ size, ...p }: P) => (
  <svg {...line(size, p)}>
    <path d="M9 6h9v9M18 6L7 17" />
  </svg>
)

export const StopSquare = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" />
  </svg>
)

/** Back to the beginning (the teleprompter's restart): a bar and a triangle pointing at it. */
export const ToStart = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p} fill="currentColor">
    <rect x="5" y="5" width="2.6" height="14" rx="1.1" />
    <path d="M18.2 5.6v12.8a1 1 0 0 1-1.5.9L8.6 13a1.2 1.2 0 0 1 0-2l8.1-6.3a1 1 0 0 1 1.5.9z" />
  </svg>
)

export const Paperclip = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p} stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
    <path d="M20.5 11.5l-8.2 8.2a5 5 0 0 1-7.1-7.1l8.6-8.6a3.4 3.4 0 0 1 4.8 4.8l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4l7.9-7.9" />
  </svg>
)
