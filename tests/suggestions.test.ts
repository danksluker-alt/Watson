import { test } from 'node:test'
import assert from 'node:assert/strict'
import { suggestionsNow, suggestLine } from '../src/shared/suggestions.ts'

const at = (h: number, m = 0) => new Date(2026, 11, 7, h, m).getTime()
const ev = (title: string, h: number, m: number, mins: number, extra = {}) => ({ title, start: at(h, m), end: at(h, m) + mins * 60_000, ...extra })

test('a class on now: record it (no join without a link), nothing about being late', () => {
  const s = suggestionsNow({ events: [ev('HIST 201 Section 004', 10, 0, 50)], now: at(10, 5), view: 'all', dismissed: [] })
  assert.deepEqual(s.map((x) => x.icon), ['record'])
  assert.equal(s[0].area, 'school')
  assert.deepEqual(s[0].action, { type: 'record', title: 'HIST 201 Section 004', room: 'lecture' })
})

test('a video meeting about to start: join, record, running late', () => {
  const s = suggestionsNow({ events: [ev('Design sync', 14, 0, 30, { join: { url: 'https://zoom.us/j/1', name: 'Zoom' } })], now: at(13, 55), view: 'all', dismissed: [] })
  assert.deepEqual(s.map((x) => x.icon), ['join', 'record', 'late'])
  assert.ok(s.every((x) => x.area === 'work'))
  assert.equal(suggestLine(s), 'Join Design sync · 2 more')
})

test('while recording there is no second Record; dismissed ones stay away', () => {
  const e = ev('Design sync', 14, 0, 30)
  const s = suggestionsNow({ events: [e], now: at(14, 20), view: 'all', dismissed: [], recording: { title: 'Design sync' } })
  assert.ok(!s.some((x) => x.icon === 'record'))
  const d = suggestionsNow({ events: [e], now: at(14, 20), view: 'all', dismissed: [`record:meeting:${e.start}`] })
  assert.ok(!d.some((x) => x.icon === 'record'))
})

test('just ended: notes from its recording, homework or follow-ups, a draft email for a meeting', () => {
  const c = ev('ECON 110', 9, 0, 50)
  const s = suggestionsNow({ events: [c], now: at(10, 0), view: 'all', dismissed: [], lastRecording: { id: 'r1', title: 'ECON 110', endedAt: at(9, 50), hasNotes: false } })
  assert.deepEqual(s.map((x) => x.icon), ['notes', 'homework'])
  assert.deepEqual(s[1].action, { type: 'addTo', list: 'School', placeholder: 'Read chapter 4 by Friday…' })
  const m = suggestionsNow({ events: [ev('Team standup', 9, 0, 15)], now: at(9, 30), view: 'all', dismissed: [] })
  assert.deepEqual(m.map((x) => x.icon), ['followup', 'followup'])
  assert.equal(m[1].action.type, 'ask')
})

test('nothing on: a meeting within the hour to get ready for, and what is due; a quiet day shows nothing', () => {
  const s = suggestionsNow({ events: [ev('Interview with Sam', 15, 0, 45), ev('Lunch', 12, 0, 60)], now: at(14, 20), view: 'all', dismissed: [], dueToday: 2 })
  assert.deepEqual(s.map((x) => x.icon), ['prep', 'due'])
  assert.equal(suggestionsNow({ events: [ev('Lunch', 12, 0, 60)], now: at(9), view: 'all', dismissed: [] }).length, 0)
})

test('reminders due today: only today, only the lists the view shows', async () => {
  const { dueTodayCount } = await import('../src/shared/suggestions.ts')
  const { existingList } = await import('../src/shared/reminderList.ts')
  const now = new Date(2026, 11, 4, 19, 0).getTime()
  const at = (d: number, h: number) => new Date(2026, 11, d, h, 0).getTime()
  const items = [
    { due: at(3, 9), list: 'School' }, // overdue from yesterday
    { due: at(4, 21), list: 'Personal' }, // today, another list
    { due: at(5, 9), list: 'School' }, // tomorrow
    { list: 'School' }, // no date
  ]
  assert.equal(dueTodayCount(items, ['School'], now, existingList), 0)
  assert.equal(dueTodayCount(items, [''], now, existingList), 1)
  assert.equal(dueTodayCount(items, ['personal'], now, existingList), 1)
  assert.equal(dueTodayCount(items, [], now, existingList), 0)
})
