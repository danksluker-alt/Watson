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

test('a batch: repeats and reminders already there are skipped, one label for all', async () => {
  const { planReminders, batchLabel } = await import('../src/shared/reminderList.ts')
  const open = [{ title: 'Key Terms Quiz 9 (HIST 201)', list: 'School' }, { title: 'Milk', list: 'Groceries' }]
  const p = planReminders(
    [
      { title: 'Key terms quiz 9  (HIST 201)', due: '2026-12-02T23:59' },
      { title: 'PSA 3, Part 2 (HIST 201)', due: '2026-12-04T23:59' },
      { title: 'PSA 3, Part 2 (HIST 201)', due: '2026-12-04T23:59' },
      { title: 'Final Exam (REL A 121)', due: '2026-12-17', notes: 'Testing Center' },
      { title: '   ' },
      { title: 'Milk' },
    ],
    open,
    'School',
  )
  assert.deepEqual(p.skipped, ['Key terms quiz 9 (HIST 201)'])
  assert.deepEqual(p.add.map((i) => i.title), ['PSA 3, Part 2 (HIST 201)', 'Final Exam (REL A 121)', 'Milk'])
  assert.equal(p.add[1].notes, 'Testing Center')
  assert.equal(batchLabel(p.add), '3 reminders (PSA 3, Part 2 (HIST 201), Final Exam (REL A 121), Milk), due Dec 4 – Dec 17')
  assert.equal(batchLabel(Array.from({ length: 24 }, (_, i) => ({ title: `Quiz ${i}`, due: `2026-12-${String(i + 2).padStart(2, '0')}` }))), '24 reminders, due Dec 2 – Dec 25')
  assert.equal(batchLabel([{ title: 'Quiz', due: '2026-12-02' }]), '“Quiz”, due Dec 2')
})
