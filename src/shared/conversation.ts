/**
 * How long the short conversation memory lasts. After this long with no turn, the next request starts
 * fresh: once the prompt cache has expired, old turns would only be resent at full price for a request
 * that has nothing to do with them. (Coucou forgets its voice conversation the same way, after 90 s.)
 */
export const CONVERSATION_QUIET_MS = 10 * 60_000

/** The history to send now: all of it while the conversation is recent, none after a quiet spell. */
export function freshHistory<T>(history: T[], lastAt: number, now: number): T[] {
  if (!history.length || !lastAt) return history
  return now - lastAt > CONVERSATION_QUIET_MS ? [] : history
}
