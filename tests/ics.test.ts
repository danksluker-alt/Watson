import assert from 'node:assert/strict'
import { test } from 'node:test'
import { eventsBetween, feedSource, feedUrl, icsName, parseIcs } from '../src/shared/ics.ts'

const cal = (...events: string[]) => ['BEGIN:VCALENDAR', 'X-WR-CALNAME:Work', ...events, 'END:VCALENDAR'].join('\r\n')
const ev = (...props: string[]) => ['BEGIN:VEVENT', ...props, 'END:VEVENT'].join('\r\n')
const day = (y: number, m: number, d: number) => [Date.UTC(y, m - 1, d), Date.UTC(y, m - 1, d + 1)] as const

test('a plain event in UTC, a TZID time, folded lines, escapes, and the calendar name', () => {
  const text = cal(
    ev('UID:a', 'DTSTART:20261202T170000Z', 'DTEND:20261202T180000Z', 'SUMMARY:Team sync\\, weekly', 'LOCATION:Room 4', 'DESCRIPTION:long', ' continued'),
    ev('UID:b', 'DTSTART;TZID=America/Denver:20261202T090000', 'DTEND;TZID=America/Denver:20261202T093000', 'SUMMARY:Stand', '  up'),
  )
  assert.equal(icsName(text), 'Work')
  const [a, b] = eventsBetween(text, ...day(2026, 12, 2))
  assert.equal(a.title, 'Stand up')
  // 9:00 in Denver in December (MST, UTC−7) is 16:00 UTC.
  assert.equal(a.start, Date.UTC(2026, 11, 2, 16, 0))
  assert.equal(b.title, 'Team sync, weekly')
  assert.equal(b.location, 'Room 4')
  assert.equal(b.end - b.start, 3600_000)
})

test('weekly classes on Mon/Wed/Fri stay at 9:00 local across daylight saving, with an exception and a moved one', () => {
  const text = cal(
    ev(
      'UID:hist',
      'DTSTART;TZID=America/Denver:20261026T090000',
      'DTEND;TZID=America/Denver:20261026T095000',
      'RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR;UNTIL=20261211T235959Z',
      'EXDATE;TZID=America/Denver:20261127T090000',
      'SUMMARY:HIST 201',
    ),
    ev('UID:hist', 'RECURRENCE-ID;TZID=America/Denver:20261204T090000', 'DTSTART;TZID=America/Denver:20261204T110000', 'DTEND;TZID=America/Denver:20261204T115000', 'SUMMARY:HIST 201 (moved)'),
  )
  // Before daylight saving ends (MDT, UTC−6) and after (MST, UTC−7): both at 9:00 local.
  assert.equal(eventsBetween(text, ...day(2026, 10, 26))[0].start, Date.UTC(2026, 9, 26, 15))
  assert.equal(eventsBetween(text, ...day(2026, 11, 2))[0].start, Date.UTC(2026, 10, 2, 16))
  // Tuesday: nothing. The day after Thanksgiving: skipped. Friday Dec 4: the moved one only.
  assert.equal(eventsBetween(text, ...day(2026, 12, 1)).length, 0)
  assert.equal(eventsBetween(text, ...day(2026, 11, 27)).length, 0)
  const fri = eventsBetween(text, ...day(2026, 12, 4))
  assert.deepEqual(
    fri.map((e) => e.title),
    ['HIST 201 (moved)'],
  )
  assert.equal(fri[0].start, Date.UTC(2026, 11, 4, 18))
  // After UNTIL: over.
  assert.equal(eventsBetween(text, ...day(2026, 12, 14)).length, 0)
})

test('all-day events, COUNT, DAILY with an interval, MONTHLY by day, cancelled ones and alarms inside', () => {
  const text = cal(
    ev('UID:d', 'DTSTART;VALUE=DATE:20261202', 'DTEND;VALUE=DATE:20261203', 'SUMMARY:Finals week'),
    ev('UID:c', 'DTSTART:20261201T150000Z', 'DURATION:PT30M', 'RRULE:FREQ=DAILY;INTERVAL=2;COUNT=3', 'SUMMARY:Gym'),
    ev('UID:m', 'DTSTART:20260115T150000Z', 'DTEND:20260115T160000Z', 'RRULE:FREQ=MONTHLY', 'SUMMARY:Rent'),
    ev('UID:x', 'DTSTART:20261202T150000Z', 'DTEND:20261202T160000Z', 'STATUS:CANCELLED', 'SUMMARY:Gone'),
    ev('UID:z', 'DTSTART:20261202T200000Z', 'DTEND:20261202T210000Z', 'SUMMARY:With alarm', 'BEGIN:VALARM', 'SUMMARY:Alarm text', 'END:VALARM'),
  )
  const all = eventsBetween(text, Date.UTC(2026, 11, 1), Date.UTC(2026, 11, 20))
  const titles = all.map((e) => e.title)
  assert.equal(titles.filter((t) => t === 'Gym').length, 3)
  assert.deepEqual(
    all.filter((e) => e.title === 'Gym').map((e) => new Date(e.start).getUTCDate()),
    [1, 3, 5],
  )
  assert.equal(titles.filter((t) => t === 'Rent').length, 1)
  assert.ok(!titles.includes('Gone'))
  assert.ok(titles.includes('With alarm') && !titles.includes('Alarm text'))
  const finals = all.find((e) => e.title === 'Finals week')!
  assert.ok(finals.allDay)
  assert.equal(new Date(finals.end).getDate() - new Date(finals.start).getDate(), 1)
  assert.equal(parseIcs(text).length, 5)
})

test('feed addresses: https or webcal only, and where they come from', () => {
  assert.equal(feedUrl('webcal://p01-calendars.icloud.com/x.ics'), 'https://p01-calendars.icloud.com/x.ics')
  assert.equal(feedUrl('file:///etc/passwd'), null)
  assert.equal(feedUrl('http://example.com/a.ics'), null)
  assert.equal(feedUrl('nonsense'), null)
  assert.equal(feedSource('https://calendar.google.com/calendar/ical/x/private-abc/basic.ics'), 'google')
  assert.equal(feedSource('https://outlook.office365.com/owa/calendar/x/calendar.ics'), 'outlook')
})
