import assert from 'node:assert/strict'
import { test } from 'node:test'
import { activeView, addCard, addable, cleanToday, defaultToday, dueLabel, moveCard, removeCard, resizeCard, setCardList, viewForFocus } from '../src/shared/today.ts'

test('every view starts with what is live and the schedule; School pins the School list', () => {
  const p = defaultToday()
  for (const v of ['all', 'school', 'work', 'personal'] as const) assert.deepEqual(p.layouts[v].slice(0, 2).map((c) => c.kind), ['now', 'events'])
  assert.equal(p.layouts.school.find((c) => c.kind === 'reminders')?.list, 'School')
  assert.equal(p.view, 'auto')
})

test('edits: move, drag onto another, resize, remove, add, pin a list', () => {
  let p = defaultToday()
  const ids = () => p.layouts.work.map((c) => c.kind)
  p = moveCard(p, 'work', 'done', -1)
  assert.deepEqual(ids().slice(2, 5), ['reminders', 'done', 'agents'])
  p = moveCard(p, 'work', 'widgets', 'now')
  assert.equal(ids()[0], 'widgets')
  p = resizeCard(p, 'work', 'widgets')
  assert.equal(p.layouts.work[0].size, 'full')
  p = removeCard(p, 'work', 'agents')
  assert.ok(!ids().includes('agents'))
  assert.ok(addable(p, 'work').includes('agents') && addable(p, 'work').includes('reminders') && !addable(p, 'work').includes('events'))
  p = addCard(p, 'work', 'reminders', 'Errands')
  p = addCard(p, 'work', 'events')
  assert.equal(p.layouts.work.filter((c) => c.kind === 'reminders').length, 2)
  assert.equal(p.layouts.work.filter((c) => c.kind === 'events').length, 1)
  const errands = p.layouts.work.find((c) => c.list === 'Errands')!
  p = setCardList(p, 'work', errands.id, '')
  assert.equal(p.layouts.work.find((c) => c.id === errands.id)?.list, undefined)
})

test('saved prefs are repaired', () => {
  const p = cleanToday({ view: 'bogus', layouts: { work: [{ id: 'a', kind: 'events', size: 'huge' }, { id: 'b', kind: 'events' }, { kind: 'nope' }, { id: 'r1', kind: 'reminders', list: ' Work ' }] }, focusViews: { ' MTC ': 'work', x: 'nowhere' } })
  assert.equal(p.view, 'auto')
  assert.deepEqual(p.layouts.work.map((c) => [c.kind, c.size, c.list ?? null]), [['events', 'half', null], ['reminders', 'half', 'Work']])
  assert.equal(p.layouts.all.length, defaultToday().layouts.all.length)
  assert.deepEqual(p.focusViews, { mtc: 'work' })
  assert.deepEqual(cleanToday(null), defaultToday())
})

test('a Focus picks the view: your own mapping, then its name', () => {
  assert.equal(viewForFocus('Work', {}), 'work')
  assert.equal(viewForFocus('School', {}), 'school')
  assert.equal(viewForFocus('Study time', {}), 'school')
  assert.equal(viewForFocus('Personal', {}), 'personal')
  assert.equal(viewForFocus('Sleep', {}), null)
  assert.equal(viewForFocus('MTC', { mtc: 'work' }), 'work')
  const p = defaultToday()
  assert.deepEqual(activeView(p, 'Work'), { view: 'work', byFocus: true })
  assert.deepEqual(activeView(p, null), { view: 'all', byFocus: false })
  assert.deepEqual(activeView({ ...p, view: 'personal' }, 'Work'), { view: 'personal', byFocus: false })
})

test('due labels', () => {
  const now = new Date('2026-12-01T15:00:00').getTime()
  assert.deepEqual(dueLabel(new Date('2026-12-01T23:59:00').getTime(), now), { text: 'Today 11:59 PM', overdue: false, soon: true })
  assert.equal(dueLabel(new Date('2026-12-02T23:59:00').getTime(), now).text, 'Tomorrow 11:59 PM')
  assert.equal(dueLabel(new Date('2026-12-04T23:59:00').getTime(), now).text, 'Friday 11:59 PM')
  assert.equal(dueLabel(new Date('2026-12-17T23:59:00').getTime(), now).text, 'Thu, Dec 17')
  assert.ok(dueLabel(new Date('2026-11-30T09:00:00').getTime(), now).overdue)
})

test('shownSizes: a half card alone on its row fills it; pairs stay halves', async () => {
  const { shownSizes } = await import('../src/shared/today.ts')
  const h = { size: 'half' as const }
  const f = { size: 'full' as const }
  assert.deepEqual(shownSizes([h, f, h, h, f]), ['full', 'full', 'half', 'half', 'full'])
  assert.deepEqual(shownSizes([h, h, h]), ['half', 'half', 'full'])
  assert.deepEqual(shownSizes([f, h, h, h, h]), ['full', 'half', 'half', 'half', 'half'])
})
