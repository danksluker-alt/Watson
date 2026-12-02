import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fits, listItems, newTitle, noteText, placeKey, placeOptions } from '../src/shared/places.ts'

test('what a place is called underneath', () => {
  assert.equal(placeKey('my quote notes'), 'quote')
  assert.equal(placeKey('the Quote Book'), 'quote')
  assert.equal(placeKey('Quotes'), 'quote')
  assert.equal(placeKey('my shopping list'), 'shopping')
  assert.equal(placeKey('groceries'), 'grocery')
  assert.equal(placeKey('my thoughts journal'), 'thought')
  assert.equal(placeKey('my notes'), 'note')
})

test('which notes and lists fit', () => {
  assert.equal(fits('Quotes', 'quote'), true)
  assert.equal(fits('Favourite quotes 2026', 'quote'), true)
  assert.equal(fits('Quote book', 'quote'), true)
  assert.equal(fits('Recipes', 'quote'), false)
  assert.equal(fits('Shopping', 'shopping'), true)
})

test('new titles', () => {
  assert.equal(newTitle('quote', 'note'), 'Quotes')
  assert.equal(newTitle('shopping', 'list'), 'Shopping list')
  assert.equal(newTitle('grocery', 'list'), 'Groceries')
})

test('one clear note is used; several or none ask, with a new one to make', () => {
  const notes = [
    { id: 'n1', title: 'Quotes' },
    { id: 'n2', title: 'Recipes' },
  ]
  assert.deepEqual(placeOptions('my quote notes', notes, ['Reminders', 'Groceries'], 'any').auto, { kind: 'note', id: 'n1', title: 'Quotes' })
  const two = placeOptions('my quote notes', [...notes, { id: 'n3', title: 'Quote book' }], [], 'any')
  assert.equal(two.auto, undefined)
  assert.deepEqual(
    two.options.map((o) => o.kind),
    ['note', 'note', 'newNote', 'browse'],
  )
  const none = placeOptions('my thoughts', notes, [], 'any')
  assert.deepEqual(none.options, [{ kind: 'newNote', title: 'Thoughts' }, { kind: 'browse' }])
  // A shopping list: lists first, and a new list offered before a new note.
  const shop = placeOptions('a shopping list', [{ id: 'n4', title: 'Shopping ideas' }], ['Shopping'], 'any')
  assert.equal(shop.auto, undefined)
  assert.deepEqual(
    shop.options.map((o) => o.kind),
    ['list', 'note', 'newList', 'newNote', 'browse'],
  )
  assert.deepEqual(placeOptions('groceries', [], ['Groceries'], 'any').auto, { kind: 'list', name: 'Groceries' })
})

test('what goes in', () => {
  assert.equal(noteText(undefined, ['eggs', 'milk']), '• eggs\n• milk')
  assert.equal(noteText('“Be still.”', undefined), '“Be still.”')
  assert.deepEqual(listItems('eggs, milk and bread', undefined), ['eggs', 'milk', 'bread'])
  assert.deepEqual(listItems(undefined, ['Eggs', ' ']), ['Eggs'])
})
