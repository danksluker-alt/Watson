import assert from 'node:assert/strict'
import { test } from 'node:test'
import { notchDepth, notchFace, notchWidths } from '../src/shared/notchSize.ts'

test('no camera housing: the compact notch', () => {
  assert.deepEqual(notchWidths(0), { rest: 150, hover: 162, peek: 260, min: 0 })
  assert.deepEqual(notchWidths(1000), { rest: 150, hover: 162, peek: 260, min: 0 })
})

test('a camera housing: a wing on each side of it, wider for a peek', () => {
  // MacBook Pro 14" housing ≈ 185 pt wide: 44 pt wings at rest, 76 pt for a peek.
  assert.deepEqual(notchWidths(185), { rest: 273, hover: 285, peek: 337, min: 273 })
})

test('a notch without a camera is as deep as the menu bar', () => {
  assert.deepEqual(notchDepth(24), { rest: 24, hover: 28 })
  assert.deepEqual(notchDepth(33), { rest: 33, hover: 37 })
  assert.deepEqual(notchDepth(0), { rest: 32, hover: 36 })
  assert.deepEqual(notchDepth(120), { rest: 32, hover: 36 })
  assert.equal(notchFace(24), 18)
  assert.equal(notchFace(40), 24)
})
