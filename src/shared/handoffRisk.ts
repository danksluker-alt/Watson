// Whether a request handed to an AI app could act in the world (send, post, delete, buy, merge…) and so
// needs the Send card first. It looks for an action asked for, not for the word: "Explain git push vs
// commit", "How do I remove a stain" or "Summarize this blog post" are questions, and go without a card.
// The model's own `sensitive` flag and the "confirm every hand-off" setting still apply on top of this.

const ACT = 'send|reply (?:to|all)|forward|post|publish|tweet|delete|remove|trash|cancel|buy|purchase|order|pay|transfer|merge|deploy|push|submit|commit|invite|book'

/** An action verb where a command starts: the beginning, after punctuation, or after "and", "then", "please", "can you"… */
const COMMAND = new RegExp(`(?:^|[.!?;:,]\\s*|\\b(?:and|then|also|please|pls|now|just|go ahead and|can you|could you|would you|will you|i want you to|i need you to)\\s+)(?:${ACT})\\b`, 'i')

/** Writing to someone: "email Sarah that…", "text him…", "message Ana about…". */
const WRITE_TO = /\b(?:e-?mail (?:him|her|them|back|everyone|\w+ (?:that|about|saying|to say))|(?:text|message|dm) (?:him|her|them|\w+ (?:that|about|saying)))\b/i

/** A question or an explanation asked for: informational, unless it also says to act ("…and send it"). */
const INFO = /^\s*(?:what|what's|whats|how|why|when|where|which|who|whose|should|is|are|am|was|were|does|do|did|explain|summari[sz]e|define|describe|compare|tell me (?:about|what|how|why|if|whether)|give me (?:the gist|a summary|an overview))\b/i
const AND_ACT = new RegExp(`\\b(?:and|then)\\s+(?:${ACT}|e-?mail|text|message)\\b`, 'i')

export function handoffLooksRisky(prompt: string): boolean {
  const text = prompt.trim()
  if (INFO.test(text) && !AND_ACT.test(text)) return false
  return COMMAND.test(text) || WRITE_TO.test(text)
}
