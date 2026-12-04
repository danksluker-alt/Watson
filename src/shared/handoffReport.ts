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

/**
 * A line that opens like a plan or a progress note but carries a result after a comma or colon: "Looking at your
 * calendar, you're free Tuesday", "Starting tomorrow, the store opens at 9", "I'll be honest: Target is cheaper".
 */
const RESULT_AFTER = /[:,;]\s+(?!(?:then|and|so|to|or|which|where|while|i'?ll|i will|i'?m|let me|let's|this (?:may|might|will)|it (?:may|might|will))\b)(?:[\w’'$]+\s+){0,3}?(?:is|are|was|were|has|have|had|you'?re|you are|it'?s|there'?s|there are|isn'?t|aren'?t|wasn'?t|found|costs?|opens?|closes?|starts?|ends?|works?|looks?|seems?|means?)\b/i
const SAYS_RESULT = /^(?:searching|looking|checking|reading)\s+(?:found|shows?|turned up|returned)\b/i
export const carriesResult = (line: string): boolean => RESULT_AFTER.test(line) || SAYS_RESULT.test(line.trim())

/** True when a new message in a watched chat is only progress chatter (no result, no question). */
export function isFiller(text: string): boolean {
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  if (!lines.length) return true
  if (lines.some((l) => /\?\s*$/.test(l))) return false
  return lines.every((l) => {
    const t = l.replace(/[*_`#>]/g, '').trim()
    return !carriesResult(t) && FILLER.some((re) => re.test(t))
  })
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

/**
 * Sentences, ending only at a stop followed by a space (or the end): "$3.99", "v2.5", "e.g. this", "Dr. Smith" and
 * "U.S." stay inside their sentence (a split once made Watson say "A costs $3. 99.").
 */
const ABBR = /\b(?:e\.g|i\.e|etc|vs|mr|mrs|ms|dr|st|no|approx|incl|u\.s|a\.m|p\.m)\.$/i
export function sentences(t: string): string[] {
  const out: string[] = []
  let cur = ''
  const parts = t.split(/(?<=[.!?]["”’)]?)\s+/)
  for (const p of parts) {
    cur = cur ? `${cur} ${p}` : p
    if (!ABBR.test(cur.trim()) && !/\b[A-Z]\.$/.test(cur.trim())) {
      out.push(cur.trim())
      cur = ''
    }
  }
  if (cur.trim()) out.push(cur.trim())
  return out.filter(Boolean)
}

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
    // Room for the question: earlier sentences only while they fit the words left, else just the question.
    const room = maxWords - last.split(/\s+/).length
    const keep: string[] = []
    let n = 0
    for (const x of out.slice(0, maxSentences - 1)) {
      const w = x.split(/\s+/).length
      if (n + w > room) break
      keep.push(x)
      n += w
    }
    said = `${keep.join(' ')} ${last}`.trim()
  }
  return said
}

/** One short spoken line for a short message (no model call): its first sentence or two. */
export function gist(text: string, maxWords = 28): string {
  return clipSpoken(text, maxWords, 2)
}

/** Opening words of a plan or a progress note ("I'll search for the deals…", "Let me look into that"). */
const PLAN =
  /^(?:(?:ok(?:ay)?|sure|got it|great|alright|absolutely|of course|perfect|understood|yes)[,.!]?\s*)?(?:i'?ll|i will|i'?m going to|i am going to|let me|let's|i'?m (?:now |currently )?(?:searching|looking|checking|researching|starting|working|going|pulling|gathering|digging|reading|browsing|opening|comparing)|i'?ll start|starting|searching|looking|researching|checking|working on|gathering|pulling up|give me a (?:moment|minute|sec)|one moment|hang on|on it|first,? i'?ll|to (?:find|answer) (?:this|that),? i'?ll)\b/i

/**
 * An agent's reply that is only a plan or a progress note, not a result: "Okay, I'll search for Black Friday deals
 * on both and get back to you." Agent modes (Claude Duet, ChatGPT's agent) post one, go quiet while they browse,
 * and only then write the answer, so Watson keeps waiting instead of reporting it. A question is never interim
 * (the user has to answer it), nor is anything with results in it (prices, percentages, links, a list).
 */
export function looksInterim(text: string): boolean {
  const plain = plainText(text)
  if (!plain || plain.length > 420) return false
  if (/\?\s*["”’)]?$/.test(plain)) return false
  if (/[$€£]\s?\d|\d\s?%|https?:\/\/|^\s*(?:[-*•]|\d+[.)])\s+\S/m.test(text)) return false
  const parts = sentences(plain)
  return parts.length > 0 && parts.every((x) => !carriesResult(x) && (PLAN.test(x.trim()) || isFiller(x)))
}

/** The answer talks about something to look at (a chart, a screenshot, a picture): worth showing its window. */
export function mentionsVisual(text: string): boolean {
  return /\b(chart|graph|diagram|screenshot|illustration|mock-?ups?|plot|visuali[sz]ation)\b/i.test(text) || /\b(here(?:'s| is| are)|see|below is|i (?:made|created|generated|drew)|attached)\b[^.]{0,30}\b(image|picture|photo|map)s?\b/i.test(text)
}
