import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fromWttr, wmoOf } from '../src/shared/wttr.ts'

const j = JSON.parse(fs.readFileSync(new URL('./fixtures/wttr-provo.json', import.meta.url), 'utf8'))

test('wttr.in turns into the same weather card', () => {
  const day0 = j.weather[0].date
  const now = new Date(`${day0}T10:30:00`)
  const w = fromWttr(j, 'F', 'Provo', now)
  assert.equal(w.place, 'Provo')
  assert.equal(w.now.temp, Math.round(Number(j.current_condition[0].temp_F)))
  assert.equal(w.hourly[0].time, 'Now')
  assert.equal(w.hourly[1].time, '12PM', `next point after 10:30 is noon: ${w.hourly[1].time}`)
  assert.ok(w.hourly.length >= 8 && w.hourly.length <= 12)
  assert.equal(w.daily[0].day, 'Today')
  assert.equal(w.daily.length, j.weather.length)
  assert.ok(w.daily.every((d) => d.high >= d.low))
  const c = fromWttr(j, 'C', 'Provo', now)
  assert.equal(c.now.temp, Math.round(Number(j.current_condition[0].temp_C)))
})

test('condition codes map to the ones the card draws', () => {
  assert.equal(wmoOf(113), 0)
  assert.equal(wmoOf(116), 2)
  assert.equal(wmoOf(338), 75)
  assert.equal(wmoOf(389), 95)
  assert.equal(wmoOf(296), 61)
})
