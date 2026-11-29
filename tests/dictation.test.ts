import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyDictation, emptyDictation, graphemes, parseUtterance, type DictationState } from '../src/shared/dictation.ts'

/** Plays utterances against a fake text field, the way the helper would apply each edit. */
function play(...utterances: string[]): { text: string; state: DictationState } {
  let text = ''
  let state = emptyDictation()
  for (const u of utterances) {
    const r = applyDictation(state, u)
    state = r.state
    const chars = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)].map((s) => s.segment)
    text = chars.slice(0, Math.max(0, chars.length - r.edit.deleteCount)).join('') + r.edit.text
  }
  return { text, state }
}

test('words are typed with spaces, the first one capitalized', () => {
  assert.equal(play('hello there').text, 'Hello there')
  assert.equal(play('hello there', 'how are you').text, 'Hello there how are you')
})

test('spoken punctuation attaches to the word before it', () => {
  assert.equal(play('hello comma how are you question mark').text, 'Hello, how are you?')
  assert.equal(play('it works period it really works exclamation point').text, 'It works. It really works!')
  assert.equal(play('note colon buy milk semicolon eggs full stop').text, 'Note: buy milk; eggs.')
})

test('a command said on its own applies to what came before', () => {
  assert.equal(play('hello there', 'comma', 'friend').text, 'Hello there, friend')
  assert.equal(play('done', 'period', 'next one').text, 'Done. Next one')
})

test('new line and new paragraph start a capitalized line with no leading space', () => {
  assert.equal(play('first line new line second line').text, 'First line\nSecond line')
  assert.equal(play('intro', 'new paragraph', 'body text').text, 'Intro\n\nBody text')
})

test('scratch that removes the last dictated phrase, and only that', () => {
  assert.equal(play('keep this', 'drop this', 'scratch that').text, 'Keep this')
  assert.equal(play('keep this', 'drop this', 'scratch that', 'and this').text, 'Keep this and this')
  assert.equal(play('one', 'two', 'scratch that', 'scratch that').text, '')
  assert.equal(play('scratch that').text, '')
  // Within one utterance: the words before it are removed.
  assert.equal(play('keep', 'oops wrong words scratch that right words').text, 'Keep right words')
})

test('scratch that removes the right number of characters', () => {
  const first = applyDictation(emptyDictation(), 'café olé 👍🏽')
  const second = applyDictation(first.state, 'scratch that')
  assert.equal(second.edit.deleteCount, graphemes(first.edit.text))
  assert.equal(second.edit.text, '')
  assert.equal(graphemes('👍🏽'), 1)
})

test('capitalize that and all caps that change the last phrase in place', () => {
  assert.equal(play('meet at', 'the grand hotel', 'capitalize that').text, 'Meet at The Grand Hotel')
  assert.equal(play('this is', 'urgent', 'all caps that').text, 'This is URGENT')
  const r = applyDictation(play('this is', 'urgent').state, 'all caps that')
  assert.deepEqual(r.edit, { deleteCount: ' urgent'.length, text: ' URGENT' })
})

test('the recognizer’s own punctuation and capitals are kept; commands match without them', () => {
  assert.equal(play('Hello, world.', 'Scratch that.').text, '')
  assert.equal(play('Hello world.', 'This is fine').text, 'Hello world. This is fine')
  assert.deepEqual(parseUtterance('Comma.'), [{ kind: 'piece', piece: { kind: 'mark', text: ',' } }])
})

test('each utterance is one edit: only the end of the text changes', () => {
  const a = applyDictation(emptyDictation(), 'hello')
  assert.deepEqual(a.edit, { deleteCount: 0, text: 'Hello' })
  const b = applyDictation(a.state, 'world')
  assert.deepEqual(b.edit, { deleteCount: 0, text: ' world' })
})
