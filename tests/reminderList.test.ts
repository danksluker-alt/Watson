import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dueTime, existingList, listKey } from '../src/shared/reminderList.ts'

test('a spoken list name finds the list the user already has', () => {
  const names = ['Groceries', 'To-Do', 'Work', 'Boxes', 'Reminders']
  assert.equal(existingList('grocery', names), 'Groceries')
  assert.equal(existingList('Groceries', names), 'Groceries')
  assert.equal(existingList('to do', names), 'To-Do')
  assert.equal(existingList('todos', names), 'To-Do')
  assert.equal(existingList('box', names), 'Boxes')
  assert.equal(existingList('reminder', names), 'Reminders')
  assert.equal(existingList('Packing', names), undefined)
  assert.equal(existingList('glass', ['Glasses']), 'Glasses')
  assert.equal(listKey('Class'), 'class')
})

test('two close lists: ask nothing, make nothing new, keep the exact name', () => {
  assert.equal(existingList('grocery', ['Grocery', 'Groceries']), 'Grocery')
  assert.equal(existingList('groceries', ['Grocery list', 'Groceries ']), 'Groceries ')
})

test('a date without a time is due at 9 in the morning', () => {
  assert.equal(dueTime('2026-12-04'), '2026-12-04T09:00')
  assert.equal(dueTime('2026-12-04T18:30'), '2026-12-04T18:30')
})
