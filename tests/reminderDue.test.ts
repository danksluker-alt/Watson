import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dueLabel, dueOf, dueString, parseDueText, quickDues } from '../src/shared/reminderDue.ts'

// Thursday, Dec 3 2026, 14:20 local.
const now = new Date(2026, 11, 3, 14, 20)

test('a day and a time come out of the title', () => {
  assert.deepEqual(parseDueText('Call mom tomorrow at 5pm', now), { title: 'Call mom', due: { date: '2026-12-04', time: '17:00' } })
  assert.deepEqual(parseDueText('pay rent on friday', now), { title: 'Pay rent', due: { date: '2026-12-04' } })
  assert.deepEqual(parseDueText('Dentist Dec 12 at 9:30 am', now), { title: 'Dentist', due: { date: '2026-12-12', time: '09:30' } })
  assert.deepEqual(parseDueText('Take out trash tonight', now), { title: 'Take out trash', due: { date: '2026-12-03', time: '20:00' } })
  assert.deepEqual(parseDueText('Stretch in 30 minutes', now), { title: 'Stretch', due: { date: '2026-12-03', time: '14:50' } })
  assert.deepEqual(parseDueText('Submit essay by 12/15', now), { title: 'Submit essay', due: { date: '2026-12-15' } })
})

test('a time already past today means tomorrow; "at 5" is the afternoon', () => {
  assert.deepEqual(parseDueText('Water plants at 9am', now).due, { date: '2026-12-04', time: '09:00' })
  assert.deepEqual(parseDueText('Leave at 5', now).due, { date: '2026-12-03', time: '17:00' })
})

test('on a weekday, that weekday is next week', () => {
  assert.equal(parseDueText('Review thursday', now).due?.date, '2026-12-10')
  assert.equal(parseDueText('Gym next friday', now).due?.date, '2026-12-04')
})

test('no date words: unchanged; never an empty title', () => {
  assert.deepEqual(parseDueText('Buy stamps', now), { title: 'Buy stamps', due: null })
  assert.deepEqual(parseDueText('tomorrow', now), { title: 'tomorrow', due: null })
  assert.deepEqual(parseDueText('Read chapter 5', now), { title: 'Read chapter 5', due: null })
})

test('labels, quick picks and round trips', () => {
  assert.equal(dueLabel({ date: '2026-12-03', time: '17:00' }, now), 'Today 5 PM')
  assert.equal(dueLabel({ date: '2026-12-04' }, now), 'Tomorrow')
  assert.equal(dueLabel({ date: '2026-12-05', time: '09:30' }, now), 'Sat 9:30 AM')
  assert.equal(dueLabel({ date: '2026-12-20' }, now), 'Dec 20')
  assert.deepEqual(quickDues(now).map((q) => q.id), ['later', 'tonight', 'tomorrow', 'weekend', 'nextweek'])
  assert.equal(quickDues(now)[0].due.time, '17:00')
  assert.equal(dueString({ date: '2026-12-04', time: '17:00' }), '2026-12-04T17:00')
  assert.deepEqual(dueOf('2026-12-04T17:00'), { date: '2026-12-04', time: '17:00' })
  assert.deepEqual(dueOf(new Date(2026, 11, 4, 8, 5).getTime()), { date: '2026-12-04', time: '08:05' })
})

test('"remind me…" with a clear time needs no model; lists, places and repeats do', async () => {
  const { matchRemind } = await import('../src/shared/reminderDue.ts')
  assert.deepEqual(matchRemind('Remind me to call mom tomorrow at 5pm', now), { title: 'Call mom', due: { date: '2026-12-04', time: '17:00' } })
  assert.deepEqual(matchRemind('remind me in 10 minutes to stretch.', now), { title: 'Stretch', due: { date: '2026-12-03', time: '14:30' } })
  assert.deepEqual(matchRemind('Set a reminder for the dentist on friday at 9:30 am', now), { title: 'The dentist', due: { date: '2026-12-04', time: '09:30' } })
  assert.equal(matchRemind('Remind me to buy milk', now), null)
  assert.equal(matchRemind('Remind me to buy milk when I get home', now), null)
  assert.equal(matchRemind('Remind me every monday at 9 to stretch', now), null)
  assert.equal(matchRemind('Add eggs to my shopping list tomorrow', now), null)
  assert.equal(matchRemind('What reminders do I have tomorrow?', now), null)
})

test('tonight / this evening put a bare hour in the evening; morning keeps it in the morning', () => {
  assert.deepEqual(parseDueText('call mom tonight at 9', now).due, { date: '2026-12-03', time: '21:00' })
  assert.deepEqual(parseDueText('take out the trash at 8 tonight', now).due, { date: '2026-12-03', time: '20:00' })
  assert.deepEqual(parseDueText('call dad tomorrow evening at 8', now).due, { date: '2026-12-04', time: '20:00' })
  assert.deepEqual(parseDueText('run tomorrow morning at 6', now).due, { date: '2026-12-04', time: '06:00' })
})

test('short weekday words inside ordinary words stay words', () => {
  assert.deepEqual(parseDueText('book the SAT at 6pm', now), { title: 'Book the SAT', due: { date: '2026-12-03', time: '18:00' } })
  assert.equal(parseDueText('clean the sun room at 4pm', now).title, 'Clean the sun room')
  assert.deepEqual(parseDueText('pay rent on sat', now).due, { date: '2026-12-05' })
  assert.deepEqual(parseDueText('email Sam wednesday', now).due, { date: '2026-12-09' })
})

test('in 1 hour and 30 minutes counts both parts', () => {
  assert.deepEqual(parseDueText('stretch in 1 hour and 30 minutes', now), { title: 'Stretch', due: { date: '2026-12-03', time: '15:50' } })
  assert.deepEqual(parseDueText('stretch in an hour and a half', now).due, { date: '2026-12-03', time: '15:50' })
})

test('parseDueText: a month is a whole word, impossible days are no date, tonight at 12 is midnight', () => {
  const now = new Date(2026, 11, 11, 15, 0)
  assert.equal(parseDueText('mark 3 essays at 5pm', now).title, 'Mark 3 essays')
  assert.equal(parseDueText('deck 2 halls', now).due, null)
  assert.deepEqual(parseDueText('dentist march 3', now).due, { date: '2027-03-03' })
  assert.deepEqual(parseDueText('pay rent September 1st', now).due, { date: '2027-09-01' })
  assert.equal(parseDueText('party feb 30', now).due, null)
  assert.deepEqual(parseDueText('lock up tonight at 12', now).due, { date: '2026-12-11', time: '23:59' })
})
