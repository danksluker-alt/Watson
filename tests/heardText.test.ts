import { test } from 'node:test'
import assert from 'node:assert/strict'
import { emptyHeard, mergeHeard, startedOver, heardText } from '../src/shared/heardText.ts'

const feed = (parts: string[]) => {
  let s = emptyHeard()
  let full = ''
  for (const p of parts) {
    const r = mergeHeard(s, p)
    s = r
    full = r.full
  }
  return { s, full }
}

test('a long request keeps every sentence when the recognizer starts over after a pause', () => {
  const { full } = feed([
    'I want you to',
    'I want you to find scriptures about faith',
    'I want you to find scriptures about faith.',
    // pause: the recognizer begins again with only the new words
    'And then',
    'And then paste them into a new note',
    'And then paste them into a new note in Apple Notes.',
  ])
  assert.equal(full, 'I want you to find scriptures about faith. And then paste them into a new note in Apple Notes.')
})

test('several pauses keep stacking', () => {
  const { full } = feed(['Find verses on hope', 'Find verses on hope.', 'Also charity', 'Also charity.', 'Put them in a note'])
  assert.equal(full, 'Find verses on hope. Also charity. Put them in a note')
})

test('revisions are not mistaken for a new start', () => {
  assert.equal(startedOver('to find scriptures', 'Find scriptures'), false)
  assert.equal(startedOver('Find scripture', 'Find scriptures about'), false)
  assert.equal(startedOver('find the scriptures on faith', 'Find the scriptures on faith and hope'), false)
  const { full } = feed(['Find', 'Fine the', 'Find the verses', 'Find the verses about prayer'])
  assert.equal(full, 'Find the verses about prayer')
})

test('a short new word after a long sentence starts a segment', () => {
  assert.equal(startedOver('Please look up scriptures about forgiveness for me', 'Thanks'), true)
})

test('text the helper already joined is taken whole (no doubling)', () => {
  let s = mergeHeard(emptyHeard(), 'Find verses on hope.')
  s = mergeHeard(s, 'Also charity')
  assert.equal(s.full, 'Find verses on hope. Also charity')
  const final = mergeHeard(s, 'Find verses on hope. Also charity and love.')
  assert.equal(final.full, 'Find verses on hope. Also charity and love.')
  assert.equal(heardText(final), 'Find verses on hope. Also charity and love.')
})

test('a rewritten "Hey Watson" is never the request', async () => {
  const { withoutWake } = await import('../src/shared/heardText.ts')
  assert.equal(withoutWake("He wasn't"), '')
  assert.equal(withoutWake("He wasn't what time is it"), 'What time is it')
  assert.equal(withoutWake('Hey Watson, set a timer'), 'Set a timer')
  assert.equal(withoutWake('hello watson.'), '')
  assert.equal(withoutWake("What's on my calendar"), "What's on my calendar")
  assert.equal(withoutWake('Have you seen it'), 'Have you seen it')
})
