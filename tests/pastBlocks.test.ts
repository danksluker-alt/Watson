import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pastBlocks } from '../src/shared/waiting.ts'
import type { Block } from '../src/shared/types.ts'

const pick = { type: 'choices', data: { question: 'Which chat?', options: [{ title: 'A' }], pickChat: 'j1' } } as unknown as Block
const text = { type: 'text', data: { text: 'hi' } } as unknown as Block

test('an old waiting card is left out of history; plain blocks stay', () => {
  assert.deepEqual(pastBlocks([text, pick], undefined), [text])
})

test('the same card still waiting on screen stays (it can still be answered)', () => {
  assert.deepEqual(pastBlocks([text, pick], [JSON.parse(JSON.stringify(pick))]), [text, pick])
})

test('nothing in, nothing out', () => {
  assert.deepEqual(pastBlocks(undefined, undefined), [])
})
