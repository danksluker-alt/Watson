import assert from 'node:assert/strict'
import { test } from 'node:test'
import { noteLinesHtml, pickNote } from '../src/shared/notePick.ts'

const n = (id: string, title: string, modified: number) => ({ id, title, modified })

test('reading: the exact title, else the newest match', () => {
  const found = [n('a', 'Grocery ideas', 5), n('b', 'Grocery', 1), n('c', 'Grocery list 2025', 9)]
  assert.deepEqual(pickNote('grocery', found), { note: found[1] })
  assert.deepEqual(pickNote('groc', found), { note: found[2] })
  assert.deepEqual(pickNote('x', []), { none: true })
})

test('adding to a note: exact or the only match; several are asked about', () => {
  const found = [n('a', 'Grocery ideas', 5), n('c', 'Grocery list 2025', 9)]
  const p = pickNote('grocery', found, true)
  assert.ok('several' in p && p.several.map((x) => x.id).join() === 'c,a')
  assert.deepEqual(pickNote('grocery', [found[0]], true), { note: found[0] })
  assert.deepEqual(pickNote('grocery', [...found, n('d', 'Grocery List', 2)], true), { note: n('d', 'Grocery List', 2) })
})

test('lines become Notes HTML, escaped', () => {
  assert.equal(noteLinesHtml('eggs\n\n<milk> & bread\n'), '<div>eggs</div><div><br></div><div>&lt;milk&gt; &amp; bread</div>')
})
