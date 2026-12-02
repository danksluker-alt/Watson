import assert from 'node:assert/strict'
import { test } from 'node:test'
import { newWheel, wheelGesture } from '../src/shared/gestures.ts'

const run = (events: [number, number][], opts: { music: boolean; open: boolean }, step = 16) => {
  let s = newWheel()
  const out: string[] = []
  events.forEach(([dx, dy], i) => {
    const r = wheelGesture(s, dx, dy, 1000 + i * step, opts)
    s = r.state
    if (r.gesture) out.push(r.gesture)
  })
  return out
}

test('a pull down opens, a push up closes an open answer, once per swipe', () => {
  assert.deepEqual(run(Array(12).fill([0, -12]), { music: false, open: false }), ['open'])
  assert.deepEqual(run(Array(12).fill([0, 12]), { music: false, open: true }), ['close'])
  assert.deepEqual(run(Array(12).fill([0, 12]), { music: false, open: false }), [])
})

test('sideways over a song skips; elsewhere sideways does nothing', () => {
  assert.deepEqual(run(Array(8).fill([15, 2]), { music: true, open: false }), ['next'])
  assert.deepEqual(run(Array(8).fill([-15, 1]), { music: true, open: false }), ['previous'])
  assert.deepEqual(run(Array(8).fill([15, 2]), { music: false, open: false }), [])
})

test('small, slow or diagonal movement is not a gesture', () => {
  assert.deepEqual(run(Array(3).fill([0, -10]), { music: false, open: false }), [])
  // Far apart in time: never adds up.
  assert.deepEqual(run(Array(10).fill([0, -10]), { music: false, open: false }, 400), [])
  assert.deepEqual(run(Array(10).fill([10, -10]), { music: true, open: false }), [])
})
