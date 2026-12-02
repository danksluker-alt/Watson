import assert from 'node:assert/strict'
import { test } from 'node:test'
import { characterOf, characterPace, characterVoice, CHARACTERS } from '../src/shared/voiceCharacters.ts'
import { NEURAL_VOICES } from '../src/shared/neuralVoices.ts'

test('each character speaks with a voice Watson has, in the chosen gender', () => {
  const ids = new Set(NEURAL_VOICES.map((v) => v.id))
  for (const c of Object.values(CHARACTERS)) if (c.voice) assert.ok(ids.has(c.voice.male) && ids.has(c.voice.female), c.name)
  assert.equal(characterVoice('sparky', 'female', ''), 'af_bella')
  assert.equal(characterVoice('terminal', 'male', ''), 'am_fenrir')
  assert.equal(characterVoice('terminal', 'any', ''), 'am_fenrir')
  // Watson keeps the user's own pick.
  assert.equal(characterVoice('watson', 'male', 'bm_george'), 'bm_george')
  assert.equal(characterVoice(undefined, 'female', ''), 'af_heart')
})

test('unknown characters fall back to Watson; pace multiplies', () => {
  assert.equal(characterOf('pirate'), 'watson')
  assert.equal(characterPace('whisper'), 0.88)
  assert.equal(characterPace('nope'), 1)
})

test('the manner line carries the character; a reset brings Watson back', async () => {
  const { personalityLine, personalityPatch } = await import('../src/main/personality.ts')
  const base = { personality: 'butler', customPersonality: '', address: 'sir', userName: '' } as const
  assert.match(personalityLine({ ...base, voiceCharacter: 'terminal' }), /retro ship’s computer/)
  assert.ok(!/Voice character/.test(personalityLine({ ...base, voiceCharacter: 'watson' })))
  assert.deepEqual(personalityPatch({ character: 'sparky' }), { voiceCharacter: 'sparky' })
  assert.equal(personalityPatch({ reset: true }).voiceCharacter, 'watson')
  assert.deepEqual(personalityPatch({ character: 'pirate' }), {})
})
