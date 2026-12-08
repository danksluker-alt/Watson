import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addNote, dueNow, firedUpTo, KEEP_MS, keptNotes, noteLine, shortLine, type ReminderNote } from '../src/shared/reminderAlerts.ts'

const H = 3600_000
const now = new Date('2026-12-07T09:00:00').getTime()

test('6 hours before, then 1 hour before; nothing once it is due or without a date', () => {
  const r = { id: 'r1', title: 'Pay rent', due: now + 5.5 * H }
  const first = dueNow([r], new Set(), now)
  assert.equal(first.length, 1)
  assert.equal(first[0].lead.id, '6h')
  const fired = new Set(firedUpTo('r1', '6h', r.due))
  assert.equal(dueNow([r], fired, now + H).length, 0, 'the 6-hour one fires once')
  const second = dueNow([r], fired, now + 4.6 * H)
  assert.equal(second[0].lead.id, '1h')
  assert.equal(dueNow([r], new Set(), now + 6 * H).length, 0, 'past due: nothing')
  assert.equal(dueNow([{ id: 'r2', title: 'Someday' }], new Set(), now).length, 0)
  assert.equal(dueNow([{ id: 'r3', title: 'Later', due: now + 9 * H }], new Set(), now).length, 0)
})

test('a reminder added close to its time gets only the 1-hour heads-up, never a late 6-hour one', () => {
  const r = { id: 'r1', title: 'Call mom', due: now + 40 * 60_000 }
  const got = dueNow([r], new Set(), now)
  assert.deepEqual(got.map((g) => g.lead.id), ['1h'])
  // After the 1-hour one fired, the 6-hour one never fires either.
  const fired = new Set(firedUpTo('r1', '1h', r.due))
  assert.equal(dueNow([r], fired, now + 60_000).length, 0)
})

test('moving the due date gives fresh heads-ups', () => {
  const r = { id: 'r1', title: 'Essay', due: now + 2 * H }
  const fired = new Set(firedUpTo('r1', '6h', r.due))
  assert.equal(dueNow([{ ...r, due: now + 3 * H }], fired, now).length, 1)
})

test('the page keeps notes 12 hours, drops dismissed-by-completion ones, one per reminder', () => {
  const n = (over: Partial<ReminderNote>): ReminderNote => ({ key: 'k', reminderId: 'r1', title: 'Pay rent', due: now + H, lead: '6h', at: now, ...over })
  let notes = addNote([], n({ key: 'a' }))
  notes = addNote(notes, n({ key: 'b', lead: '1h' }))
  assert.deepEqual(notes.map((x) => x.key), ['b'], 'the 1-hour note replaces the 6-hour one')
  notes = addNote(notes, n({ key: 'c', reminderId: 'r2', at: now - KEEP_MS - 1 }))
  assert.deepEqual(keptNotes(notes, now).map((x) => x.key), ['b'])
  assert.deepEqual(keptNotes(notes, now, new Set(['r2'])).map((x) => x.key), [], 'ticked off = gone')
})

test('the line says the real time left and when', () => {
  assert.equal(noteLine({ due: new Date('2026-12-07T15:00:00').getTime(), at: now }), 'Due in 6 hours · 3:00 PM')
  assert.equal(noteLine({ due: now + 2 * H, at: now }), 'Due in 2 hours · 11:00 AM')
  assert.equal(noteLine({ due: now + 40 * 60_000, at: now }), 'Due in 40 minutes · 9:40 AM')
  assert.equal(noteLine({ due: new Date('2026-12-08T01:00:00').getTime(), at: now + 13 * H }), 'Due in 3 hours · Tue 1:00 AM')
})

test('the pill says only the time left', () => {
  assert.equal(shortLine({ due: now + 2 * H, at: now }), 'in 2 hours')
  assert.equal(shortLine({ due: now + 40 * 60_000, at: now }), 'in 40 minutes')
})
