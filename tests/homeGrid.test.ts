import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addable, addGalleryWidget, addWidget, canWiden, cleanGrid, DEFAULT_GRID, GRID_UNITS, moveWidget, nearestCard, removeWidget, resizeWidget, unitsOf } from '../src/shared/homeGrid.ts'

test('the default fills two rows of four', () => {
  assert.equal(unitsOf(DEFAULT_GRID), GRID_UNITS)
  assert.deepEqual(cleanGrid(undefined), DEFAULT_GRID)
})

test('a saved grid is made safe; an old toolbox order keeps its first four', () => {
  assert.deepEqual(cleanGrid([{ id: 'weather', span: 2 }, { id: 'weather' }, { id: 'nope' }, { id: 'focus', span: 2 }]), [
    { id: 'weather', span: 2 },
    { id: 'focus', span: 1 },
  ])
  const many = ['music', 'ai', 'weather', 'clock', 'agenda', 'reminders', 'shelf', 'clipboard', 'alerts'].map((id) => ({ id, span: 2 }))
  assert.equal(unitsOf(cleanGrid(many)), GRID_UNITS)
  const legacy = cleanGrid(undefined, ['clock', 'music', 'ai', 'weather'])
  assert.deepEqual(legacy.slice(0, 4).map((g) => g.id), ['clock', 'music', 'ai', 'weather'])
  assert.equal(unitsOf(legacy), GRID_UNITS)
})

test('add, remove, resize and move', () => {
  let g = removeWidget(DEFAULT_GRID, 'agenda')
  assert.equal(unitsOf(g), 6)
  assert.ok(addable(g).includes('shelf') && !addable(g).includes('music'))
  g = addWidget(g, 'shelf', 2)
  assert.deepEqual(g.at(-1), { id: 'shelf', span: 2 })
  assert.deepEqual(addable(g), [])
  assert.equal(addWidget(g, 'alerts'), g)
  assert.ok(!canWiden(g, 'music'))
  assert.equal(resizeWidget(g, 'music'), g)
  g = resizeWidget(g, 'shelf')
  assert.equal(g.find((x) => x.id === 'shelf')?.span, 1)
  assert.ok(canWiden(g, 'music') && !canWiden(g, 'focus'))
  assert.deepEqual(moveWidget(g, 'clock', 0).map((x) => x.id).slice(0, 2), ['clock', 'music'])
  assert.equal(nearestCard([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 100 }], { x: 10, y: 90 }), 2)
})

test('any gallery widget (a stock, a note…) joins the grid with its settings', () => {
  let g = removeWidget(DEFAULT_GRID, 'agenda')
  g = addGalleryWidget(g, { kind: 'stock', params: { symbol: 'AAPL' } }, 2, 'w:1')
  assert.deepEqual(g.at(-1), { id: 'w:1', span: 2, widget: { kind: 'stock', params: { symbol: 'AAPL' } } })
  assert.equal(addGalleryWidget(g, { kind: 'notes', params: {} }, 1, 'w:2'), g)
  const kept = cleanGrid([...g, { id: 'w:bad' }, { id: 'w:3', span: 1, widget: { kind: 'notes', params: { note: 'x', n: 4 } } }])
  assert.deepEqual(kept.find((x) => x.id === 'w:1')?.widget, { kind: 'stock', params: { symbol: 'AAPL' } })
  assert.ok(!kept.some((x) => x.id === 'w:bad' || x.id === 'w:3'))
  assert.ok(canWiden(removeWidget(g, 'w:1'), 'news'))
})
