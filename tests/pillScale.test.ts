import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pillScale } from '../src/shared/pillScale.ts'

test('the pill keeps its size on a laptop and grows on a big display', () => {
  assert.equal(pillScale(1440), 1)
  assert.equal(pillScale(1512), 1)
  assert.equal(pillScale(1600), 1)
  assert.equal(pillScale(1920), 1.05)
  assert.equal(pillScale(2560), 1.15)
  assert.equal(pillScale(3840), 1.15)
  assert.equal(pillScale(Number.NaN), 1)
})
