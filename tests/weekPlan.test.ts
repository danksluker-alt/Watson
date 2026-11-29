import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEFAULT_RULES, parsePlanJson, validatePlan, type BusyEvent } from '../src/shared/weekPlan.ts'

// Monday, November 30 2026, 08:00 local.
const NOW = new Date(2026, 10, 30, 8, 0).getTime()
const rules = DEFAULT_RULES(NOW)
const at = (day: number, h: number, m = 0) => new Date(2026, 10, 30 + day, h, m).getTime()
const iso = (day: number, h: number, m = 0) => {
  const d = new Date(at(day, h, m))
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}
const busy: BusyEvent[] = [
  { title: 'Standup', start: at(0, 9, 30), end: at(0, 10) },
  { title: 'Review', start: at(1, 14), end: at(1, 15) },
  { title: 'Holiday', start: at(2, 0), end: at(3, 0), allDay: true },
]

test('blocks that fit are kept, sorted, with ids', () => {
  const { blocks, dropped } = validatePlan(
    [
      { title: 'Gym', start: iso(1, 18), end: iso(1, 19), why: 'three times a week' },
      { title: 'Econ study', start: iso(0, 10, 30), end: iso(0, 12, 30) },
      { title: 'All-day event is not busy time', start: iso(2, 10), end: iso(2, 11) },
    ],
    busy,
    rules,
  )
  assert.deepEqual(dropped, [])
  assert.deepEqual(blocks.map((b) => b.title), ['Econ study', 'Gym', 'All-day event is not busy time'])
  assert.deepEqual(blocks.map((b) => b.id), ['p2', 'p1', 'p3'])
  assert.equal(blocks[1].why, 'three times a week')
})

test('no overlap with events (with a buffer) or with each other', () => {
  const { blocks, dropped } = validatePlan(
    [
      { title: 'Clash', start: iso(1, 14, 30), end: iso(1, 15, 30) },
      { title: 'Too close', start: iso(0, 10, 5), end: iso(0, 11) },
      { title: 'Deep work', start: iso(3, 9), end: iso(3, 11) },
      { title: 'Overlaps deep work', start: iso(3, 10), end: iso(3, 12) },
    ],
    busy,
    rules,
  )
  assert.deepEqual(blocks.map((b) => b.title), ['Deep work'])
  assert.deepEqual(dropped.map((d) => d.why), ['clashes with an event', 'clashes with an event', 'clashes with another block'])
})

test('inside waking hours and the next 7 days, sane lengths', () => {
  const { blocks, dropped } = validatePlan(
    [
      { title: 'Late', start: iso(1, 20, 30), end: iso(1, 21, 30) },
      { title: 'Early', start: iso(1, 6), end: iso(1, 7) },
      { title: 'Past', start: iso(0, 7), end: iso(0, 7, 45) },
      { title: 'Far', start: iso(9, 10), end: iso(9, 11) },
      { title: 'Tiny', start: iso(1, 10), end: iso(1, 10, 5) },
      { title: 'Marathon', start: iso(4, 9), end: iso(4, 15) },
      { title: 'Backwards', start: iso(1, 11), end: iso(1, 10) },
      { title: '', start: iso(1, 11), end: iso(1, 12) },
      { title: 'Ok', start: iso(1, 20), end: iso(1, 21) },
    ],
    busy,
    rules,
  )
  assert.deepEqual(blocks.map((b) => b.title), ['Ok'])
  assert.equal(dropped.length, 8)
})

test('at most two new blocks a day', () => {
  const { blocks, dropped } = validatePlan(
    [
      { title: 'A', start: iso(4, 9), end: iso(4, 10) },
      { title: 'B', start: iso(4, 11), end: iso(4, 12) },
      { title: 'C', start: iso(4, 14), end: iso(4, 15) },
    ],
    busy,
    rules,
  )
  assert.deepEqual(blocks.map((b) => b.title), ['A', 'B'])
  assert.equal(dropped[0].why, 'too many that day')
})

test('the model’s JSON: a bare array, an object, fences and chatter', () => {
  assert.equal(parsePlanJson('[{"title":"x"}]').length, 1)
  assert.equal(parsePlanJson('Here you go:\n```json\n{"blocks":[{"title":"x"},{"title":"y"}]}\n```\nEnjoy!').length, 2)
  assert.deepEqual(parsePlanJson('no json'), [])
})
