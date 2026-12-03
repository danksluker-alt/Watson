import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Speaker } from '../src/main/speaker.ts'

const run = (deltas: string[]) => {
  const out: string[] = []
  const s = new Speaker((x) => out.push(x))
  for (const d of deltas) s.push(d)
  s.flush()
  return out
}

test('the first piece can end at a comma once it is about five words; the rest are sentences', () => {
  assert.deepEqual(run(['It is 71 degrees in Lisbon right now, ', 'with rain moving in tonight, so take a jacket. ', 'Tomorrow is dry.']), [
    'It is 71 degrees in Lisbon right now,',
    'with rain moving in tonight, so take a jacket.',
    'Tomorrow is dry.',
  ])
})

test('a short opener waits for more ("Sure, …" is never said alone)', () => {
  assert.deepEqual(run(['Sure, ', 'I added milk to your grocery list. ']), ['Sure, I added milk to your grocery list.'])
})
