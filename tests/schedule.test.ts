import assert from 'node:assert/strict'
import { test } from 'node:test'
import { nextRun } from '../src/shared/schedule.ts'

// Wednesday, December 2 2026, 10:00 local.
const wed10 = new Date(2026, 11, 2, 10, 0).getTime()

test('later today', () => {
  assert.equal(nextRun('23:00', 'daily', wed10), new Date(2026, 11, 2, 23, 0).getTime())
})

test('already passed today means tomorrow', () => {
  assert.equal(nextRun('09:00', 'once', wed10), new Date(2026, 11, 3, 9, 0).getTime())
})

test('weekdays skip the weekend', () => {
  const fri20 = new Date(2026, 11, 4, 20, 0).getTime()
  assert.equal(nextRun('07:30', 'weekdays', fri20), new Date(2026, 11, 7, 7, 30).getTime())
})

test('weekends skip weekdays', () => {
  assert.equal(nextRun('10:00', 'weekends', wed10), new Date(2026, 11, 5, 10, 0).getTime())
})

test('a one-off on a date, and a past date is refused', () => {
  assert.equal(nextRun('21:00', 'once', wed10, '2026-12-10'), new Date(2026, 11, 10, 21, 0).getTime())
  assert.equal(nextRun('21:00', 'once', wed10, '2026-11-01'), null)
})

test('nonsense times are refused', () => {
  assert.equal(nextRun('25:00', 'daily', wed10), null)
  assert.equal(nextRun('soon', 'daily', wed10), null)
})

test('certain days: "every Monday" and "Tuesdays and Thursdays"; no days = no run', async () => {
  const { describeSchedule, volumeLevel } = await import('../src/shared/schedule.ts')
  // Wed Dec 2 10:00 → next Monday is Dec 7.
  const mon = nextRun('09:00', 'days', wed10, undefined, [1])!
  assert.equal(new Date(mon).getDate(), 7)
  assert.equal(new Date(mon).getDay(), 1)
  // Tue/Thu from Wednesday → Thursday Dec 3.
  assert.equal(new Date(nextRun('18:00', 'days', wed10, undefined, [2, 4])!).getDate(), 3)
  assert.equal(nextRun('18:00', 'days', wed10, undefined, []), null)
  assert.equal(describeSchedule('09:00', 'days', mon, [1]), 'Mondays at 9:00 AM')
  assert.match(describeSchedule('18:00', 'days', mon, [4, 2]), /^Tue, Thu at /)
  // Volume: a number 0–100, else none (never a quiet 30 % guess).
  assert.equal(volumeLevel('50'), 50)
  assert.equal(volumeLevel('50%'), 50)
  assert.equal(volumeLevel('fifty'), undefined)
  assert.equal(volumeLevel('150'), undefined)
  assert.equal(volumeLevel(undefined), undefined)
})
