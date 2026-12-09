// What Watson says while an answer is on its way, so a voice conversation never sits in silence and never sounds like a
// loop ("One sec." every time). The words fit what's happening: thinking about a question, looking something up (and
// what: the calendar, the weather…) or doing something. A line used in the last few turns isn't used again.

export type FillerKind = 'think' | 'check' | 'act'

const THINK = ['Hmm, let me think.', "Let's see.", 'Good question.', 'One moment.', 'Let me think about that.', 'Okay, thinking.', 'Give me a second.', 'Mm, let me see.']
// "Why/how" questions sound better with a thoughtful opener.
const THINK_DEEP = ['Good question.', 'Hmm, let me think.', "That's a good one. One moment.", 'Let me think about that.']
const CHECK = ['Let me check.', 'Let me look.', 'Looking now.', 'Checking.', 'One moment, let me look.', "Let's see."]
const ACT = ['On it.', 'Sure.', 'Okay.', 'Right away.', 'Got it.', 'Sure thing.']

/** A line for what a step is doing, by its activity text ("Checking your calendar", "Searching for “x”"). */
const BY_STEP: [RegExp, string[]][] = [
  [/calendar/i, ['Checking your calendar.', 'Let me look at your calendar.']],
  [/weather/i, ['Checking the weather.', 'Let me look at the forecast.']],
  [/reminder/i, ['Checking your reminders.', 'Let me look at your list.']],
  [/mail|inbox/i, ['Checking your mail.', 'Let me look at your inbox.']],
  [/note/i, ['Looking in your notes.', 'Let me find that note.']],
  [/contacts?/i, ['Looking them up.', 'Checking your contacts.']],
  [/^Looking up [A-Z.]{1,6}$/, ['Checking the market.', 'Let me look that up.']],
  [/^Searching|search/i, ['Looking that up.', 'Let me look that up.', 'Searching now.']],
  [/^Reading|screen|window|widget/i, ['Let me take a look.', 'Having a look.', 'Reading it now.']],
  [/^Playing|music|song/i, ['Putting it on.', 'Sure, one moment.', 'Coming right up.']],
  [/^Opening/i, ['Opening it.', 'Sure.', 'Right away.']],
]

const ACTING = /^(Adding|Sending|Creating|Changing|Deleting|Opening|Moving|Playing|Setting|Saving|Starting|Turning|Making|Writing|Filling|Arranging|Checking off|Typing|Running|Using the menu)/

/** Which kind of filler a step's activity text calls for. */
export function stepKind(step: string): FillerKind {
  return ACTING.test(step) ? 'act' : 'check'
}

/**
 * The words to say. `recent` = lines said lately (newest last); none of the last four is repeated while another fits.
 * `rand` is for tests.
 */
export function pickFiller(kind: FillerKind, opts: { step?: string; question?: string; recent?: string[]; rand?: () => number } = {}): string {
  const rand = opts.rand ?? Math.random
  const recent = new Set((opts.recent ?? []).slice(-4))
  let pool: string[]
  const specific = opts.step ? BY_STEP.find(([re]) => re.test(opts.step!))?.[1] : undefined
  if (specific && kind !== 'think') pool = specific
  else if (kind === 'think') pool = /^\s*(why|how)\b/i.test(opts.question ?? '') ? THINK_DEEP : THINK
  else pool = kind === 'act' ? ACT : CHECK
  const fresh = pool.filter((p) => !recent.has(p))
  const from = fresh.length ? fresh : pool
  return from[Math.floor(rand() * from.length) % from.length]
}
