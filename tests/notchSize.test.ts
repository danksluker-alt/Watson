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

test('in proportion to the Mac: wings and widths follow the notch or menu bar depth', async () => {
  const { notchCorners, notchBase } = await import('../src/shared/notchSize.ts')
  // A 32 pt housing keeps the measured design; a deeper one gets proportionally wider wings.
  assert.deepEqual(notchWidths(185, 32), notchWidths(185))
  assert.ok(notchWidths(185, 38).rest > notchWidths(185, 32).rest)
  // Without a housing: as wide as a notch would be for that menu bar (24 pt → 150), never absurd.
  assert.equal(notchWidths(0, 24).rest, 150)
  assert.ok(notchWidths(0, 37).rest > 200 && notchWidths(0, 37).rest <= 210)
  assert.equal(notchWidths(0, 10).rest, 150)
  // Corners: 14 / 6 at 32 pt deep, smaller on a shallower bar, never more than half the depth.
  const c = notchCorners(32)
  assert.equal(c.rest, 14)
  assert.equal(c.shoulder, 6)
  assert.equal(c.open, 24)
  for (const d of [18, 24, 32, 38, 44]) assert.ok(notchCorners(d).hover <= (d + 4) / 2, `depth ${d}`)
  // The housing's own depth wins (a lowered full-screen menu bar never reshapes it); else the menu bar's.
  assert.equal(notchBase({ housing: 185, housingDepth: 32, bar: 0 }), 32)
  assert.equal(notchBase({ housing: 0, bar: 24 }), 24)
})

test('room for personal agents: none without agents, a slot each, same for the notch and the dashboard tab', async () => {
  const { doorRoom } = await import('../src/shared/notchSize.ts')
  assert.equal(doorRoom(0, false, 150, 0, 14), 0)
  // A 150 pt notch already fits the face and two agents; a narrower one grows by a slot per agent.
  assert.equal(doorRoom(2, false, 150, 0, 14), 0)
  assert.equal(doorRoom(2, false, 60, 0, 14) - doorRoom(1, false, 60, 0, 14), 28)
  // Beside a camera both wings grow alike (an even number), and only once the right wing is full.
  const cam = doorRoom(3, true, 273, 185, 14)
  assert.ok(cam > 0 && cam % 2 === 0)
  assert.equal(doorRoom(1, true, 273, 185, 14), 0)
})
