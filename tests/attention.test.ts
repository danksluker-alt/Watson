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

test('a card put away in the pill holds everything back except a timer', () => {
  const a = new Attention(() => 1_000_000)
  const held = { busy: false, conversing: true, held: true }
  assert.equal(a.allowed('answer', held), false)
  assert.equal(a.allowed('turn', held), false)
  assert.equal(a.allowed('urgent', held), true)
})
