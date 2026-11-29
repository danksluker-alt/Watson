// Kokoro-82M's English voices that sound good enough to offer (grades from the model's
// VOICES.md; the D and F ones are left out). Watson's natural voice runs on this Mac.

export type NeuralVoice = { id: string; name: string; gender: 'male' | 'female'; accent: 'US' | 'UK'; grade: string }

export const NEURAL_VOICES: NeuralVoice[] = [
  { id: 'af_heart', name: 'Heart', gender: 'female', accent: 'US', grade: 'A' },
  { id: 'af_bella', name: 'Bella', gender: 'female', accent: 'US', grade: 'A-' },
  { id: 'af_nicole', name: 'Nicole', gender: 'female', accent: 'US', grade: 'B-' },
  { id: 'af_aoede', name: 'Aoede', gender: 'female', accent: 'US', grade: 'C+' },
  { id: 'af_kore', name: 'Kore', gender: 'female', accent: 'US', grade: 'C+' },
  { id: 'af_sarah', name: 'Sarah', gender: 'female', accent: 'US', grade: 'C+' },
  { id: 'am_michael', name: 'Michael', gender: 'male', accent: 'US', grade: 'C+' },
  { id: 'am_fenrir', name: 'Fenrir', gender: 'male', accent: 'US', grade: 'C+' },
  { id: 'am_puck', name: 'Puck', gender: 'male', accent: 'US', grade: 'C+' },
  { id: 'bf_emma', name: 'Emma', gender: 'female', accent: 'UK', grade: 'B-' },
  { id: 'bf_isabella', name: 'Isabella', gender: 'female', accent: 'UK', grade: 'C' },
  { id: 'bm_george', name: 'George', gender: 'male', accent: 'UK', grade: 'C' },
  { id: 'bm_fable', name: 'Fable', gender: 'male', accent: 'UK', grade: 'C' },
]

/** Best first: the default voice for each gender and accent. */
const DEFAULTS: Record<'US' | 'UK', Record<'male' | 'female', string>> = {
  US: { female: 'af_heart', male: 'am_michael' },
  UK: { female: 'bf_emma', male: 'bm_george' },
}

/** Kokoro only speaks English (here): other languages keep the Apple voice. */
export function neuralSpeaks(locale: string): boolean {
  return /^en\b/i.test(locale)
}

/**
 * The Kokoro voice to use: the chosen one if it exists and fits the gender setting,
 * otherwise the best voice of that gender (British for en-GB, else American). Watson's own voice is
 * male, so "any" gets the male voice too (Michael: the most natural of Kokoro's male voices).
 */
export function pickNeuralVoice(gender: 'male' | 'female' | 'any', chosen: string, locale = 'en-US'): string {
  const voice = NEURAL_VOICES.find((v) => v.id === chosen)
  if (voice && (gender === 'any' || voice.gender === gender)) return voice.id
  const accent = /^en-GB/i.test(locale) ? 'UK' : 'US'
  return DEFAULTS[accent][gender === 'any' ? 'male' : gender]
}
