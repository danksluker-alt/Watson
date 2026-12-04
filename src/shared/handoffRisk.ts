// Whether a request handed to an AI app could act in the world (send, post, delete, buy, merge…) and so
// needs the Send card first. It looks for an action asked for, not for the word: "Explain git push vs
// commit", "How do I remove a stain" or "Summarize this blog post" are questions, and go without a card.
// The model's own `sensitive` flag and the "confirm every hand-off" setting still apply on top of this.

const ACT = 'send|reply (?:to|all)|forward|post|publish|tweet|share|delete|remove|trash|archive|cancel|buy|purchase|order|pay|sell|transfer|merge|deploy|push|submit|commit|invite|book|approve|sign'

/** An action verb where a command starts: the beginning, after punctuation, or after "and", "then", "please", "can you"… */
const COMMAND = new RegExp(`(?:^|[.!?;:,]\\s*|\\b(?:and|then|also|please|pls|now|just|go ahead and|can you|could you|would you|will you|i want you to|i need you to)\\s+)(?:${ACT})\\b`, 'i')

/** Writing to someone: "email Sarah that…", "text him…", "message Ana about…". */
const WRITE_TO = /(?:^|[.!?;:,]\s*|\b(?:and|then|please|can you|could you)\s+)(?:e-?mail|text|message|dm) (?!me\b|myself\b)\w+/i

/** A question or an explanation asked for: informational, unless it also says to act ("…and send it"). */
// "Do it: delete…" or "When the tests pass, merge…" start like questions but are commands: do/did/does/when/where only
// count as a question when the request ends in "?".
const INFO = /^\s*(?:what|what's|whats|how|why|which|who|whose|should|is|are|am|was|were|explain|summari[sz]e|define|describe|compare|tell me (?:about|what|how|why|if|whether)|give me (?:the gist|a summary|an overview))\b/i
const INFO_ASKED = /^\s*(?:when|where|does|do|did)\b[^]*\?\s*$/i
const AND_ACT = new RegExp(`\\b(?:and|then)\\s+(?:${ACT}|e-?mail|text|message)\\b`, 'i')

/** "…, and if it looks fine push it": an action after a short condition. */
const AND_IF_ACT = new RegExp(`\\b(?:and|then)\\s+(?:if|when|once)\\b[^.?!]{0,40}?\\b(?:${ACT})\\b`, 'i')

const isQuestion = (t: string) => INFO.test(t) || INFO_ASKED.test(t)
const commands = (t: string) => COMMAND.test(t) || WRITE_TO.test(t)

export function handoffLooksRisky(prompt: string): boolean {
  const text = prompt.trim()
  if (!isQuestion(text)) return commands(text)
  if (AND_ACT.test(text) || AND_IF_ACT.test(text)) return commands(text) || AND_IF_ACT.test(text)
  // Opens with a question, but a later sentence may be an order: "Is the build green? If so, merge PR 12."
  const later = text.split(/(?<=[.?!])\s+/).slice(1)
  return later.some((sentence) => !isQuestion(sentence) && commands(sentence))
}
