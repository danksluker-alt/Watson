import { test } from 'node:test'
import assert from 'node:assert/strict'
import { relatedFor, relationOf } from '../src/shared/relations.ts'

test('relations people say', () => {
  assert.deepEqual(relationOf('my wife'), { word: 'wife', label: 'spouse' })
  assert.deepEqual(relationOf('to my Mom'), { word: 'mom', label: 'mother' })
  assert.equal(relationOf('Ana Lima'), null)
})

test('which related name on my card', () => {
  const card = [
    { label: '_$!<Spouse>!$_', name: 'Ana Lima' },
    { label: '_$!<Mother>!$_', name: 'Maria Lima' },
    { label: 'wife', name: 'Ana Lima' },
    { label: '_$!<Child>!$_', name: 'Leo' },
    { label: '_$!<Child>!$_', name: 'Mia' },
  ]
  assert.deepEqual(relatedFor('wife', card), ['Ana Lima'])
  assert.deepEqual(relatedFor('mom', card), ['Maria Lima'])
  assert.deepEqual(relatedFor('husband', [{ label: '_$!<Spouse>!$_', name: 'Sam' }]), ['Sam'])
  assert.deepEqual(relatedFor('daughter', card), ['Leo', 'Mia'])
  assert.deepEqual(relatedFor('dad', card), [])
})
