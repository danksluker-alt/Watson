import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pickGrokModel } from '../src/shared/agentApi.ts'

test('the newest full Grok chat model', () => {
  assert.equal(pickGrokModel(['grok-3', 'grok-4-0709', 'grok-4-fast-reasoning', 'grok-2-image-1212', 'grok-3-mini']), 'grok-4-0709')
  assert.equal(pickGrokModel(['grok-4', 'grok-5-mini', 'grok-5']), 'grok-5')
  assert.equal(pickGrokModel(['grok-code-fast-1', 'grok-4.1-fast', 'grok-4.1']), 'grok-4.1')
  assert.equal(pickGrokModel([]), 'grok-4')
})
