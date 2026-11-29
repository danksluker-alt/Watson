// A few more SF Symbols–style icons for routines, the Mac health card, the desktop tidy and the week plan.
import type { CSSProperties } from 'react'

type P = { size?: number; style?: CSSProperties; className?: string }
const base = (size = 16) => ({ width: size, height: size, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true, stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const })

export const Sun = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
  </svg>
)

export const News = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M4 5.5h12v13a1.5 1.5 0 0 0 1.5 1.5H6a2 2 0 0 1-2-2z" />
    <path d="M16 9h4v9.5a1.5 1.5 0 0 1-3 0M7.5 9h5M7.5 12.5h5M7.5 16h3" />
  </svg>
)

export const Chart = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M3.5 17.5l5-5 3.5 3.5 7.5-8" />
    <path d="M15 8h4.5v4.5" />
  </svg>
)

export const Trophy = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7M9.5 17h5v3h-5z" />
  </svg>
)

export const Quote = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M9.5 7.5C6.5 8.5 5 10.5 5 13.5V17h4.5v-4.5H7M19 7.5c-3 1-4.5 3-4.5 6V17H19v-4.5h-2.5" />
  </svg>
)

export const Envelope = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <rect x="3" y="5.5" width="18" height="13" rx="2.5" />
    <path d="M4 7l8 6 8-6" />
  </svg>
)

export const Chip = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <rect x="6" y="6" width="12" height="12" rx="2" />
    <path d="M9.5 9.5h5v5h-5zM9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3" />
  </svg>
)

export const Memory = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <rect x="3" y="7" width="18" height="9" rx="1.5" />
    <path d="M7 10v3M11 10v3M15 10v3M5 16v2.5M19 16v2.5M9 16v2.5M13 16v2.5" />
  </svg>
)

export const Disk = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <rect x="3.5" y="5" width="17" height="14" rx="2.5" />
    <path d="M3.5 14h17M7 16.5h.01M17 16.5h-4" />
  </svg>
)

export const Restart = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4.5v4h4" />
  </svg>
)

export const Box = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M3.5 8.5L12 4l8.5 4.5v7L12 20l-8.5-4.5zM3.5 8.5L12 13l8.5-4.5M12 13v7" />
  </svg>
)

export const Folder = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.2h7a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />
  </svg>
)

export const Undo = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M9 14L4 9l5-5" />
    <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
  </svg>
)

export const Rocket = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M12 3c3.5 2 5 5.5 5 9.5L14.5 15h-5L7 12.5C7 8.5 8.5 5 12 3zM9.5 15l-2 4 3-1.2M14.5 15l2 4-3-1.2" />
    <circle cx="12" cy="9.5" r="1.6" />
  </svg>
)
