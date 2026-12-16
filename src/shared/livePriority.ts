// What the pill shows when several things are going on (pill.tsx useLive): one table, highest first. The most important
// thing stays put; only things of equal weight take turns (an earlier version rotated everything every 4 s, so a
// timer about to ring could be hidden behind a calendar event). Pure, unit-tested in tests/livePriority.test.ts.

export type Tone = 'job' | 'timer' | 'event' | 'done' | 'attention' | 'unsent' | 'mode' | 'recording' | 'greet' | 'flash' | 'awake' | 'shelf' | 'music' | 'news' | 'chat' | 'watch'

/** Higher wins. A timer in its last minute counts as urgent (just under an AI waiting on you). */
export const PRIORITY: Record<Tone, number> = {
  attention: 100,
  // An agent driving your Mac: it stays in view (with Stop) over everything but an AI waiting on you.
  watch: 97,
  greet: 95,
  recording: 85,
  // Short notes (a copy, a notification) never cover a recording or a timer's last minute (80).
  flash: 75,
  // A work chat message (Google Chat): a few seconds, above AI work, under a timer's last minute and a recording.
  chat: 72,
  timer: 70,
  job: 65,
  mode: 60,
  unsent: 55,
  event: 50,
  done: 45,
  // An AI tool finished something you didn't ask Watson for: its logo for 15 s, quietly (a click says it).
  news: 40,
  awake: 30,
  shelf: 20,
  music: 10,
}

export type Candidate = { key: string; tone: Tone; progress?: number; text: string }

/** A timer's last minute ("tea · 0:42") outranks almost everything. */
const urgent = (c: Candidate) => c.tone === 'timer' && /\b0:\d\d\b/.test(c.text)

export const weight = (c: Candidate) => (urgent(c) ? 80 : PRIORITY[c.tone])

/** The note to show: the heaviest; among equals, they take turns (`turn` counts up every few seconds). */
export function pickLive<T extends Candidate>(items: T[], turn: number): T | null {
  if (!items.length) return null
  const top = Math.max(...items.map(weight))
  const tied = items.filter((i) => weight(i) === top)
  return tied[turn % tied.length]
}

/** Whether the pill needs a turn timer at all (only when equals share the top). */
export const takesTurns = (items: Candidate[]) => {
  if (items.length < 2) return false
  const top = Math.max(...items.map(weight))
  return items.filter((i) => weight(i) === top).length > 1
}
