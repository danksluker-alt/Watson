import assert from 'node:assert/strict'
import { test } from 'node:test'
import { calendarRange, dedupeEvents, eventMatches } from '../src/shared/calendarRange.ts'

// Monday, November 30 2026, mid-afternoon.
const now = new Date(2026, 10, 30, 15, 0)
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const r = (range?: string, search = false) => {
  const x = calendarRange(range, now, { search })
  return `${ymd(x.from)} +${x.days} ${x.title}`
}

test('the days a request means', () => {
  assert.equal(r(), '2026-11-30 +1 Today')
  assert.equal(r('today'), '2026-11-30 +1 Today')
  assert.equal(r('Tomorrow'), '2026-12-01 +1 Tomorrow')
  assert.equal(r('week'), '2026-11-30 +7 Next 7 days')
  assert.equal(r('friday'), '2026-12-04 +1 Friday, Dec 4')
  assert.equal(r('next Friday'), '2026-12-04 +1 Friday, Dec 4')
  assert.equal(r('monday'), '2026-11-30 +1 Today')
  assert.equal(r('next week'), '2026-12-07 +7 Next week · Dec 7 – Dec 13')
  assert.equal(r('weekend'), '2026-12-05 +2 This weekend')
  assert.equal(r('2026-12-04'), '2026-12-04 +1 Friday, Dec 4')
  assert.equal(r('2026-12-04..2026-12-10'), '2026-12-04 +7 Dec 4 – Dec 10')
  assert.equal(r('2026-12-04 to 2026-12-04'), '2026-12-04 +1 Friday, Dec 4')
  assert.equal(r(undefined, true), '2026-11-30 +60 Next 60 days')
})

test('the weekend on a Sunday is just today', () => {
  const sunday = new Date(2026, 11, 6, 10)
  const x = calendarRange('weekend', sunday)
  assert.equal(`${ymd(x.from)} +${x.days}`, '2026-12-06 +1')
})

test('anything unreadable is an error, never a silent "today"', () => {
  for (const bad of ['someday', 'next month-ish', '2026-13-01', '2026-12-10..2026-12-01']) assert.throws(() => calendarRange(bad, now), /can't read the date range/, bad)
})

test('search and duplicates', () => {
  assert.ok(eventMatches('dentist', { title: 'Dentist – Dr. Lee' }))
  assert.ok(eventMatches('lunch sam', { title: 'Lunch with Sam' }))
  assert.ok(!eventMatches('lunch ana', { title: 'Lunch with Sam' }))
  assert.ok(!eventMatches('', { title: 'Anything' }))
  const list = dedupeEvents([
    { title: 'Lunch with Sam', start: '2026-12-04T12:00' },
    { title: 'lunch with sam ', start: '2026-12-04T12:00' },
    { title: 'Lunch with Sam', start: '2026-12-05T12:00' },
  ])
  assert.equal(list.length, 2)
})

test('"next friday" said on a Friday is a week away; "friday" is today', async () => {
  const { calendarRange } = await import('../src/shared/calendarRange.ts')
  const fri = new Date(2026, 11, 4, 10)
  assert.equal(calendarRange('next friday', fri).from.getDate(), 11)
  assert.equal(calendarRange('friday', fri).from.getDate(), 4)
  assert.equal(calendarRange('next monday', fri).from.getDate(), 7)
})
