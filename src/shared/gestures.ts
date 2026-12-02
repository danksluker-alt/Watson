// Trackpad gestures on the pill and notch (Overlay.tsx): pull down to open the dashboard, push up to put an answer
// away, swipe sideways over a song to skip. Wheel deltas add up until one direction clearly wins; then a short pause
// so one swipe is one action. Pure, unit-tested in tests/gestures.test.ts.

export type Gesture = 'open' | 'close' | 'next' | 'previous'
export type WheelState = { x: number; y: number; at: number; firedAt: number }

export const newWheel = (): WheelState => ({ x: 0, y: 0, at: 0, firedAt: 0 })

const THRESHOLD = 60
const COOLDOWN_MS = 650
const RESET_MS = 220

/** Adds one wheel event; returns the gesture once a swipe is clear (and the state to keep). */
export function wheelGesture(s: WheelState, dx: number, dy: number, now: number, opts: { music: boolean; open: boolean }): { state: WheelState; gesture: Gesture | null } {
  if (now - s.firedAt < COOLDOWN_MS) return { state: { ...s, at: now }, gesture: null }
  const fresh = now - s.at > RESET_MS
  const x = (fresh ? 0 : s.x) + dx
  const y = (fresh ? 0 : s.y) + dy
  const fire = (g: Gesture): { state: WheelState; gesture: Gesture } => ({ state: { x: 0, y: 0, at: now, firedAt: now }, gesture: g })
  if (Math.abs(x) > THRESHOLD && Math.abs(x) > Math.abs(y) * 1.5) {
    if (opts.music) return fire(x > 0 ? 'next' : 'previous')
  } else if (Math.abs(y) > THRESHOLD && Math.abs(y) > Math.abs(x) * 1.5) {
    // Two fingers pulling down (content moving down) opens; pushing up closes an open answer.
    if (y < 0 && !opts.open) return fire('open')
    if (y > 0 && opts.open) return fire('close')
  }
  return { state: { x, y, at: now, firedAt: s.firedAt }, gesture: null }
}

/** How long the pointer rests on the pill before its shortcuts show. */
export const HOVER_DELAY = { quick: 90, normal: 220, relaxed: 500 } as const
export type HoverDelay = keyof typeof HOVER_DELAY
