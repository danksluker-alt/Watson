// Which shape the overlay's island takes for a state: shared by the overlay and the dashboard (whose tab steps
// back while the island is open over it). Kept tiny: the dashboard page loads it too.
import type { UIState } from '@shared/types'
import { blockWaits } from '@shared/waiting'

export const WIDTH = { pill: 168, compact: 500, dictate: 560, panel: 680, drop: 460, shelf: 460, prompter: 680, agents: 420, agentTalk: 520, agentCall: 500, callPick: 420 }
export type Mode = keyof typeof WIDTH

export const isReviewing = (s: UIState) => Boolean(s.draft) || (s.capture === 'review' && s.phase === 'listening' && Boolean(s.transcript))

/** pill (resting or live status), compact (listening/thinking/speaking), dictation, or the full panel. */
export function modeOf(s: UIState): Mode {
  if (s.arranging && s.phase === 'idle' && !s.confirm && !s.ringing && !s.error) return 'pill'
  // A live call with a personal agent: its call bar stays up for the whole call (an OK card or a ringing timer comes first).
  if (s.agentCall && !s.confirm && !s.ringing && !s.dropTarget) return 'agentCall'
  // The live button's "who to talk with" (it calls by itself a moment later).
  if (s.callPick && s.phase === 'idle' && !s.draft && !s.confirm && !s.ringing && !s.dropTarget) return 'callPick'
  // Talking to a personal agent ("Hey Claude"): its own small view while it listens and sends. An OK card or a ringing
  // timer comes first.
  const t = s.agentTalk
  if (t && !s.confirm && !s.ringing && !s.dropTarget && ((t.step === 'listening' && s.phase === 'listening') || (s.phase === 'idle' && t.step === 'sending'))) return 'agentTalk'
  if (isReviewing(s) && !s.confirm && !s.ringing) return 'dictate'
  // "Add an agent" (the + beside the agents): a small picker in the island, unless something needs an answer.
  if (s.agentPicker && s.phase === 'idle' && !s.confirm && !s.ringing && !s.dropTarget) return 'agents'
  // The teleprompter stays open while the script is read: only an OK card or a ringing timer (or Watson busy, which the
  // user started) shows instead; answers and notices wait for it to close (main's arbiter).
  if (s.prompter && s.phase === 'idle' && !s.confirm && !s.ringing && !s.dropTarget) return 'prompter'
  // The agent's answer, opened to read (or its reply on the way): unless Watson has something newer on the island.
  if (t?.open && s.phase === 'idle' && !s.confirm && !s.ringing && !s.dropTarget && !s.panel && !s.error && !s.notice && !(s.expanded && s.reply)) return 'agentTalk'
  // The dashboard is in front and shows the same things: stay a pill instead of covering it.
  if (s.tucked && s.phase === 'idle' && !s.ringing && !s.dropTarget) return 'pill'
  if (s.held && s.phase === 'idle' && !s.ringing && !s.dropTarget) return 'pill'
  // Minimized: the panel waits in the pill while Watson goes on talking or working. An OK card, an error or a ringing
  // timer still opens.
  if (s.minimized && !s.confirm && !s.ringing && !s.error && !s.dropTarget) return 'pill'
  const hasPanel = Boolean(s.panel || s.confirm || s.error || s.notice || s.ringing || (s.expanded && s.reply))
  if (s.dropTarget && !s.confirm) return 'drop'
  if (s.shelfOpen && s.shelf?.length && !s.panel && !s.confirm && !s.draft && s.phase === 'idle') return 'shelf'
  // Watson is on the side: answers show in its window, so the notch stays small. An OK to give, an error or notice, or
  // a card still waiting for you once the turn is over (the side window shows only the live turn and saved answers)
  // still opens here.
  const waits = s.phase === 'idle' && Boolean(s.panel?.blocks?.some(blockWaits))
  // Asked in the open dashboard: its Conversation page shows the turn (and an OK card at its top), so the notch stays a
  // pill instead of opening over it, folding it away and opening again. An error or a ringing timer still opens.
  if (s.homeTurn && !s.ringing && !s.error) return 'pill'
  if (s.companion && !s.confirm && !s.ringing && !s.error && !s.notice && !waits) return s.phase === 'listening' ? 'compact' : 'pill'
  return hasPanel ? 'panel' : s.phase !== 'idle' ? 'compact' : 'pill'
}
