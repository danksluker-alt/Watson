import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dockedBounds, dropDocks, floatingBounds, SHEET_WINDOW_W } from '../src/shared/sheetPlace.ts'

const wa = { x: 0, y: 25, width: 1512, height: 920 }

test('docked: full height on the right edge', () => {
  assert.deepEqual(dockedBounds(wa), { x: 1512 - SHEET_WINDOW_W, y: 25, width: SHEET_WINDOW_W, height: 920 })
  assert.deepEqual(dockedBounds({ x: 1512, y: 0, width: 1920, height: 1080 }).x, 1512 + 1920 - SHEET_WINDOW_W)
})

test('floating: shorter than the screen, at the remembered spot, kept on screen', () => {
  const f = floatingBounds(wa, { fx: 0.1, fy: 0.1 })
  assert.equal(f.x, Math.round(151.2))
  assert.equal(f.y, Math.round(25 + 92))
  assert.ok(f.height < wa.height && f.height >= 420)
  const off = floatingBounds(wa, { fx: 0.99, fy: 0.99 })
  assert.ok(off.x + off.width <= wa.x + wa.width && off.y + off.height <= wa.y + wa.height)
  const centred = floatingBounds(wa, undefined)
  assert.ok(centred.x > wa.width / 2 - SHEET_WINDOW_W && centred.y >= wa.y)
})

test('a drop near the right edge docks; elsewhere it floats', () => {
  const at = (x: number) => ({ x, y: 100, width: SHEET_WINDOW_W, height: 600 })
  assert.ok(dropDocks(at(wa.width - SHEET_WINDOW_W), wa))
  assert.ok(dropDocks(at(wa.width - SHEET_WINDOW_W - 30), wa), 'within 40 px')
  assert.ok(dropDocks(at(wa.width - 100), wa), 'past the edge')
  assert.ok(!dropDocks(at(wa.width - SHEET_WINDOW_W - 60), wa))
  assert.ok(!dropDocks(at(200), wa))
})
