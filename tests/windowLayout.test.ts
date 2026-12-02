import assert from 'node:assert/strict'
import { test } from 'node:test'
import { displayOf, layoutFrames, layoutKey, pickDisplay, windowsFor, type Display, type WindowInfo } from '../src/shared/windowLayout.ts'

const D: Display[] = [
  { index: 0, name: 'Built-in Retina Display', main: true, x: 0, y: 25, w: 1512, h: 920 },
  { index: 1, name: 'LG UltraFine', x: 1512, y: -200, w: 2560, h: 1415 },
]

test('side by side, thirds, grid and main + side on a display', () => {
  const [a, b] = layoutFrames('side_by_side', D[0], 2)
  assert.deepEqual(a, { x: 8, y: 33, w: 740, h: 904 })
  assert.deepEqual(b, { x: 764, y: 33, w: 740, h: 904 })
  assert.equal(layoutFrames('thirds', D[0], 2)[1].w, 488)
  const g = layoutFrames('grid', D[0], 4)
  assert.deepEqual(
    g.map((r) => [r.x, r.y]),
    [
      [8, 33],
      [764, 33],
      [8, 493],
      [764, 493],
    ],
  )
  const m = layoutFrames('main_and_side', D[1], 3)
  assert.equal(m[0].x, 1520)
  assert.ok(m[1].x > m[0].x + m[0].w && m[2].y > m[1].y)
  assert.deepEqual(layoutFrames('left', D[0], 1)[0], { x: 8, y: 33, w: 740, h: 904 })
  const c = layoutFrames('center', D[0], 1)[0]
  assert.ok(c.x > 0 && c.x + c.w < 1512)
})

test('which display', () => {
  assert.equal(pickDisplay(undefined, D)?.index, 0)
  assert.equal(pickDisplay('other', D, D[0])?.index, 1)
  assert.equal(pickDisplay('other', D, D[1])?.index, 0)
  assert.equal(pickDisplay('LG', D)?.index, 1)
  assert.equal(pickDisplay('2', D)?.index, 1)
  assert.equal(pickDisplay('main', D, D[1])?.index, 0)
  assert.equal(pickDisplay('Dell', D), undefined)
  assert.equal(displayOf({ x: 1600, y: 0, w: 800, h: 600 }, D)?.index, 1)
})

test('apps named → their windows, in that order', () => {
  const W: WindowInfo[] = [
    { bundleId: 'com.apple.Safari', app: 'Safari', title: 'Docs', x: 0, y: 0, w: 900, h: 700 },
    { bundleId: 'com.anthropic.claudefordesktop', app: 'Claude', title: 'Claude', x: 0, y: 0, w: 900, h: 700 },
    { bundleId: 'com.apple.Safari', app: 'Safari', title: 'Other', x: 0, y: 0, w: 900, h: 700 },
  ]
  const r = windowsFor(['claude', 'Safari', 'Figma'], W)
  assert.deepEqual(
    r.found.map((w) => w.app),
    ['Claude', 'Safari'],
  )
  assert.equal(r.found[1].title, 'Docs')
  assert.deepEqual(r.missing, ['Figma'])
})

test('layout names', () => {
  assert.equal(layoutKey('My Coding  Layout'), 'coding')
  assert.equal(layoutKey('writing'), 'writing')
})
