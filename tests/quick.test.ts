import assert from 'node:assert/strict'
import { test } from 'node:test'
import { calculate, formatNumber, matchAwake, matchFocus } from '../src/shared/quick.ts'

test('arithmetic said or typed', () => {
  assert.equal(calculate("What's 18% of 64?")?.value, 11.52)
  assert.equal(calculate('12 times 7')?.value, 84)
  assert.equal(calculate('what is 2 to the power of 10')?.value, 1024)
  assert.equal(calculate('square root of 144')?.value, 12)
  assert.equal(calculate('(3 + 4) * 2')?.value, 14)
  assert.equal(calculate('100 divided by 8')?.value, 12.5)
  assert.equal(calculate('1,250 minus 75')?.value, 1175)
  assert.equal(calculate('5 squared plus 1')?.value, 26)
  assert.equal(calculate('-3 + 10')?.value, 7)
})

test('not arithmetic', () => {
  assert.equal(calculate('What is the weather in Lisbon'), null)
  assert.equal(calculate('How tall is the Eiffel Tower'), null)
  assert.equal(calculate('Remind me at 5 to call mom'), null)
  assert.equal(calculate('42'), null)
  assert.equal(calculate('process(1)'), null)
})

test('numbers are written plainly', () => {
  assert.equal(formatNumber(11.52), '11.52')
  assert.equal(formatNumber(1234567), '1,234,567')
  assert.equal(formatNumber(1 / 3), '0.333333')
})

test('focus sessions', () => {
  assert.deepEqual(matchFocus('Start a focus session'), { action: 'start', minutes: 25 })
  assert.deepEqual(matchFocus('pomodoro'), { action: 'start', minutes: 25 })
  assert.deepEqual(matchFocus('Focus for 50 minutes'), { action: 'start', minutes: 50 })
  assert.deepEqual(matchFocus('start a focus session for forty-five minutes'), { action: 'start', minutes: 45 })
  assert.deepEqual(matchFocus('Stop the focus session'), { action: 'stop' })
  assert.equal(matchFocus('Help me focus on my essay'), null)
})

test('keeping the Mac awake', () => {
  assert.deepEqual(matchAwake('Keep my Mac awake'), { action: 'start', minutes: 0 })
  assert.deepEqual(matchAwake('keep my mac awake for 2 hours'), { action: 'start', minutes: 120 })
  assert.deepEqual(matchAwake("Don't let my computer sleep for 30 minutes"), { action: 'start', minutes: 30 })
  assert.deepEqual(matchAwake('Let my Mac sleep'), { action: 'stop' })
  assert.equal(matchAwake('I need to stay awake for my exam'), null)
})

test('try again: plain retries only', async () => {
  const { isRetry } = await import('../src/shared/quick.ts')
  for (const t of ['try again', 'Try again.', 'please try that again', 'retry', 'can you try it again?', 'do it again', 'one more time', 'okay, try again please']) assert.ok(isRetry(t), t)
  for (const t of ['try again to call mom', 'retry the summary of my lecture in Notes with Claude', 'again and again', 'try the new app']) assert.ok(!isRetry(t), t)
})
