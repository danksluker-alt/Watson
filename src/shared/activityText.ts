// A finished step reads as done: "Checking the weather in Lisbon" → "Checked the weather in Lisbon".
// Only verbs Watson's steps really use; anything else stays as it was (never a wrong guess).

const PAST: Record<string, string> = {
  Adding: 'Added',
  Asking: 'Asked',
  Checking: 'Checked',
  Comparing: 'Compared',
  Creating: 'Created',
  Drafting: 'Drafted',
  Finding: 'Found',
  Getting: 'Got',
  Looking: 'Looked',
  Making: 'Made',
  Moving: 'Moved',
  Opening: 'Opened',
  Planning: 'Planned',
  Playing: 'Played',
  Reading: 'Read',
  Removing: 'Removed',
  Running: 'Ran',
  Saving: 'Saved',
  Searching: 'Searched',
  Sending: 'Sent',
  Sorting: 'Sorted',
  Talking: 'Talked',
  Typing: 'Typed',
  Using: 'Used',
  Writing: 'Wrote',
}

/** The step's text once it has finished. */
export function pastTense(text: string): string {
  const m = /^([A-Z][a-z]+ing)\b/.exec(text)
  const past = m ? PAST[m[1]] : undefined
  return past ? past + text.slice(m![1].length) : text
}
