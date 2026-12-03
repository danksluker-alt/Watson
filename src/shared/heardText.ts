// Long requests heard in one go. macOS's speech recognizer (on device especially) starts a new segment after a pause:
// its running text then begins again from the new words, without ever saying the earlier part was final. Taking the
// latest text as "what was said" kept only the last sentence of a long request (the notch had shown every word).
// Here each segment the recognizer drops is kept and the new one is added after it. Mirrored in the helper
// (`Voice.mergeHeard` in WatsonHelper.swift); the app also merges, so either side alone is enough.

export type Heard = { committed: string; last: string }

export const emptyHeard = (): Heard => ({ committed: '', last: '' })

const words = (t: string) =>
  t
    .toLowerCase()
    .replace(/[^\p{L}\p{N}'\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)

/** True when `next` is the recognizer starting over (new words after a pause), not a revision of `prev`. */
export function startedOver(prev: string, next: string): boolean {
  const a = words(prev)
  const b = words(next)
  if (!a.length || !b.length || (a.length < 2 && !/[.!?]$/.test(prev.trim()))) return false
  // Growing or revising keeps the same opening word.
  if (b[0] === a[0]) return false
  const inA = new Set(a)
  const overlap = b.filter((w) => inA.has(w)).length / b.length
  // As long or longer: only a finished sentence followed by entirely new words is a new segment (a first guess that
  // grows, "Fine the" → "Find the verses", is not).
  if (b.length >= a.length) return /[.!?]$/.test(prev.trim()) && overlap === 0
  // Shorter: a revision is mostly the same words; a new segment is mostly new ones, or far shorter than what was there.
  return b.length * 2 <= a.length || overlap < 0.5
}

/** Adds the recognizer's latest text; returns the new state and everything heard so far. */
export function mergeHeard(state: Heard, text: string): Heard & { full: string } {
  const next = text.trim()
  // Already joined (the helper merged it): take it as the whole.
  const kept = words(state.committed)
  const k = Math.min(6, kept.length)
  if (k && words(next).length >= kept.length && words(next).slice(0, k).join(' ') === kept.slice(0, k).join(' ')) {
    return { committed: '', last: next, full: next }
  }
  const committed = state.last && startedOver(state.last, next) ? join(state.committed, state.last) : state.committed
  return { committed, last: next, full: join(committed, next) }
}

/** The whole text for a state (what a final would be if nothing more came). */
export const heardText = (s: Heard) => join(s.committed, s.last)

function join(a: string, b: string): string {
  const x = a.trim()
  const y = b.trim()
  if (!x) return y
  if (!y) return x
  // A sentence that ended keeps its stop; one that didn't gets nothing added (the recognizer often punctuates late).
  return `${x} ${/^[a-z]/.test(y) && /[.!?]$/.test(x) ? y[0].toUpperCase() + y.slice(1) : y}`
}

// A request that began with "Hey Watson": the recognizer often revises the wake words in a later guess ("Hey Watson" →
// "He wasn't", "Hey what's on"), and the revision no longer matches the phrase, so it used to be taken as the request.
const WAKE_LIKE =
  /^\s*(?:(?:um|uh|so|oh|and)[ ,]+)?(?:hey|hi|okay|ok|hello|he|hay|a)[ ,.]+(?:watson|watsons|wats[ou]n|what'?son|wasn'?t|was not|watts? on|what son|walton)\b[\s,.!?]*/i

/** The words after a (possibly misheard) "Hey Watson" at the start; '' when that was all. */
export function withoutWake(text: string): string {
  const rest = text.replace(WAKE_LIKE, '')
  if (rest === text) return text
  return rest.charAt(0).toUpperCase() + rest.slice(1)
}
