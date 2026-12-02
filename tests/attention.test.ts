import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Attention } from '../src/main/attention.ts'

test('pushFirst puts what the user clicked ahead of everything waiting', () => {
  const a = new Attention(() => 0)
  a.push('an answer', null, 'answer')
  a.pushFirst('the news you clicked', null, 'turn')
  assert.equal(a.takeFirst()?.spoken, 'the news you clicked')
  assert.equal(a.takeFirst()?.spoken, 'an answer')
})
