// Little surprises (setting `delight`, on by default): small, local, one-shot moments that make Watson feel alive.
// Pure rules, unit-tested (tests/delight.test.ts). Nothing here calls a model, and nothing keeps moving at rest:
// each moment plays once on the face (`Trick`) and maybe shows a short note on the pill.
import type { FaceHat } from './types'

/** A one-shot move of the face: a big happy hop with sparkles, a blush, or a sleepy yawn. */
export type Trick = 'cheer' | 'blush' | 'yawn' | 'dance' | 'spin' | 'wink' | 'peekaboo'

/** How long each trick plays (ms); the face is back to its mood after. */
export const TRICK_MS: Record<Trick, number> = { cheer: 1600, blush: 2200, yawn: 2000, dance: 2600, spin: 1400, wink: 900, peekaboo: 1700 }

/** The ones that may happen out of the blue, now and then (a little dance plays a soft chirp too). */
export const RANDOM_TRICKS: Trick[] = ['wink', 'dance', 'spin', 'peekaboo']

/**
 * Whether a surprise may happen right now: Watson is idle with nothing on screen, you're around (not hidden, no Focus
 * like Do Not Disturb, not recording), and the last one was at least `gapMin` minutes ago. Then a small chance each check,
 * so they stay rare and unexpected (about one every hour or two of use).
 */
export function surpriseOk(i: { idle: boolean; hidden: boolean; focus: boolean; recording: boolean; lastAt: number; now: number; roll: number; gapMin?: number }): boolean {
  if (!i.idle || i.hidden || i.focus || i.recording) return false
  if (i.now - i.lastAt < (i.gapMin ?? 75) * 60_000) return false
  return i.roll < 0.18
}

/** Which surprise: winks most often, a dance now and then. */
export function pickSurprise(roll: number): Trick {
  return roll < 0.4 ? 'wink' : roll < 0.65 ? 'peekaboo' : roll < 0.85 ? 'spin' : 'dance'
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[^a-z' ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/** Only a whole thank-you or a kind word on its own (never "thanks, now book it"). */
const THANKS = /^(?:(?:ok(?:ay)? |oh |aw+ )?(?:thank you(?: so much| very much)?|thanks(?: a lot| so much)?|thx|ty|cheers|much appreciated|i appreciate (?:it|you|that)|you'?re (?:the best|awesome|amazing|a star|a lifesaver)|good job|nice (?:work|job)|great (?:job|work)|well done|love you|i love you|good boy|you rock)(?: watson| buddy| pal| man)?(?: so much)?)$/

export function isThanks(text: string): boolean {
  const t = norm(text)
  return t.length > 0 && t.length <= 40 && THANKS.test(t)
}

/** The streak days worth a cheer. */
export const STREAKS = [3, 7, 14, 30, 50, 100, 200, 365] as const

/** Days in a row with at least one request, counting back from today (or from yesterday when today has none yet). */
export function streakDays(requestTimes: number[], now: number): number {
  const key = (ms: number) => new Date(ms).toDateString()
  const active = new Set(requestTimes.map(key))
  const d = new Date(now)
  if (!active.has(d.toDateString())) d.setDate(d.getDate() - 1)
  let n = 0
  while (active.has(d.toDateString())) {
    n++
    d.setDate(d.getDate() - 1)
  }
  return n
}

/** A streak worth celebrating today: a milestone, not cheered already today. */
export function streakCheer(days: number, cheeredOn: string | undefined, now: number): number | null {
  if (!(STREAKS as readonly number[]).includes(days)) return null
  if (cheeredOn === new Date(now).toDateString()) return null
  return days
}

export function streakLine(days: number): string {
  if (days >= 365) return 'A whole year together 🎉'
  if (days >= 100) return `${days} days in a row with Watson · legendary`
  if (days >= 30) return `${days} days in a row with Watson · a habit now`
  return `${days} days in a row with Watson 🎉`
}

/** What a streak's thank-you may say (the form of address is added at the end). */
export const STREAK_THANKS = [
  'Thanks for working with me',
  'A pleasure working with you',
  'Glad to be on your team',
  'Always happy to help',
  'Thanks for keeping me busy',
  'Here whenever you need me',
] as const

/**
 * A short thank-you after a streak's cheer, only some of the time (so it never feels like a script): `roll` < 0.55
 * picks one of `STREAK_THANKS` by `pick`, ended with how the user likes to be addressed. Null = say nothing more.
 */
export function streakThanks(address: 'sir' | 'maam' | 'name' | 'none', name: string, roll: number, pick: number): string | null {
  if (roll >= 0.55) return null
  const line = STREAK_THANKS[Math.floor(pick * STREAK_THANKS.length) % STREAK_THANKS.length]
  const who = address === 'sir' ? ', sir' : address === 'maam' ? ", ma'am" : address === 'name' && name.trim() ? `, ${name.trim().split(/\s+/)[0]}` : ''
  return `${line}${who}!`
}

/** Late at night (11 pm to 4 am): the face yawns once when the pointer comes by. */
export function lateNight(date: Date): boolean {
  const h = date.getHours()
  return h >= 23 || h < 4
}

/** A seasonal hat, only when the user hasn't picked one: Santa's for Christmas week, a top hat for New Year. */
export function holidayHat(date: Date, chosen: FaceHat): FaceHat | null {
  if (chosen !== 'none') return null
  const m = date.getMonth() + 1
  const d = date.getDate()
  if (m === 12 && d >= 20 && d <= 26) return 'santa'
  if ((m === 12 && d === 31) || (m === 1 && d === 1)) return 'top'
  return null
}

/** A holiday's greeting, added to the first hello of that day. */
export function holidayLine(date: Date): string | null {
  const m = date.getMonth() + 1
  const d = date.getDate()
  if (m === 1 && d === 1) return 'Happy New Year!'
  if (m === 12 && d === 25) return 'Merry Christmas!'
  if (m === 12 && d === 31) return 'Last day of the year!'
  if (m === 10 && d === 31) return 'Happy Halloween!'
  if (m === 2 && d === 14) return 'Happy Valentine’s Day!'
  return null
}

/** What the pill says when a focus session ends (it varies with the length, never random, so tests stay steady). */
export function focusLine(minutes: number): string {
  const m = Math.max(1, Math.round(minutes))
  const cheers = ['Nice focus!', 'Well done!', 'That’s a win!', 'Great session!']
  return `${cheers[m % cheers.length]} ${m} min done`
}

export const ALL_DONE_LINE = 'All done for today ✨'
