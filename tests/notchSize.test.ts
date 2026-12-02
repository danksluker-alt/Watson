import assert from 'node:assert/strict'
import { test } from 'node:test'
import { notchWidths } from '../src/shared/notchSize.ts'

test('no camera housing: the compact notch', () => {
  assert.deepEqual(notchWidths(0), { rest: 124, hover: 136, peek: 252, min: 0 })
  assert.deepEqual(notchWidths(1000), { rest: 124, hover: 136, peek: 252, min: 0 })
})

test('a camera housing: a wing on each side of it, wider for a peek', () => {
  // MacBook Pro 14" housing ≈ 185 pt wide: 44 pt wings at rest, 76 pt for a peek.
  assert.deepEqual(notchWidths(185), { rest: 273, hover: 285, peek: 337, min: 273 })
})
