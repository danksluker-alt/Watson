// Watson hearing itself. The mic can pick up Watson's own voice: always when echo cancellation is
// off (the plain-mic fallback), and possibly even with it on (the voice plays on its own audio engine,
// which voice processing may not use as its echo reference). Words heard while Watson talks, or just
// after, are compared with what it said; only clearly new words count as the user. Pure functions,
// so they can be tested without a microphone.

/** Words that carry little meaning (and are easily misheard): they never decide anything. */
const FILLER = new Set(
  'a an and are as at be but by do for from had has have he her his i if in is it its me my no not of oh ok okay on or so that the then there they this to uh um up was we were what which who will with yes you your yeah hmm ah er mm'.split(
    ' ',
  ),
)

/** Short words that, said over Watson, mean "stop" even on their own. */
const STOP_WORDS = new Set(['stop', 'wait', 'watson', 'hold', 'pause', 'quiet', 'enough', 'cancel', 'shush', 'hush', 'nevermind', 'never'])

/** Lowercase words, letters and digits only (apostrophes dropped: "it's" → "its"). */
export function echoWords(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[’']/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
}

/** Edit distance, capped (small words only). */
function distance(a: string, b: string, cap = 3): number {
  if (Math.abs(a.length - b.length) > cap) return cap + 1
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    let best = i
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      best = Math.min(best, cur[j])
    }
    if (best > cap) return cap + 1
    prev = cur
  }
  return prev[b.length]
}

const stem = (w: string) => w.replace(/(ing|ed|es|s|ly)$/, '')

/** The same word, allowing for how the recognizer mishears speech ("résumé" / "resume", "stocks" / "stock"). */
export function sameWord(a: string, b: string): boolean {
  if (a === b) return true
  const x = a.normalize('NFD').replace(/\p{M}/gu, '')
  const y = b.normalize('NFD').replace(/\p{M}/gu, '')
  if (x === y) return true
  if (x.length >= 4 && y.length >= 4 && stem(x) === stem(y)) return true
  const short = Math.min(x.length, y.length)
  if (short < 4) return false
  return distance(x, y, 2) <= (short >= 7 ? 2 : 1)
}

/** Heard words (fillers left out), each marked: true when Watson said it (or something close). */
export function markEcho(heard: string, spoken: string[]): { word: string; echo: boolean }[] {
  const said = new Set(spoken.flatMap(echoWords))
  const list = [...said]
  return echoWords(heard)
    .filter((w) => !FILLER.has(w))
    .map((word) => ({ word, echo: said.has(word) || list.some((s) => sameWord(word, s)) }))
}

/** Heard words Watson didn't say (fillers left out). */
export function novelWords(heard: string, spoken: string[]): string[] {
  return markEcho(heard, spoken)
    .filter((m) => !m.echo)
    .map((m) => m.word)
}

/**
 * Mostly Watson's own words: what was heard has fewer than two meaningful words Watson didn't say,
 * or they're a small share of it (the recognizer garbles a word or two of an echo).
 */
export function isEcho(heard: string, spoken: string[]): boolean {
  const marks = markEcho(heard, spoken)
  if (!marks.length) {
    // Only small words ("yes, do it"): echo only if it's a run of three or more that Watson said.
    const ws = echoWords(heard)
    const said = new Set(spoken.flatMap(echoWords))
    return ws.length >= 3 && ws.every((w) => said.has(w))
  }
  const novel = marks.filter((m) => !m.echo).length
  if (novel === 0) return true
  if (novel === 1) return !STOP_WORDS.has(marks.find((m) => !m.echo)!.word) || marks.length > 3
  return novel / marks.length < 0.34 && novel < 4
}

/**
 * What the user said once Watson's words at the start are taken away: "Sir, I can manage your
 * calendar. What about tomorrow?" (the first half heard from the speakers) → "What about tomorrow?".
 * Leading echo is dropped, allowing one misheard word inside it, but never more than `maxStrip` words
 * (how much was heard while Watson's voice could reach the mic: later words are the user's even when
 * they repeat Watson's, as in "Check my mail" after "Shall I check your mail?"). '' when nothing is left.
 */
export function stripEcho(heard: string, spoken: string[], maxStrip = Infinity): string {
  const tokens = heard.trim().split(/\s+/).filter(Boolean)
  if (!tokens.length || !spoken.length || maxStrip <= 0) return heard.trim()
  const said = spoken.flatMap(echoWords)
  const saidSet = new Set(said)
  const echoTok = (t: string) => {
    const ws = echoWords(t)
    if (!ws.length) return true // punctuation on its own
    return ws.every((w) => FILLER.has(w) || saidSet.has(w) || said.some((s) => sameWord(w, s)))
  }
  let cut = 0
  let slack = 1
  for (let i = 0; i < Math.min(tokens.length, maxStrip); i++) {
    if (echoTok(tokens[i])) {
      // Small words ("what", "the") move the cut only when more of Watson's words follow them.
      if (echoWords(tokens[i]).some((w) => !FILLER.has(w))) cut = i + 1
      continue
    }
    // One misheard word inside the echo is forgiven if the echo goes on right after it.
    if (slack > 0 && i + 1 < tokens.length && echoTok(tokens[i + 1]) && echoWords(tokens[i + 1]).some((w) => !FILLER.has(w))) {
      slack--
      continue
    }
    break
  }
  const rest = tokens.slice(cut).join(' ').replace(/^[,.;:!?\s]+/, '')
  // Only fillers left ("okay"): nothing the user said.
  return echoWords(rest).some((w) => !FILLER.has(w)) ? rest : ''
}

export type BargeIn = {
  /** All the words heard in this listen so far. */
  heard: string
  /** What Watson said lately (and what's queued to say). */
  spoken: string[]
  /** Echo cancellation is on for the mic (false or unknown: Watson's voice reaches the mic as is). */
  echoCancel: boolean
  /** Milliseconds since the sentence being spoken started. */
  sinceSentence: number
  /** The helper heard a voice louder than Watson's own playback (undefined: it doesn't say). */
  voice?: boolean
}

/** Words to judge: the newest ones only (a long echo slowly piles up misheard words). */
const TAIL = 8

/**
 * Whether words heard while Watson talks are the user talking over it. Without echo cancellation
 * only the hotkey or a click interrupts (the mic hears Watson as clearly as the user). With it: not
 * in the first 600 ms of a sentence, only with a voice above the playback level, and only for new
 * words: two or more of the latest ones that Watson didn't say, making up at least half of them
 * (or one clear "stop"/"wait").
 */
export function bargeIn(b: BargeIn): boolean {
  if (!b.echoCancel) return false
  if (b.sinceSentence < 600) return false
  if (b.voice === false) return false
  const marks = markEcho(b.heard, b.spoken).slice(-TAIL)
  const novel = marks.filter((m) => !m.echo)
  if (novel.length === 1 && marks.length <= 2 && STOP_WORDS.has(novel[0].word)) return true
  return novel.length >= 2 && novel.length / marks.length >= 0.5
}
