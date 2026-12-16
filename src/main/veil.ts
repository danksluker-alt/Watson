// "Hide Watson": at rest the island glides up into the top centre of its display (toward the
// camera) and disappears; anything that needs the user brings it back down. Pure math only here.
import type { UIState } from '@shared/types'

export type Rect = { x: number; y: number; width: number; height: number }

/**
 * Where the overlay window goes so the island's top centre touches the top edge of the display, at
 * its centre (where the camera is). The island stays where it is inside the window (top for `down`,
 * bottom for `up`), so only the window moves and nothing inside jumps.
 */
export function veilBounds(display: Rect, win: Rect, layout: { centerX: number; dir: 'down' | 'up' }, edge: number, pillH: number): Rect {
  const camX = display.x + display.width / 2
  const islandTop = layout.dir === 'down' ? edge : win.height - edge - pillH
  return { x: Math.round(camX - layout.centerX), y: Math.round(display.y - islandTop), width: win.width, height: win.height }
}

/**
 * Nothing on screen for the user: no listening, answer, card, draft or alert. A notification the notifications rules let
 * through counts too: a hidden notch glides down to show it and back up once it's gone.
 */
export function atRest(s: UIState): boolean {
  // The toolbox and the teleprompter are on screen too: a hidden Watson comes down for them and stays down while they're open.
  // The dashboard hanging from the notch counts too: the notch stays down under it, so closing folds the panel into a
  // real notch, which then glides up into the edge (folding into a hidden one landed on nothing: the notch jumped).
  // `homeUp` keeps it down while the panel is open but not in front (a Mac dialog, another window over it).
  return s.phase === 'idle' && !s.panel && !s.confirm && !s.error && !s.notice && !s.ringing && !s.draft && !(s.expanded && s.reply) && !s.arranging && !s.toolbox && !s.prompter && !s.homeAttached && !s.homeUp && !agentOnScreen(s) && !s.alert && !s.watch
}

/**
 * An agent's answer or question open in the notch, a call with it, the agent picker, or files being dropped: you're
 * reading or using it, so a hidden Watson stays down (an open ChatGPT answer once kept gliding up mid-read).
 */
function agentOnScreen(s: UIState): boolean {
  const t = s.agentTalk
  return Boolean((t && (t.open || t.step === 'listening' || t.step === 'sending')) || s.agentCall || s.agentPicker || s.callPick || s.dropTarget)
}

/** Going up: smooth in and out. Coming down: a gentle spring with a little settle. */
export const easeUp = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
export function easeDown(t: number): number {
  const c1 = 1.2
  const c3 = c1 + 1
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2
}

/** A point between two rectangles' positions (size from `to`). */
export function between(from: Rect, to: Rect, k: number): Rect {
  return { x: Math.round(from.x + (to.x - from.x) * k), y: Math.round(from.y + (to.y - from.y) * k), width: to.width, height: to.height }
}

/** A notification bringing a hidden notch down: one soft glide, no settle (ease-out quart). */
export const easeSoft = (t: number) => 1 - (1 - t) ** 4
