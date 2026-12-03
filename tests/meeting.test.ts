import { test } from 'node:test'
import assert from 'node:assert/strict'
import { joinWindow, meetingLink } from '../src/shared/meeting.ts'

test('finds the call in the place, the URL or the notes', () => {
  assert.deepEqual(meetingLink(['https://us02web.zoom.us/j/123456?pwd=abc']), { url: 'https://us02web.zoom.us/j/123456?pwd=abc', name: 'Zoom' })
  assert.equal(meetingLink([undefined, 'Room 4', 'Join: https://meet.google.com/abc-defg-hij.'])?.url, 'https://meet.google.com/abc-defg-hij')
  assert.equal(meetingLink(['https://teams.microsoft.com/l/meetup-join/19%3a...'])?.name, 'Teams')
})

test('other links are never a call', () => {
  assert.equal(meetingLink(['Agenda: https://docs.google.com/document/d/1']), null)
  assert.equal(meetingLink(['https://zoom.us/']), null)
  assert.equal(meetingLink(['https://zoom.us/signin']), null)
  assert.equal(meetingLink(['http://meet.google.com/abc']), null)
  assert.equal(meetingLink(['https://meet.google.com.evil.example/abc']), null)
})

test('a Join button shows while on and 15 minutes before', () => {
  const start = 1_000_000_000
  const e = { start, end: start + 3_600_000 }
  assert.equal(joinWindow(e, start - 16 * 60_000), null)
  assert.equal(joinWindow(e, start - 10 * 60_000), 'soon')
  assert.equal(joinWindow(e, start + 1), 'live')
  assert.equal(joinWindow(e, start + 3_600_000), null)
})

test('a feed event keeps its call from the description', async () => {
  const { eventsBetween } = await import('../src/shared/ics.ts')
  const ics = ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:1', 'SUMMARY:Standup', 'DTSTART:20261203T170000Z', 'DTEND:20261203T173000Z', 'DESCRIPTION:Agenda https://docs.google.com/x\\nJoin https://meet.google.com/abc-defg-hij', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n')
  const [e] = eventsBetween(ics, Date.UTC(2026, 11, 3), Date.UTC(2026, 11, 4))
  assert.equal(e?.join?.url, 'https://meet.google.com/abc-defg-hij')
})
