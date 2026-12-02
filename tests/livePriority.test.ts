import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pickLive, takesTurns, type Candidate } from '../src/shared/livePriority.ts'

const c = (key: string, tone: Candidate['tone'], text = key): Candidate => ({ key, tone, text })

test('the most important note stays put', () => {
  const items = [c('ev', 'event'), c('tm', 'timer', 'tea · 3:10'), c('song', 'music')]
  for (let t = 0; t < 5; t++) assert.equal(pickLive(items, t)?.key, 'tm')
  assert.ok(!takesTurns(items))
})

test('a timer in its last minute beats an AI working; an AI waiting on you beats everything', () => {
  assert.equal(pickLive([c('job', 'job'), c('tm', 'timer', 'tea · 0:42')], 0)?.key, 'tm')
  assert.equal(pickLive([c('job', 'job'), c('tm', 'timer', 'tea · 4:00')], 0)?.key, 'tm')
  assert.equal(pickLive([c('tm', 'timer', 'tea · 0:10'), c('ask', 'attention')], 0)?.key, 'ask')
  assert.equal(pickLive([c('done', 'done'), c('job', 'job')], 0)?.key, 'job')
})

test('equals take turns', () => {
  const items = [c('a', 'job'), c('b', 'job'), c('ev', 'event')]
  assert.ok(takesTurns(items))
  assert.deepEqual(
    [0, 1, 2].map((t) => pickLive(items, t)?.key),
    ['a', 'b', 'a'],
  )
  assert.equal(pickLive([], 0), null)
})

test('quiet news from an AI tool never covers your own hand-offs, timers or events', () => {
  assert.equal(pickLive([c('n', 'news'), c('j', 'job')], 0)?.key, 'j')
  assert.equal(pickLive([c('n', 'news'), c('e', 'event')], 0)?.key, 'e')
  assert.equal(pickLive([c('n', 'news'), c('m', 'music')], 0)?.key, 'n')
})
