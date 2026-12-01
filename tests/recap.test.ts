import assert from 'node:assert/strict'
import { test } from 'node:test'
import { weeklyRecap } from '../src/shared/recap.ts'

test('last week in four numbers; nothing when the week was empty', () => {
  const now = new Date(2026, 10, 30, 9).getTime() // a Monday
  const day = (d: number) => new Date(2026, 10, 30 - d, 12).getTime()
  const turns = [1, 1, 3, 6, 9].map((d) => ({ you: 'something', at: day(d) }))
  const jobs = [
    { agent: 'Claude', at: day(2), status: 'done' },
    { agent: 'Claude', at: day(4), status: 'failed' },
    { agent: 'Grok', at: day(5), status: 'done' },
  ]
  assert.deepEqual(weeklyRecap(turns, jobs, now), [
    { label: 'Requests', value: '4' },
    { label: 'Hand-offs', value: '2/3 answered' },
    { label: 'Most asked', value: 'Claude' },
    { label: 'Days with Watson', value: '3 of 7' },
  ])
  assert.equal(weeklyRecap([{ you: 'x', at: day(0) }], [], now), null)
})
