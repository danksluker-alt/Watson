// Which shape the overlay's island takes for a state: shared by the overlay and the dashboard (whose tab steps
// back while the island is open over it). Kept tiny: the dashboard page loads it too.
import type { UIState } from '@shared/types'

export const WIDTH = { pill: 168, compact: 500, dictate: 560, panel: 680, drop: 360, shelf: 460, toolbox: 640 }
export type Mode = keyof typeof WIDTH

export const isReviewing = (s: UIState) => Boolean(s.draft) || (s.capture === 'review' && s.phase === 'listening' && Boolean(s.transcript))

/** pill (resting or live status), compact (listening/thinking/speaking), dictation, or the full panel. */
export function modeOf(s: UIState): Mode {
  if (s.arranging) return 'pill'
  if (isReviewing(s) && !s.confirm && !s.ringing) return 'dictate'
  // The toolbox (its shortcut): its tabs, unless a card asks for an OK, a timer rings or Watson is busy talking.
  if (s.toolbox && s.phase === 'idle' && !s.confirm && !s.ringing && !s.dropTarget) return 'toolbox'
  // The dashboard is in front and shows the same things: stay a pill instead of covering it.
  if (s.tucked && s.phase === 'idle' && !s.ringing) return 'pill'
  if (s.held && s.phase === 'idle' && !s.ringing) return 'pill'
  const hasPanel = Boolean(s.panel || s.confirm || s.error || s.notice || s.ringing || (s.expanded && s.reply))
  if (s.dropTarget && !s.confirm) return 'drop'
  if (s.shelfOpen && s.shelf?.length && !s.panel && !s.confirm && !s.draft && s.phase === 'idle') return 'shelf'
  // Watson is on the side: answers show in its window, so the notch stays small (an OK to give still opens here).
  if (s.companion && !s.confirm && !s.ringing) return s.phase === 'listening' ? 'compact' : 'pill'
  return hasPanel ? 'panel' : s.phase !== 'idle' ? 'compact' : 'pill'
}
