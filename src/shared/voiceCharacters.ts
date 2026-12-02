// Watson's voice characters (Settings → Voice → Character): the same Watson, spoken by a different character. Each picks
// its own natural voice (male or female, following the voice setting), a pace, and one line of manner for the model.
// Pure, unit-tested.
import { pickNeuralVoice } from './neuralVoices.ts'

export type VoiceCharacter = 'watson' | 'sparky' | 'terminal' | 'whisper'

type Character = { name: string; sub: string; voice?: { male: string; female: string }; pace: number; manner: string; sample: string }

export const CHARACTERS: Record<VoiceCharacter, Character> = {
  watson: { name: 'Watson', sub: 'The butler', pace: 1, manner: '', sample: 'Good evening. Your three o’clock moved to four.' },
  sparky: {
    name: 'Sparky',
    sub: 'Bright helper',
    voice: { male: 'am_puck', female: 'af_bella' },
    pace: 1.08,
    manner: 'Voice character: Sparky, bright, upbeat and quick, a cheerful young helper; light, never silly or longer.',
    sample: 'Done! I sent it to Claude. Want me to read the answer?',
  },
  terminal: {
    name: 'Terminal',
    sub: 'Retro computer',
    voice: { male: 'am_fenrir', female: 'af_kore' },
    pace: 0.93,
    manner: 'Voice character: a calm retro ship’s computer, even, precise and matter-of-fact; short declarative sentences, no exclamations.',
    sample: 'Request received. Three events today. Next: team sync at nine.',
  },
  whisper: {
    name: 'Whisper',
    sub: 'Late night',
    voice: { male: 'am_michael', female: 'af_nicole' },
    pace: 0.88,
    manner: 'Voice character: a soft late-night voice, quiet and gentle, the fewest words that answer.',
    sample: 'It’s late. I’ll keep this short: nothing urgent tonight.',
  },
}

export const characterOf = (c: string | undefined): VoiceCharacter => (c && c in CHARACTERS ? (c as VoiceCharacter) : 'watson')

/** The natural voice to speak with: the character's (in the user's chosen gender), else Watson's usual pick. */
export function characterVoice(character: string | undefined, gender: 'male' | 'female' | 'any', chosen: string, locale = 'en-US'): string {
  const c = CHARACTERS[characterOf(character)]
  if (!c.voice) return pickNeuralVoice(gender, chosen, locale)
  return gender === 'female' ? c.voice.female : c.voice.male
}

/** How much faster or slower the character speaks (multiplies the user's own speed). */
export const characterPace = (character: string | undefined) => CHARACTERS[characterOf(character)].pace
