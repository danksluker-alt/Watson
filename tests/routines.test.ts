import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cleanRoutine, defaultBrief, findRoutine, makeStep, matchRoutine, normalizePhrase } from '../src/shared/routines.ts'

const brief = defaultBrief(0)
const wind = cleanRoutine({ name: 'Wind down', phrases: ['Time to relax'], steps: [makeStep('dark_mode'), makeStep('volume', true, { value: '20' })] }, 'r2')
const all = [brief, wind]

test('phrases are normalized: case, punctuation, "hey", "please", the name Watson', () => {
  assert.equal(normalizePhrase('Good morning, Watson!'), 'good morning')
  assert.equal(normalizePhrase('Hey Watson, brief me please.'), 'brief me')
  assert.equal(normalizePhrase('Watson'), '')
  assert.equal(normalizePhrase('  Daily   Brief?? '), 'daily brief')
})

test('a key phrase on its own runs its routine', () => {
  assert.equal(matchRoutine('Good morning Watson', all)?.name, 'Daily brief')
  assert.equal(matchRoutine('good morning', all)?.name, 'Daily brief')
  assert.equal(matchRoutine('Brief me.', all)?.name, 'Daily brief')
  assert.equal(matchRoutine('daily brief', all)?.name, 'Daily brief')
  assert.equal(matchRoutine('run my daily brief', all)?.name, 'Daily brief')
  assert.equal(matchRoutine('Time to relax', all)?.name, 'Wind down')
  assert.equal(matchRoutine('start wind down', all)?.name, 'Wind down')
})

test('small mishearings of a longer phrase still match', () => {
  assert.equal(matchRoutine('good mornin watson', all)?.name, 'Daily brief')
  assert.equal(matchRoutine('time to relaks', all)?.name, 'Wind down')
})

test('more words than the phrase go to the model', () => {
  assert.equal(matchRoutine('brief me on the stock market', all), null)
  assert.equal(matchRoutine('good morning, what is the weather in Tokyo', all), null)
  assert.equal(matchRoutine('brief', all), null)
  assert.equal(matchRoutine('Watson', all), null)
  assert.equal(matchRoutine('', all), null)
})

test('routines are found loosely by name', () => {
  assert.equal(findRoutine('my daily briefing', all)?.id, brief.id)
  assert.equal(findRoutine('the wind down routine', all)?.id, wind.id)
  assert.equal(findRoutine('nope', all), null)
})

test('the default brief: essentials on, extras off, no schedule', () => {
  const on = brief.steps.filter((s) => s.enabled).map((s) => s.kind)
  const off = brief.steps.filter((s) => !s.enabled).map((s) => s.kind)
  assert.deepEqual(on, ['greeting', 'weather', 'calendar', 'reminders', 'news'])
  assert.deepEqual(off, ['stocks', 'sports', 'quote', 'mail'])
  assert.equal(brief.schedule.enabled, false)
  const news = brief.steps.find((s) => s.kind === 'news')!
  assert.deepEqual(news.topics, ['top'])
  assert.deepEqual(news.sources, ['bbc', 'npr'])
})

test('cleanRoutine drops unknown steps, bad values and duplicate phrases', () => {
  const r = cleanRoutine(
    {
      name: '  Focus  ',
      phrases: ['Focus time', 'focus time!', '', 'Watson'],
      steps: [
        { id: 'a', kind: 'news', enabled: true, topics: ['tech', 'gossip' as never], sources: ['nyt', 'tabloid'], count: 99 },
        { id: 'b', kind: 'launch_rockets' as never, enabled: true },
        { id: 'c', kind: 'stocks', enabled: true, symbols: ['aapl', 'AAPL', ''] },
        { id: 'd', kind: 'sports', enabled: false, league: 'curling', team: 'Rams' },
      ],
      schedule: { enabled: true, time: '7:05', repeat: 'hourly' as never },
    },
    'fallback',
  )
  assert.equal(r.id, 'fallback')
  assert.equal(r.name, 'Focus')
  assert.deepEqual(r.phrases, ['Focus time'])
  assert.deepEqual(r.steps.map((s) => s.kind), ['news', 'stocks', 'sports'])
  assert.deepEqual(r.steps[0].topics, ['tech'])
  assert.deepEqual(r.steps[0].sources, ['nyt'])
  assert.equal(r.steps[0].count, 10)
  assert.deepEqual(r.steps[1].symbols, ['AAPL'])
  assert.equal(r.steps[2].league, 'nfl')
  assert.equal(r.steps[2].enabled, false)
  assert.deepEqual(r.schedule, { enabled: true, time: '07:05', repeat: 'daily' })
})
