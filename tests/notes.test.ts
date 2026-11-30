import assert from 'node:assert/strict'
import { test } from 'node:test'
import { notesError, noteStem } from '../src/main/tools/appleParse.ts'

test('Notes errors are short and plain', () => {
  const raw = 'Command failed: /usr/bin/osascript -e \n tell…\n547:551: execution error: Can’t make name of «class cntr» of «class note» id "x" of application "Notes" into type Unicode text. (-1700)'
  const m = notesError(raw)
  assert.ok(!/osascript|547|-1700|«class/.test(m), m)
  assert.match(m, /^Apple Notes couldn't read that/)
})

test('a single word is stemmed for a second search', () => {
  assert.equal(noteStem('groceries'), 'grocer')
  assert.equal(noteStem('grocery'), 'grocer')
  assert.equal(noteStem('Shopping'), 'Shopping')
  assert.equal(noteStem('lists'), 'list')
  assert.equal(noteStem('shopping list'), 'shopping list')
  assert.equal(noteStem('ToDo'), 'ToDo')
})
