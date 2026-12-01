// How much Watson says about an AI's work: only what matters, never line by line. Pure, unit-tested.
// The full answer always stays on the dashboard (the agent's computer) and in the panel.

/** Progress chatter an AI posts while it works ("Searching the web…", "Let me check"): never announced. */
const FILLER = [
  /^(?:ok(?:ay)?|sure|got it|on it|alright|great|perfect|understood|will do|working on (?:it|that))[.!…]*$/i,
  /^(?:let me|i'?ll|i will|i'?m going to|now i'?ll|next,? i'?ll)\b.{0,90}$/i,
  /^(?:thinking|searching|reading|looking|checking|browsing|opening|loading|running|analy[sz]ing|scrolling|clicking|navigating|typing|working|writing|reviewing|planning)\b.{0,70}$/i,
  /^(?:thought for|searched|read|viewed|ran|clicked|scrolled|opened|navigated to)\b.{0,70}$/i,
  /^(?:one moment|just a (?:moment|sec(?:ond)?)|hang on|hold on)\b.{0,40}$/i,
]

/** True when a new message in a watched chat is only progress chatter (no result, no question). */
export function isFiller(text: string): boolean {
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  if (!lines.length) return true
  if (lines.some((l) => /\?\s*$/.test(l))) return false
  return lines.every((l) => FILLER.some((re) => re.test(l.replace(/[*_`#>]/g, '').trim())))
}

/** Plain words: no code, markdown marks, links or list bullets. */
export function plainText(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}(?:#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)/gm, '')
    .replace(/[*_~]{1,3}([^*_~\n]+)[*_~]{1,3}/g, '$1')
    .replace(/https?:\/\/\S+/g, 'a link')
    .replace(/\s+/g, ' ')
    .trim()
}

const sentences = (t: string) => t.match(/[^.!?]+(?:[.!?]+["”’)]?|$)/g)?.map((s) => s.trim()).filter(Boolean) ?? []

/**
 * At most `maxSentences` sentences and about `maxWords` words, cut at a sentence or word boundary.
 * A question at the end is kept (it's what the user has to answer).
 */
export function clipSpoken(text: string, maxWords = 45, maxSentences = 3): string {
  const plain = plainText(text)
  if (!plain) return ''
  const all = sentences(plain)
  const out: string[] = []
  let words = 0
  for (const s of all) {
    const n = s.split(/\s+/).length
    if (out.length >= maxSentences || (out.length && words + n > maxWords)) break
    out.push(s)
    words += n
  }
  let said = out.join(' ')
  if (!out.length || words > maxWords) {
    const w = plain.split(/\s+/).slice(0, maxWords)
    said = `${w.join(' ').replace(/[,;:–—-]+$/, '')}…`
  }
  // The AI's closing question matters more than a middle sentence.
  const last = all[all.length - 1]
  if (last && /\?["”’)]?$/.test(last) && !said.includes(last) && last.split(/\s+/).length <= 25) {
    const keep = out.slice(0, Math.max(1, maxSentences - 1))
    said = `${keep.join(' ')} ${last}`.trim()
  }
  return said
}

/** One short spoken line for a short message (no model call): its first sentence or two. */
export function gist(text: string, maxWords = 28): string {
  return clipSpoken(text, maxWords, 2)
}
