import { test } from 'node:test'
import assert from 'node:assert/strict'
import { changeOf, changed, draftOf, fromInputs, timeRange, whenLabel } from '../src/shared/eventEdit.ts'
import type { CalEvent } from '../src/shared/types.ts'

const at = (h: number, m = 0, day = 4) => new Date(2026, 11, day, h, m).getTime()
const ev: CalEvent = { id: 'a', occ: at(9, 30), title: 'Team standup', start: at(9, 30), end: at(10), allDay: false, calendar: 'Work', color: '#0A84FF', editable: true }

test('an untouched form changes nothing', () => {
  const r = changeOf(ev, draftOf(ev))
  assert.equal(r.error, undefined)
  assert.equal(changed(r.change), false)
})

test('only what changed is sent', () => {
  const d = { ...draftOf(ev), title: 'Standup', start: '10:00', end: '10:30' }
  const r = changeOf(ev, d)
  assert.deepEqual(r.change, { title: 'Standup', start: at(10), end: at(10, 30) })
})

test('a move to another calendar', () => {
  assert.deepEqual(changeOf(ev, { ...draftOf(ev), calendar: 'Personal' }).change, { calendar: 'Personal' })
})

test('ending before it starts is refused; past midnight is the next day', () => {
  assert.ok(changeOf(ev, { ...draftOf(ev), start: '10:00', end: '10:00' }).error)
  const late = changeOf(ev, { ...draftOf(ev), start: '23:00', end: '01:00' })
  assert.equal(late.error, undefined)
  assert.equal(late.change.end, at(1, 0, 5))
})

test('all day: the last day counts, the end is the next midnight', () => {
  const r = changeOf(ev, { ...draftOf(ev), allDay: true, endDate: '2026-12-06' })
  assert.equal(r.change.allDay, true)
  assert.equal(r.change.start, at(0))
  assert.equal(r.change.end, at(0, 0, 7))
  const one: CalEvent = { ...ev, allDay: true, start: at(0), end: at(0, 0, 5) }
  assert.equal(draftOf(one).endDate, '2026-12-04')
  assert.equal(changed(changeOf(one, draftOf(one)).change), false)
})

test('a blank title or unreadable date is refused', () => {
  assert.ok(changeOf(ev, { ...draftOf(ev), title: '  ' }).error)
  assert.ok(changeOf(ev, { ...draftOf(ev), date: 'soon' }).error)
  assert.ok(Number.isNaN(fromInputs('2026-12-04', 'noon')))
})

test('rows read naturally', () => {
  assert.equal(timeRange(ev), '9:30 – 10 AM')
  assert.equal(timeRange({ start: at(11, 30), end: at(13), allDay: false }), '11:30 AM – 1 PM')
  assert.equal(timeRange({ start: at(0), end: at(0, 0, 5), allDay: true }), 'All day')
  assert.equal(whenLabel(ev, at(9, 45)), 'now')
  assert.equal(whenLabel(ev, at(9, 10)), 'in 20 min')
  assert.equal(whenLabel(ev, at(7, 30)), 'in 2 h')
  assert.equal(whenLabel(ev, at(11)), '')
})

test('overlapping events sit side by side, separate ones full width', async () => {
  const { dayColumns, snapMinutes } = await import('../src/shared/eventEdit.ts')
  const a = { id: 'a', start: at(9), end: at(10) }
  const b = { id: 'b', start: at(9, 30), end: at(11) }
  const c = { id: 'c', start: at(10), end: at(10, 30) }
  const d = { id: 'd', start: at(13), end: at(14) }
  const r = Object.fromEntries(dayColumns([d, c, b, a]).map((x) => [x.e.id, `${x.col}/${x.cols}`]))
  assert.deepEqual(r, { a: '0/2', b: '1/2', c: '0/2', d: '0/1' })
  assert.equal(snapMinutes(22, 44), 30)
  assert.equal(snapMinutes(-5, 44), -0)
})

test('a timed event over several days keeps its days when only the title changes', () => {
  const start = new Date(2026, 11, 7, 9, 0).getTime()
  const end = new Date(2026, 11, 9, 17, 0).getTime()
  const e = { title: 'Conference', start, end, allDay: false, calendar: 'Work', editable: true, id: 'c1' } as CalEvent
  const { change, error } = changeOf(e, { ...draftOf(e), title: 'Big conference' })
  assert.equal(error, undefined)
  assert.deepEqual(change, { title: 'Big conference' })
})
