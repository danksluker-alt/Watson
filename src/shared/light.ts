// Which light the island shows: one mode at a time, picked from the state. Pure (unit-tested).
import type { UIState } from './types'

export type LightMode = 'idle' | 'listening' | 'thinking' | 'speaking' | 'working' | 'approve' | 'done' | 'error' | 'notice' | 'watch'
export const LIGHT_MODES: LightMode[] = ['idle', 'listening', 'thinking', 'speaking', 'working', 'approve', 'done', 'error', 'notice', 'watch']

/** How long after an AI answers the island counts as "done" (the flash itself lasts ~1.2 s). */
export const DONE_MS = 2000

type LightInput = Pick<UIState, 'phase' | 'error' | 'confirm' | 'jobs' | 'veiled'> & Partial<Pick<UIState, 'asks' | 'queued' | 'ringing' | 'watch'>>

const ACTIVE = new Set(['sending', 'waiting', 'reading'])

/**
 * Order: an error; your OK being needed; listening; an AI's answer that just came in (its flash, before the summary is said);
 * thinking or speaking; an agent driving the Mac (violet, steady, like a camera light; amber when a private app is open
 * meanwhile); something waiting to be said; an AI at work; rest.
 */
export function lightMode(s: LightInput, now: number): LightMode {
  if (s.veiled) return 'idle'
  if (s.error) return 'error'
  // Your OK comes before listening: Watson often listens for a spoken "send" while the card is up
  // (the light still shows that it hears you: Light's `hearing`).
  if (s.confirm || s.jobs.some((j) => j.status === 'confirming' || j.status === 'choosing') || (s.asks ?? []).some((a) => a.state === 'open')) return 'approve'
  if (s.phase === 'listening') return 'listening'
  // An AI just answered: the mint flash comes first, even as Watson starts saying the summary.
  if (s.jobs.some((j) => j.status === 'done' && j.endedAt && now - j.endedAt < DONE_MS)) return 'done'
  if (s.phase !== 'idle') return s.phase
  if (s.watch?.list.length) return s.watch.privateApp ? 'approve' : 'watch'
  if (s.ringing) return 'notice'
  if (s.queued) return 'notice'
  if (s.jobs.some((j) => ACTIVE.has(j.status))) return 'working'
  return 'idle'
}
