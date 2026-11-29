// Icons for rich answers and the side sheet (same SF Symbols–like style as Icons.tsx).
import type { CSSProperties } from 'react'

type P = { size?: number; style?: CSSProperties; className?: string }
const base = (size = 16) => ({ width: size, height: size, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true })

export const CopyIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p} stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
    <rect x="8.5" y="8.5" width="11" height="11" rx="2.5" />
    <path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" />
  </svg>
)

export const DoneIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p} stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 12.5l4.2 4.2L19 7" />
  </svg>
)

/** A window with its right column marked: "opened on the right". */
export const SideIcon = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p} stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="4.5" width="18" height="15" rx="3" />
    <path d="M14.5 4.5v15" />
    <path d="M16.8 9h1.7M16.8 12h1.7M16.8 15h1.7" />
  </svg>
)

export const ChevronLeft = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p} stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
    <path d="M14.5 6l-6 6 6 6" />
  </svg>
)

export const ChevronRight = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p} stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
    <path d="M9.5 6l6 6-6 6" />
  </svg>
)
