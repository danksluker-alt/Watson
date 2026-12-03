import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clockIn, dotMatrix } from '../src/shared/dotMatrix.ts'

test('every glyph is 7 rows of equal width', () => {
  for (const c of '0123456789: ') {
    const { dots, width } = dotMatrix(c)
    assert.equal(dots.length, width * 7, c)
  }
})

test('a clock lays out with one dot between glyphs', () => {
  const { width, dots } = dotMatrix('4:05')
  assert.equal(width, 5 + 1 + 1 + 1 + 5 + 1 + 5)
  assert.ok(dots.some((d) => d.on))
  assert.equal(dotMatrix('a').width, 0)
})

test('the time in a pill note', () => {
  assert.equal(clockIn('Tea · 4:05'), '4:05')
  assert.equal(clockIn('Focus · 24:59'), '24:59')
  assert.equal(clockIn('1:02:03 left'), '1:02:03')
  assert.equal(clockIn('Connected · 74%'), null)
})
