// Watson's voice characters (Settings → Voice → Character): the same Watson, spoken by a different character. Each picks
// its own natural voice (male or female, following the voice setting), a pace, and one line of manner for the model.
// Pure, unit-tested.
import { pickNeuralVoice } from './neuralVoices.ts'

export type VoiceCharacter = 'watson' | 'sparky' | 'terminal' | 'whisper'

/** `voices`: the character's voices, best first; the first one not already Watson's or another character's is used. */
type Character = { name: string; sub: string; voices?: { male: string[]; female: string[] }; pace: number; manner: string; sample: string }

export const CHARACTERS: Record<VoiceCharacter, Character> = {
  watson: { name: 'Watson', sub: 'The butler', pace: 1, manner: '', sample: 'Good evening. Your three o’clock moved to four.' },
  sparky: {
    name: 'Sparky',
    sub: 'Bright helper',
    voices: { male: ['am_puck', 'bm_george', 'am_fenrir'], female: ['af_bella', 'af_heart', 'af_sarah'] },
    pace: 1.08,
    manner: 'Voice character: Sparky, bright, upbeat and quick, a cheerful young helper; light, never silly or longer.',
    sample: 'Done! I sent it to Claude. Want me to read the answer?',
  },
  terminal: {
    name: 'Terminal',
    sub: 'Retro computer',
    voices: { male: ['am_fenrir', 'bm_george', 'am_michael'], female: ['af_kore', 'bf_emma', 'af_aoede'] },
    pace: 0.93,
    manner: 'Voice character: a calm retro ship’s computer, even, precise and matter-of-fact; short declarative sentences, no exclamations.',
    sample: 'Request received. Three events today. Next: team sync at nine.',
  },
  whisper: {
    name: 'Whisper',
    sub: 'Late night',
    voices: { male: ['am_michael', 'bm_fable', 'am_fenrir'], female: ['af_nicole', 'af_sarah', 'bf_isabella'] },
    pace: 0.88,
    manner: 'Voice character: a soft late-night voice, quiet and gentle, the fewest words that answer.',
    sample: 'It’s late. I’ll keep this short: nothing urgent tonight.',
  },
}

export const characterOf = (c: string | undefined): VoiceCharacter => (c && c in CHARACTERS ? (c as VoiceCharacter) : 'watson')

/**
 * The natural voice to speak with. Watson speaks in the user's own pick; every other character gets a voice of its own
 * that is never Watson's or another character's (so picking a character always sounds different).
 */
export function characterVoice(character: string | undefined, gender: 'male' | 'female' | 'any', chosen: string, locale = 'en-US'): string {
  const own = pickNeuralVoice(gender, chosen, locale)
  const want = characterOf(character)
  if (want === 'watson') return own
  const g = gender === 'female' ? 'female' : 'male'
  const used = new Set([own])
  for (const k of Object.keys(CHARACTERS) as VoiceCharacter[]) {
    const list = CHARACTERS[k].voices?.[g]
    if (!list) continue
    const v = list.find((x) => !used.has(x)) ?? list[0]
    if (k === want) return v
    used.add(v)
  }
  return own
}

/** How much faster or slower the character speaks (multiplies the user's own speed). */
export const characterPace = (character: string | undefined) => CHARACTERS[characterOf(character)].pace
