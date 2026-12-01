import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CONVERSATION_QUIET_MS, freshHistory } from '../src/shared/conversation.ts'

test('the conversation is kept while recent and forgotten after a quiet spell', () => {
  const h = ['a', 'b']
  const t = 1_000_000_000
  assert.deepEqual(freshHistory(h, t, t + 60_000), h)
  assert.deepEqual(freshHistory(h, t, t + CONVERSATION_QUIET_MS), h)
  assert.deepEqual(freshHistory(h, t, t + CONVERSATION_QUIET_MS + 1), [])
  assert.deepEqual(freshHistory([], t, t + 99 * CONVERSATION_QUIET_MS), [])
})
