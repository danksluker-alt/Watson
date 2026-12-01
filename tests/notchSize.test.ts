import assert from 'node:assert/strict'
import { test } from 'node:test'
import { notchWidths } from '../src/shared/notchSize.ts'

test('no camera housing: the compact notch', () => {
  assert.deepEqual(notchWidths(0), { rest: 124, hover: 136, peek: 252, min: 0 })
  assert.deepEqual(notchWidths(1000), { rest: 124, hover: 136, peek: 252, min: 0 })
})

test('a camera housing: the island wraps it with room to spare', () => {
  // MacBook Pro 14" housing ≈ 185 pt wide
  assert.deepEqual(notchWidths(185), { rest: 209, hover: 221, peek: 337, min: 209 })
})
