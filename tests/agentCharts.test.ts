import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chartNumbers, replyGist, withoutCharts } from '../src/shared/partner.ts'

const reply = 'Sales went up.\n[[chart 2]]\nMostly in March.\n[[chart 0]]\n[[chart 2]]'

test("an agent's charts are found once each, in order", () => {
  assert.deepEqual(chartNumbers(reply), [2, 0])
})

test('chart lines stay out of words (a gist, a note)', () => {
  assert.equal(withoutCharts(reply), 'Sales went up.\nMostly in March.')
  assert.equal(replyGist(reply), 'Sales went up. Mostly in March.')
})

test('a line that only mentions a chart is text', () => {
  assert.deepEqual(chartNumbers('See [[chart 1]] below'), [])
})
