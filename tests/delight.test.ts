import { test } from 'node:test'
import assert from 'node:assert/strict'
import { focusLine, holidayHat, holidayLine, isThanks, lateNight, streakCheer, streakDays, streakLine } from '../src/shared/delight.ts'

test('a thank-you on its own makes Watson blush; a request with thanks in it does not', () => {
  for (const t of ['Thanks!', 'thank you so much', 'Thanks Watson', 'You’re the best', 'good job', 'okay thank you', 'I appreciate it']) assert.ok(isThanks(t), t)
  for (const t of ['thanks, now send it to Sam', 'no thanks', 'Thank you notes for my wedding', '', 'what is a good job for me']) assert.ok(!isThanks(t), t)
})

test('days in a row count back from today, or from yesterday early in the day', () => {
  const day = (n: number) => new Date(2026, 11, 4 + n, 10).getTime()
  const now = new Date(2026, 11, 4, 12).getTime()
  assert.equal(streakDays([day(0), day(-1), day(-2)], now), 3)
  assert.equal(streakDays([day(-1), day(-2)], now), 2) // nothing yet today
  assert.equal(streakDays([day(0), day(-2)], now), 1)
  assert.equal(streakDays([], now), 0)
})

test('only milestone streaks are cheered, once a day', () => {
  const now = new Date(2026, 11, 4, 9).getTime()
  assert.equal(streakCheer(7, undefined, now), 7)
  assert.equal(streakCheer(8, undefined, now), null)
  assert.equal(streakCheer(7, new Date(now).toDateString(), now), null)
  assert.equal(streakCheer(7, 'Thu Dec 03 2026', now), 7)
  assert.match(streakLine(7), /7 days in a row with Watson/)
  assert.match(streakLine(365), /year/)
})

test('a seasonal hat only when none was chosen', () => {
  assert.equal(holidayHat(new Date(2026, 11, 24), 'none'), 'santa')
  assert.equal(holidayHat(new Date(2026, 11, 24), 'crown'), null)
  assert.equal(holidayHat(new Date(2027, 0, 1), 'none'), 'top')
  assert.equal(holidayHat(new Date(2026, 11, 4), 'none'), null)
  assert.equal(holidayLine(new Date(2026, 11, 25)), 'Merry Christmas!')
  assert.equal(holidayLine(new Date(2026, 11, 4)), null)
})

test('late night and focus lines', () => {
  assert.ok(lateNight(new Date(2026, 11, 4, 23, 30)))
  assert.ok(lateNight(new Date(2026, 11, 4, 2)))
  assert.ok(!lateNight(new Date(2026, 11, 4, 22, 59)))
  assert.match(focusLine(25), /25 min done/)
  assert.equal(focusLine(25), focusLine(25))
})

test('surprises are rare and only when Watson is idle and you are around', async () => {
  const { surpriseOk, pickSurprise } = await import('../src/shared/delight.ts')
  const base = { idle: true, hidden: false, focus: false, recording: false, lastAt: 0, now: 10 * 3_600_000, roll: 0.1 }
  assert.equal(surpriseOk(base), true)
  assert.equal(surpriseOk({ ...base, roll: 0.5 }), false)
  assert.equal(surpriseOk({ ...base, idle: false }), false)
  assert.equal(surpriseOk({ ...base, focus: true }), false)
  assert.equal(surpriseOk({ ...base, lastAt: base.now - 30 * 60_000 }), false)
  assert.equal(pickSurprise(0.1), 'wink')
  assert.equal(pickSurprise(0.95), 'dance')
})

test('a streak is sometimes followed by a thank-you, with the user’s form of address', async () => {
  const { streakThanks } = await import('../src/shared/delight.ts')
  assert.equal(streakThanks('sir', '', 0.1, 0), 'Thanks for working with me, sir!')
  assert.equal(streakThanks('name', 'Daniel Araujo', 0.1, 0.2), 'A pleasure working with you, Daniel!')
  assert.equal(streakThanks('none', '', 0.1, 0.99), 'Here whenever you need me!')
  assert.equal(streakThanks('sir', '', 0.9, 0), null)
})
