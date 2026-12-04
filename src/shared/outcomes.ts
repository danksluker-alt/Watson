// Verified actions. A tool that does something (adds an event, sends a hand-off, runs a shortcut…)
// reports what came of it: done (checked afterwards), unverified (it was asked, but reading it back
// didn't confirm it) or failed. Watson's spoken wording is held to that in code, not only by the
// prompt: "Done", "Added", "Sent" are said only when the action was verified. Pure.

/** pending: prepared and waiting for the user (a Send card, a chat to pick); nothing has happened yet. */
export type OutcomeStatus = 'done' | 'unverified' | 'failed' | 'pending'
export type Outcome = { tool: string; status: OutcomeStatus; what: string; why?: string }

export const HEDGE = "I've prepared it, but couldn't confirm it went through."
/** Said instead of a success claim while the action waits for the user. */
export const PENDING = "It’s ready; nothing is sent until you OK it."


/** Words that say an action happened. */
const CLAIM = /\b(done|added|sent|created|scheduled|booked|saved|set( it)? up|checked (it )?off|completed|ran|typed|moved|organi[sz]ed|deleted|removed|playing|started|all set|it'?s in|you'?re all set|handed\b|passed (it|that|this) (on|along))\b/i
/** Words that already say it may not have happened. */
const HEDGED = /\b(couldn'?t|could not|can'?t|cannot|didn'?t|did not|not sure|unable|wasn'?t|failed|may not|might not|unconfirmed|not (yet )?confirmed)\b/i

/**
 * A hand-off's outcome from its note: waiting on a Send card or a chat pick is pending (a "Sent"
 * in the reply is held back); otherwise it was handed over, and its job checks the typing itself.
 */
export function handoffOutcome(tool: string, what: string, note: string): Outcome {
  return /^Not (sent|typed) yet/.test(note) ? { tool, status: 'pending', what, why: 'it waits for the user' } : { tool, status: 'done', what }
}

/** Sentences, keeping their end punctuation. */
export const sentences = (t: string): string[] => (t.match(/[^.!?]+(?:[.!?]+["'”’)]*|$)/g) ?? []).map((s) => s.trim()).filter(Boolean)

/** The status line a tool result starts with, for the model (done results are left as they were). */
export function outcomeNote(o: Outcome, text: string): string {
  // Done results stand as they are; pending ones already say what the user must do.
  if (o.status === 'done' || o.status === 'pending') return text
  return `UNVERIFIED: ${text} Watson couldn't confirm it went through${o.why ? ` (${o.why})` : ''}. Tell the user you've prepared it but couldn't confirm it went through; never say done, added or sent.`
}

/**
 * A failure's reason as the user may hear it: its first sentence only. Tool results often go on with notes meant for
 * the model ("Tell the user…", "never add these again"), which must never be shown or spoken.
 */
export function userWhy(why: string): string {
  const first = why.trim().split(/(?<=[.!?])["'”’)]*\s+/)[0] ?? ''
  return first.replace(/[.\s]+$/, '')
}

/**
 * The reply as it may be said, given this turn's outcomes. With an unverified or failed action,
 * sentences claiming success are dropped and the honest line is said instead.
 */
export function gateReply(reply: string, outcomes: Outcome[]): string {
  const bad = outcomes.filter((o) => o.status !== 'done')
  if (!bad.length || !reply.trim()) return reply
  const parts = sentences(reply)
  const kept = parts.filter((s) => !CLAIM.test(s) || HEDGED.test(s))
  if (kept.length === parts.length) return reply
  const failed = bad.find((o) => o.status === 'failed')
  const lead = bad.every((o) => o.status === 'pending')
    ? PENDING
    : failed && !bad.some((o) => o.status === 'unverified')
      ? `That didn't go through${failed.why ? `: ${userWhy(failed.why)}` : ''}.`
      : HEDGE
  const already = kept.some((s) => HEDGED.test(s))
  return [already ? '' : lead, ...kept].filter(Boolean).join(' ')
}

/**
 * The same rule while the reply streams (it's spoken sentence by sentence): statements pass, the
 * first question passes, later questions are dropped.
 */
export class QuestionLimiter {
  private buf = ''
  private asked = false

  push(d: string): string {
    this.buf += d
    let out = ''
    for (let m = /[.!?]+["'”’)]*\s+/.exec(this.buf); m; m = /[.!?]+["'”’)]*\s+/.exec(this.buf)) {
      const end = m.index + m[0].length
      out += this.keep(this.buf.slice(0, end))
      this.buf = this.buf.slice(end)
    }
    return out
  }

  flush(): string {
    const out = this.keep(this.buf)
    this.buf = ''
    return out
  }

  private keep(s: string): string {
    if (!/\?["'”’)]*\s*$/.test(s)) return s
    if (this.asked) return ''
    this.asked = true
    return s
  }
}

/**
 * At most one question per request: when a reply asks several things, only the first question is
 * kept (statements around it stay).
 */
export function oneQuestion(reply: string): string {
  const parts = sentences(reply)
  const qs = parts.filter((s) => /\?["'”’)]*$/.test(s))
  if (qs.length < 2) return reply
  let asked = false
  return parts
    .filter((s) => {
      if (!/\?["'”’)]*$/.test(s)) return true
      if (asked) return false
      asked = true
      return true
    })
    .join(' ')
}
