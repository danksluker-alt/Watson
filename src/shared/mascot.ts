// Watson's face (the mascot in the notch, the pill and the dashboard): which mood it shows for what Watson is doing.
// Pure, unit-tested. The face itself is components/Mascot.tsx.

/** eager: a file is being dragged near (wide eyes, leaning in). */
export type Mood = 'rest' | 'hello' | 'listen' | 'think' | 'mode' | 'speak' | 'wait' | 'ok' | 'done' | 'music' | 'error' | 'sleep' | 'eager'

export type MoodInput = {
  phase: 'idle' | 'listening' | 'thinking' | 'speaking'
  error?: boolean
  /** A card waits for the user (an OK, a pick), on screen or put away in the pill. */
  needsYou?: boolean
  /** The pill's note right now (its tone), if any. */
  tone?: string
  /** One of the user's AIs is working on something. */
  working?: boolean
  musicPlaying?: boolean
  /** Hidden (veiled) or asleep. */
  hidden?: boolean
  /** A mode is on, or the turn matched a Brain area (its colour). */
  modeColor?: string
}

/** The face for this moment: what needs the user first, then what Watson is doing, then the quiet moods. */
export function moodOf(i: MoodInput): Mood {
  if (i.hidden) return 'sleep'
  if (i.error) return 'error'
  if (i.needsYou || i.tone === 'attention') return 'ok'
  if (i.phase === 'listening') return 'listen'
  if (i.phase === 'thinking') return i.modeColor ? 'mode' : 'think'
  if (i.phase === 'speaking') return 'speak'
  if (i.tone === 'greet') return 'hello'
  if (i.tone === 'done' || i.tone === 'flash' || i.tone === 'news') return 'done'
  if (i.working || i.tone === 'job') return 'wait'
  if (i.musicPlaying || i.tone === 'music') return 'music'
  if (i.modeColor) return 'mode'
  return 'rest'
}

/** The lamp's colour per mood (a mode uses its own). */
export const LAMP: Record<Mood, string> = {
  rest: '#8fcaff',
  hello: '#9ff0c8',
  listen: '#8fcaff',
  think: '#8fcaff',
  mode: '#ffae6e',
  speak: '#8fcaff',
  wait: '#8fcaff',
  ok: '#ffc56b',
  done: '#9ff0c8',
  music: '#c3b2ff',
  error: '#ff8b7a',
  sleep: '#8fcaff',
  eager: '#9ff0c8',
}

/** The little badge on the face's corner: what's going on at a glance (working, needs you, done, went wrong). */
export type Badge = 'working' | 'needs' | 'done' | 'error'
export const BADGE: Partial<Record<Mood, Badge>> = { wait: 'working', ok: 'needs', done: 'done', error: 'error' }

/** Moods that move all the time; the rest stay still (an endless animation keeps the Mac's GPU busy). */
export const MOVING: ReadonlySet<Mood> = new Set(['listen', 'think', 'speak'])

/** Where the eyes look (−1…1 each way) for a pointer at (dx, dy) px from the face's centre: only when it's near. */
export function gaze(dx: number, dy: number, reach = 180): { x: number; y: number } {
  const d = Math.hypot(dx, dy)
  if (d > reach || d < 1) return { x: 0, y: 0 }
  const k = Math.min(1, d / 60)
  return { x: Math.round((dx / d) * k * 100) / 100, y: Math.round((dy / d) * k * 100) / 100 }
}
