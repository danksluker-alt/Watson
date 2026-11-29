// Text handling for the Kokoro voice: cutting text into pieces the model can say, the text
// clean-up before phonemes, and phonemes → token ids. Pure functions (no model, no I/O).
// The normalization and phoneme fixes follow kokoro-js (Apache-2.0, github.com/hexgrad/kokoro).

/** Kokoro takes at most 512 tokens (two of them padding). Pieces stay well under that. */
export const MAX_CHARS = 220

/**
 * Splits text into pieces for the voice: whole sentences, and long sentences at commas,
 * semicolons or dashes (then at spaces), so no piece is longer than `max` characters.
 * The first piece is what decides how soon Watson starts talking.
 */
export function chunkForTts(text: string, max = MAX_CHARS): string[] {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return []
  const sentences = clean.match(/[^.!?…]+(?:[.!?…]+["”’)]*|$)\s*/g) ?? [clean]
  const out: string[] = []
  for (const raw of sentences) {
    const s = raw.trim()
    if (!s) continue
    if (s.length <= max) {
      out.push(s)
      continue
    }
    // Long sentence: break after a comma/semicolon/colon/dash, else at the last space.
    let rest = s
    while (rest.length > max) {
      const window = rest.slice(0, max + 1)
      let cut = Math.max(window.lastIndexOf(', '), window.lastIndexOf('; '), window.lastIndexOf(': '), window.lastIndexOf(' — '), window.lastIndexOf(' - '))
      if (cut < max / 3) cut = window.lastIndexOf(' ')
      if (cut <= 0) cut = max
      out.push(rest.slice(0, cut + 1).trim())
      rest = rest.slice(cut + 1).trim()
    }
    if (rest) out.push(rest)
  }
  return out.filter((p) => /[\p{L}\p{N}]/u.test(p))
}

function splitNum(m: string): string {
  if (m.includes('.')) return m
  if (m.includes(':')) {
    const [h, min] = m.split(':').map(Number)
    if (min === 0) return `${h} o'clock`
    return min < 10 ? `${h} oh ${min}` : `${h} ${min}`
  }
  const year = parseInt(m.slice(0, 4), 10)
  if (year < 1100 || year % 1000 < 10) return m
  const left = m.slice(0, 2)
  const right = parseInt(m.slice(2, 4), 10)
  const s = m.endsWith('s') ? 's' : ''
  if (year % 1000 >= 100 && year % 1000 <= 999) {
    if (right === 0) return `${left} hundred${s}`
    if (right < 10) return `${left} oh ${right}${s}`
  }
  return `${left} ${right}${s}`
}

function flipMoney(m: string): string {
  const bill = m[0] === '$' ? 'dollar' : 'pound'
  const amount = m.slice(1)
  if (isNaN(Number(amount))) return `${amount} ${bill}s`
  if (!m.includes('.')) return `${amount} ${bill}${amount === '1' ? '' : 's'}`
  const [b, c] = amount.split('.')
  const d = parseInt(c.padEnd(2, '0'), 10)
  const coins = m[0] === '$' ? (d === 1 ? 'cent' : 'cents') : d === 1 ? 'penny' : 'pence'
  return `${b} ${bill}${b === '1' ? '' : 's'} and ${d} ${coins}`
}

function pointNum(m: string): string {
  const [a, b] = m.split('.')
  return `${a} point ${b.split('').join(' ')}`
}

/** Spells out times, years, money and decimals and tidies quotes, as Kokoro was trained on. */
export function normalizeText(text: string): string {
  return text
    .replace(/[‘’]/g, "'")
    .replace(/«/g, '“')
    .replace(/»/g, '”')
    .replace(/[“”]/g, '"')
    .replace(/\(/g, '«')
    .replace(/\)/g, '»')
    .replace(/[^\S \n]/g, ' ')
    .replace(/  +/g, ' ')
    .replace(/(?<=\n) +(?=\n)/g, '')
    .replace(/\bD[Rr]\.(?= [A-Z])/g, 'Doctor')
    .replace(/\b(?:Mr\.|MR\.(?= [A-Z]))/g, 'Mister')
    .replace(/\b(?:Ms\.|MS\.(?= [A-Z]))/g, 'Miss')
    .replace(/\b(?:Mrs\.|MRS\.(?= [A-Z]))/g, 'Mrs')
    .replace(/\betc\.(?! [A-Z])/gi, 'etc')
    .replace(/\b(y)eah?\b/gi, "$1e'a")
    .replace(/\d*\.\d+|\b\d{4}s?\b|(?<!:)\b(?:[1-9]|1[0-2]):[0-5]\d\b(?!:)/g, splitNum)
    .replace(/(?<=\d),(?=\d)/g, '')
    .replace(/[$£]\d+(?:\.\d+)?(?: hundred| thousand| (?:[bm]|tr)illion)*\b|[$£]\d+\.\d\d?\b/gi, flipMoney)
    .replace(/\d*\.\d+/g, pointNum)
    .replace(/(?<=\d)-(?=\d)/g, ' to ')
    .replace(/(?<=\d)S/g, ' S')
    .replace(/(?<=[BCDFGHJ-NP-TV-Z])'?s\b/g, "'S")
    .replace(/(?<=X')S\b/g, 's')
    .replace(/(?:[A-Za-z]\.){2,} [a-z]/g, (m) => m.replace(/\./g, '-'))
    .replace(/(?<=[A-Z])\.(?=[A-Z])/gi, '-')
    .trim()
}

const PUNCT = ';:,.!?¡¿—…"«»“”(){}[]'
const PUNCT_RE = new RegExp(`(\\s*[${PUNCT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}]+\\s*)+`, 'g')

/** Text and punctuation runs, in order: only the text goes to the phonemizer, punctuation is kept as is. */
export function splitPunctuation(text: string): { punct: boolean; text: string }[] {
  const out: { punct: boolean; text: string }[] = []
  let last = 0
  for (const m of text.matchAll(PUNCT_RE)) {
    if (last < m.index) out.push({ punct: false, text: text.slice(last, m.index) })
    if (m[0].length > 0) out.push({ punct: true, text: m[0] })
    last = m.index + m[0].length
  }
  if (last < text.length) out.push({ punct: false, text: text.slice(last) })
  return out
}

/** espeak's phonemes → the symbols Kokoro knows. `american`: US English. */
export function fixPhonemes(ph: string, american: boolean): string {
  let out = ph
    .replace(/kəkˈoːɹoʊ/g, 'kˈoʊkəɹoʊ')
    .replace(/kəkˈɔːɹəʊ/g, 'kˈəʊkəɹəʊ')
    .replace(/ʲ/g, 'j')
    .replace(/r/g, 'ɹ')
    .replace(/x/g, 'k')
    .replace(/ɬ/g, 'l')
    .replace(/(?<=[a-zɹː])(?=hˈʌndɹɪd)/g, ' ')
    .replace(/ z(?=[;:,.!?¡¿—…"«»“” ]|$)/g, 'z')
  if (american) out = out.replace(/(?<=nˈaɪn)ti(?!ː)/g, 'di')
  return out.trim()
}

/** Phonemes → token ids, padded with 0 on both ends; unknown symbols are dropped, at most 510 kept. */
export function tokenize(phonemes: string, vocab: Record<string, number>): number[] {
  const ids: number[] = []
  for (const ch of phonemes) {
    const id = vocab[ch]
    if (id !== undefined && ch !== '$') ids.push(id)
    if (ids.length >= 510) break
  }
  return [0, ...ids, 0]
}

/** Where a voice's style vector for `tokenCount` tokens (padding included) starts in its .bin (in floats). */
export function styleOffset(tokenCount: number): number {
  return 256 * Math.min(Math.max(tokenCount - 2, 0), 509)
}

/** Float samples (−1…1) → 16-bit little-endian PCM, which is what the helper plays. */
export function toPcm16(samples: Float32Array): Buffer {
  const out = Buffer.alloc(samples.length * 2)
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]))
    out.writeInt16LE(Math.round(v * 32767), i * 2)
  }
  return out
}
