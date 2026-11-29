import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chunkForTts, fixPhonemes, MAX_CHARS, normalizeText, splitPunctuation, styleOffset, toPcm16, tokenize } from '../src/main/tts/kokoroText.ts'
import { NEURAL_VOICES, neuralSpeaks, pickNeuralVoice } from '../src/shared/neuralVoices.ts'

test('text is cut into sentences, long ones at commas, none too long', () => {
  assert.deepEqual(chunkForTts('Hi there. How are you? Fine!'), ['Hi there.', 'How are you?', 'Fine!'])
  assert.deepEqual(chunkForTts('  '), [])
  assert.deepEqual(chunkForTts('...'), [])
  assert.deepEqual(chunkForTts('No end mark'), ['No end mark'])
  const long = 'First part of a very long sentence that keeps going, '.repeat(8) + 'and it ends here.'
  const pieces = chunkForTts(long)
  assert.ok(pieces.length > 1)
  for (const p of pieces) assert.ok(p.length <= MAX_CHARS, `piece too long: ${p.length}`)
  assert.ok(pieces[0].endsWith(','), 'cut at a comma')
  assert.equal(pieces.join(' ').replace(/\s+/g, ' '), long.replace(/\s+/g, ' ').trim())
  // No commas at all: cut at spaces, never mid-word.
  const words = Array.from({ length: 80 }, (_, i) => `word${i}`).join(' ')
  for (const p of chunkForTts(words)) assert.match(p, /^word\d+( word\d+)*$/)
})

test('numbers, times and money are spelled out like Kokoro expects', () => {
  assert.equal(normalizeText('Meet at 3:05'), 'Meet at 3 oh 5')
  assert.equal(normalizeText('Meet at 10:00'), "Meet at 10 o'clock")
  assert.equal(normalizeText('It costs $5.50'), 'It costs 5 dollars and 50 cents')
  assert.equal(normalizeText('Born in 1984'), 'Born in 19 84')
  assert.equal(normalizeText('Pi is 3.14'), 'Pi is 3 point 1 4')
  assert.equal(normalizeText('Dr. Smith said “yes”'), 'Doctor Smith said "yes"')
})

test('punctuation is kept apart from the words that get phonemes', () => {
  assert.deepEqual(splitPunctuation('Hi, there.'), [
    { punct: false, text: 'Hi' },
    { punct: true, text: ', ' },
    { punct: false, text: 'there' },
    { punct: true, text: '.' },
  ])
})

test('phonemes become token ids padded with 0; unknown symbols dropped', () => {
  const vocab = { $: 0, h: 50, a: 43, ɪ: 102, ' ': 16 }
  assert.deepEqual(tokenize('haɪ', vocab), [0, 50, 43, 102, 0])
  assert.deepEqual(tokenize('h?a', vocab), [0, 50, 43, 0])
  assert.equal(tokenize('a'.repeat(900), vocab).length, 512)
  assert.equal(styleOffset(5), 256 * 3)
  assert.equal(styleOffset(1), 0)
  assert.equal(styleOffset(9999), 256 * 509)
  assert.equal(fixPhonemes('ɹʲx', true), 'ɹjk')
})

test('float samples become 16-bit PCM, clipped', () => {
  const pcm = toPcm16(new Float32Array([0, 1, -1, 2]))
  assert.deepEqual([pcm.readInt16LE(0), pcm.readInt16LE(2), pcm.readInt16LE(4), pcm.readInt16LE(6)], [0, 32767, -32767, 32767])
})

test('the natural voice follows the gender setting, male by default', () => {
  assert.equal(pickNeuralVoice('male', ''), 'am_michael')
  assert.equal(pickNeuralVoice('any', ''), 'am_michael')
  assert.equal(pickNeuralVoice('female', ''), 'af_heart')
  assert.equal(pickNeuralVoice('male', '', 'en-GB'), 'bm_george')
  // A chosen voice is kept when it fits, replaced when the gender changed.
  assert.equal(pickNeuralVoice('male', 'am_fenrir'), 'am_fenrir')
  assert.equal(pickNeuralVoice('female', 'am_fenrir'), 'af_heart')
  assert.equal(pickNeuralVoice('any', 'af_bella'), 'af_bella')
  assert.equal(pickNeuralVoice('male', 'nope'), 'am_michael')
  for (const v of NEURAL_VOICES) assert.match(v.id, /^[ab][fm]_[a-z]+$/)
  assert.ok(neuralSpeaks('en-US') && neuralSpeaks('en-GB') && !neuralSpeaks('es-MX'))
})
