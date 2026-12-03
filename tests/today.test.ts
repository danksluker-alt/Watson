import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  activeView,
  addCard,
  addable,
  addPerson,
  addView,
  calendarShown,
  cleanToday,
  defaultToday,
  dueLabel,
  focusForView,
  momentNow,
  moveCard,
  removeCard,
  removePerson,
  removeView,
  renameView,
  resizeCard,
  setCardList,
  setViewFocus,
  syncFocusViews,
  toggleCalendar,
  viewForFocus,
  viewHints,
  type CalendarKey,
} from '../src/shared/today.ts'

test('every view starts with what is live and the schedule; School pins the School list', () => {
  const p = defaultToday()
  for (const v of ['all', 'school', 'work', 'personal'] as const)
    assert.deepEqual(
      p.layouts[v].slice(0, 2).map((c) => c.kind),
      ['now', 'events'],
    )
  assert.equal(p.layouts.school.find((c) => c.kind === 'reminders')?.list, 'School')
  assert.equal(p.view, 'all')
  assert.equal(p.followFocus, true)
})

test('edits: move, drag onto another, resize, remove, add, pin a list', () => {
  let p = defaultToday()
  const ids = () => p.layouts.work.map((c) => c.kind)
  p = moveCard(p, 'work', 'people', -1)
  assert.deepEqual(ids().slice(2, 5), ['inbox', 'people', 'reminders'])
  p = moveCard(p, 'work', 'people', 'now')
  assert.equal(ids()[0], 'people')
  p = resizeCard(p, 'work', 'people')
  assert.equal(p.layouts.work[0].size, 'full')
  p = removeCard(p, 'work', 'agents')
  assert.ok(!ids().includes('agents'))
  assert.ok(addable(p, 'work').includes('agents') && addable(p, 'work').includes('reminders') && !addable(p, 'work').includes('events'))
  p = addCard(p, 'work', 'agents', undefined, 1)
  assert.equal(ids()[1], 'agents')
  p = addCard(p, 'work', 'reminders', 'Errands')
  p = addCard(p, 'work', 'events')
  assert.equal(p.layouts.work.filter((c) => c.kind === 'reminders').length, 2)
  assert.equal(p.layouts.work.filter((c) => c.kind === 'events').length, 1)
  const errands = p.layouts.work.find((c) => c.list === 'Errands')!
  p = setCardList(p, 'work', errands.id, '')
  assert.equal(p.layouts.work.find((c) => c.id === errands.id)?.list, undefined)
})

test('saved prefs are repaired', () => {
  const p = cleanToday({
    view: 'bogus',
    layouts: { work: [{ id: 'a', kind: 'events', size: 'huge' }, { id: 'b', kind: 'events' }, { kind: 'nope' }, { id: 'r1', kind: 'reminders', list: ' Work ' }] },
    focusViews: { ' MTC ': 'work', x: 'nowhere' },
  })
  assert.equal(p.view, 'all')
  assert.deepEqual(
    p.layouts.work.map((c) => [c.kind, c.size, c.list ?? null]),
    [
      ['events', 'half', null],
      ['reminders', 'half', 'Work'],
    ],
  )
  // Cards that moved out of Today (modes → Watson's face, notifications → the bell) are dropped from saved layouts.
  assert.equal(cleanToday({ layouts: { all: [{ id: 'm', kind: 'modes', size: 'full' }, { id: 'n', kind: 'alerts', size: 'half' }, { id: 'e', kind: 'events', size: 'full' }] } }).layouts.all.map((c) => c.kind).join(), 'events')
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
  // A hand pick shows while no Focus opens a view; following off, the hand pick always wins.
  assert.deepEqual(activeView({ ...p, view: 'personal' }, null), { view: 'personal', byFocus: false })
  assert.deepEqual(activeView({ ...p, view: 'personal' }, 'Work'), { view: 'work', byFocus: true })
  assert.deepEqual(activeView({ ...p, view: 'personal', followFocus: false }, 'Work'), { view: 'personal', byFocus: false })
  // A view that was removed never opens.
  assert.deepEqual(activeView(removeView(p, 'work'), 'Work'), { view: 'all', byFocus: false })
})

test('the first version (view auto, four fixed views) carries over', () => {
  const p = cleanToday({ view: 'auto', layouts: { school: [{ id: 'e', kind: 'events', size: 'full' }] }, focusViews: { mtc: 'work' } })
  assert.equal(p.followFocus, true)
  assert.deepEqual(
    p.views.map((v) => v.id),
    ['all', 'school', 'work', 'personal'],
  )
  assert.deepEqual(
    p.layouts.school.map((c) => c.kind),
    ['events'],
  )
  const hand = cleanToday({ view: 'school' })
  assert.equal(hand.view, 'school')
  assert.equal(hand.followFocus, false)
})

test('views fit the person: School and Work only when something says so; add, rename, hide, give a Focus', () => {
  assert.deepEqual(
    defaultToday(viewHints(['Home', 'Groceries', 'Family'])).views.map((v) => v.id),
    ['all', 'personal'],
  )
  assert.deepEqual(
    defaultToday(viewHints(['HIST 201 Section 004', 'MTC - Work', 'Home'])).views.map((v) => v.id),
    ['all', 'school', 'work', 'personal'],
  )
  let p = defaultToday(viewHints(['Home']))
  p = addView(p, 'Church', 'church')
  const church = p.views.at(-1)!
  assert.equal(church.name, 'Church')
  assert.equal(p.view, church.id)
  assert.deepEqual(
    p.layouts[church.id].slice(0, 2).map((c) => c.kind),
    ['now', 'events'],
  )
  // A built-in hidden earlier comes back as itself.
  p = addView(p, 'school')
  assert.ok(p.views.some((v) => v.id === 'school'))
  p = renameView(p, church.id, 'Sunday', 'heart')
  assert.equal(p.views.find((v) => v.id === church.id)?.name, 'Sunday')
  // A Focus named like your own view opens it; one set by hand moves with the view.
  assert.equal(viewForFocus('Sunday', p.focusViews, p.views), church.id)
  p = setViewFocus(p, 'school', 'Study')
  assert.equal(activeView(p, 'Study').view, 'school')
  assert.equal(focusForView(p, 'school', ['Study', 'Work']), 'Study')
  assert.equal(focusForView({ ...p, views: [...p.views, { id: 'work', name: 'Work', icon: 'work' }] }, 'work', ['Study', 'Work']), 'Work')
  p = setViewFocus(p, 'school', '')
  assert.equal(focusForView(p, 'school', []), null)
  // Everything can't go; removing a view forgets its layout, calendars and Focus.
  assert.equal(removeView(p, 'all'), p)
  p = setViewFocus(p, church.id, 'Sabbath')
  p = removeView(p, church.id)
  assert.ok(!p.views.some((v) => v.id === church.id) && !p.layouts[church.id] && !Object.values(p.focusViews).includes(church.id))
  assert.equal(p.view, 'school')
  assert.equal(removeView(p, 'school').view, 'all')
})

test('calendars per view: all by default; turning some off; everything on again = no filter', () => {
  const all: CalendarKey[] = ['apple:Home', 'apple:HIST 201', 'feed:g1']
  let p = defaultToday()
  assert.ok(all.every((k) => calendarShown(p, 'work', k)))
  p = toggleCalendar(p, 'work', 'apple:Home', all)
  p = toggleCalendar(p, 'work', 'apple:HIST 201', all)
  assert.deepEqual(p.calendars.work, ['feed:g1'])
  assert.ok(!calendarShown(p, 'work', 'apple:Home') && calendarShown(p, 'work', 'feed:g1') && calendarShown(p, 'personal', 'apple:Home'))
  p = toggleCalendar(p, 'work', 'apple:Home', all)
  p = toggleCalendar(p, 'work', 'apple:HIST 201', all)
  assert.equal(p.calendars.work, undefined)
  const saved = cleanToday({ ...p, calendars: { work: ['feed:g1', 'bogus', 'feed:g1'], nowhere: ['feed:g1'] } })
  assert.deepEqual(saved.calendars, { work: ['feed:g1'] })
})

test('people: added once by name, at most eight', () => {
  let p = defaultToday()
  p = addPerson(p, ' Mom ')
  p = addPerson(p, 'mom')
  assert.deepEqual(p.people, ['Mom'])
  for (let i = 0; i < 10; i++) p = addPerson(p, `Friend ${i}`)
  assert.equal(p.people.length, 8)
  p = removePerson(p, 'Mom')
  assert.ok(!p.people.includes('Mom'))
})

test('the moment: a class or a meeting on now (or within 10 minutes), never all-day, never put away', () => {
  const at = (h: number, m = 0) => new Date(2026, 11, 2, h, m).getTime()
  const e = (title: string, h: number, len = 50, calendar = 'Home') => ({ title, start: at(h), end: at(h) + len * 60_000, calendar })
  const events = [e('HIST 201 Section 004', 10), e('Lunch', 12), e('MTC - Work', 12, 240, 'Work'), e('Design review', 16, 60, 'Home'), { ...e('Finals week', 0, 1440), allDay: true }]
  const cls = momentNow(events, at(10, 5), 'all')!
  assert.equal(cls.kind, 'class')
  assert.equal(cls.event.title, 'HIST 201 Section 004')
  assert.ok(cls.live)
  // Ten minutes before: offered, not yet live.
  assert.equal(momentNow(events, at(9, 52), 'all')?.live, false)
  assert.equal(momentNow(events, at(9, 40), 'all'), null)
  // A work shift (by its calendar) and a review (by its title) are meetings; lunch is nothing.
  assert.equal(momentNow(events, at(13), 'all')?.kind, 'meeting')
  assert.equal(momentNow([e('Lunch', 12)], at(12, 10), 'all'), null)
  assert.equal(momentNow(events, at(16, 10), 'all')?.event.title, 'Design review')
  // In the School view anything on now is a class; put away = gone for that event.
  assert.equal(momentNow([e('Office hours', 14)], at(14, 5), 'school')?.kind, 'class')
  assert.equal(momentNow(events, at(10, 5), 'all', [cls.key]), null)
  assert.equal(cls.phase, 'live')
  // Just over (within 45 minutes): a box for homework; later, nothing.
  const after = momentNow([e('HIST 201 Section 004', 10)], at(11, 5), 'all')!
  assert.equal(after.phase, 'after')
  assert.equal(after.kind, 'class')
  assert.equal(momentNow([e('HIST 201 Section 004', 10)], at(11, 45), 'all'), null)
  assert.equal(momentNow([e('HIST 201 Section 004', 10)], at(11, 5), 'all', [after.key]), null)
  // Something on now wins over something just over.
  assert.equal(momentNow([e('HIST 201 Section 004', 10), e('Design review', 11)], at(11, 5), 'all')?.event.title, 'Design review')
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

test('For you: asks that fit the view and the hour, three at most', async () => {
  const { forYou, addWidget, widgetTitle, cleanToday, defaultToday } = await import('../src/shared/today.ts')
  const now = new Date(2026, 11, 2, 9).getTime()
  const next = { title: 'HIST 201', start: now + 3600_000 }
  const school = forYou('school', { hour: 9, overdue: 0, unread: 0, next, now })
  assert.deepEqual(
    school.map((x) => x.id),
    ['brief', 'prep', 'due'],
  )
  assert.equal(school[1].label, 'Get ready for HIST 201')
  assert.deepEqual(
    forYou('work', { hour: 14, overdue: 0, unread: 4, next: null, now }).map((x) => x.label),
    ['Sort 4 unread', 'Plan my week'],
  )
  assert.deepEqual(
    forYou('all', { hour: 20, overdue: 2, unread: 0, next: null, now }).map((x) => x.id),
    ['overdue', 'tomorrow'],
  )
  // Widgets as cards: kept with their city; unknown kinds dropped on load.
  let p = addWidget(defaultToday(), 'all', 'weather', { location: 'Lisbon' })
  const w = p.layouts.all.at(-1)!
  assert.equal(w.kind, 'widget')
  assert.equal(widgetTitle(w.widget!), 'Weather · Lisbon')
  p = cleanToday({ ...p, layouts: { all: [...p.layouts.all, { id: 'x', kind: 'widget', size: 'half', widget: { kind: 'rm -rf', params: {} } }] } })
  assert.equal(p.layouts.all.filter((c) => c.kind === 'widget').length, defaultToday().layouts.all.filter((c) => c.kind === 'widget').length + 1)
  assert.equal(p.setupDone, false)
})

test("the Mac's Focuses become views once, and Today follows them", () => {
  const p = defaultToday({ school: false, work: true })
  const a = syncFocusViews(p, ['Work', 'Do Not Disturb', 'Church', 'Sleep'])
  assert.ok(a.views.some((v) => v.name === 'Church' && v.icon === 'church'), 'a view for the Church Focus')
  assert.ok(!a.views.some((v) => v.name === 'Do Not Disturb' || v.name === 'Sleep'))
  assert.equal(a.views.filter((v) => v.id === 'work').length, 1, 'Work already had a view')
  assert.equal(a.view, p.view, 'the view on screen stays')
  assert.equal(a.followFocus, true)
  assert.equal(activeView(a, 'Church').view, a.views.find((v) => v.name === 'Church')!.id)
  // Synced once: the same list again changes nothing, and a removed view doesn't come back.
  assert.equal(syncFocusViews(a, ['Work', 'Church']), a)
  const removed = removeView(a, a.views.find((v) => v.name === 'Church')!.id)
  assert.equal(syncFocusViews(removed, ['Church']), removed)
  assert.deepEqual(cleanToday(a).syncedFocuses, a.syncedFocuses)
})

test('a card keeps its own settings when another changes; hours and replace', async () => {
  const { addWidget, cleanToday, replaceCard, replaceWithWidget, setCardHours, setCardList } = await import('../src/shared/today.ts')
  const cardsOf = (q: ReturnType<typeof cleanToday>, v: 'all') => q.layouts[v] ?? []
  let p = cleanToday(null)
  p = addWidget(p, 'all', 'weather', { location: 'Lisbon' })
  const rem = cardsOf(p, 'all').find((c) => c.kind === 'reminders')
  if (rem) p = setCardList(p, 'all', rem.id, 'Work')
  assert.ok(cardsOf(p, 'all').some((c) => c.kind === 'widget' && c.widget?.params.location === 'Lisbon'), 'the weather card lost its widget')
  const ev = cardsOf(p, 'all').find((c) => c.kind === 'events')!
  p = setCardHours(p, 'all', ev.id, 20)
  assert.equal(cardsOf(p, 'all').find((c) => c.id === ev.id)?.hours, 12)
  assert.equal(cardsOf(cleanToday(p), 'all').find((c) => c.id === ev.id)?.hours, 12, 'hours survive a reload')
  p = setCardHours(p, 'all', ev.id, null)
  assert.equal(cardsOf(p, 'all').find((c) => c.id === ev.id)?.hours, undefined)
  const at = cardsOf(p, 'all').findIndex((c) => c.id === ev.id)
  const swapped = replaceCard(p, 'all', ev.id, 'insights')
  assert.equal(cardsOf(swapped, 'all')[at]?.kind, cardsOf(p, 'all').some((c) => c.kind === 'insights') ? cardsOf(swapped, 'all')[at]?.kind : 'insights')
  const w = replaceWithWidget(p, 'all', ev.id, 'stock', { symbol: 'TSLA' })
  assert.equal(cardsOf(w, 'all')[at]?.widget?.params.symbol, 'TSLA')
  assert.ok(!cardsOf(w, 'all').some((c) => c.id === ev.id))
})

test('a card keeps the height it was dragged to; null fits it again', async () => {
  const { cleanToday, setCardHeight } = await import('../src/shared/today.ts')
  let p = cleanToday(null)
  const rem = (p.layouts.all ?? []).find((c) => c.kind === 'reminders')!
  p = setCardHeight(p, 'all', rem.id, 2000)
  assert.equal(cleanToday(p).layouts.all?.find((c) => c.id === rem.id)?.height, 1200)
  p = setCardHeight(p, 'all', rem.id, null)
  assert.equal(p.layouts.all?.find((c) => c.id === rem.id)?.height, undefined)
})

test('Today sections: group, fold, move as a block, remove the title only', async () => {
  const { defaultToday, addSection, renameSection, toggleSection, moveSection, removeSection, groupsOf, unfolded, sectionEnd, addWidget, cleanToday } = await import('../src/shared/today.ts')
  let p = defaultToday()
  p = { ...p, layouts: { ...p.layouts, all: p.layouts.all.filter((c) => c.kind !== 'section' && c.kind !== 'widget') } }
  const base = p.layouts.all.length
  p = addSection(p, 'all', '  School   stuff ')
  const s1 = p.layouts.all.at(-1)!
  assert.equal(s1.kind, 'section')
  assert.equal(s1.title, 'School stuff')
  p = addWidget(p, 'all', 'stock', { symbol: 'AAPL' }, sectionEnd(p.layouts.all, s1.id), 'small')
  p = addSection(p, 'all', 'Fun')
  const s2 = p.layouts.all.at(-1)!
  p = addWidget(p, 'all', 'weather', {}, undefined, 'wide')
  let g = groupsOf(p.layouts.all)
  assert.deepEqual(
    g.map((x) => [x.section?.title ?? null, x.cards.length]),
    [
      [null, base],
      ['School stuff', 1],
      ['Fun', 1],
    ],
  )
  // Moving "Fun" up carries its weather card along; the untitled top stays on top.
  p = moveSection(p, 'all', s2.id, -1)
  g = groupsOf(p.layouts.all)
  assert.deepEqual(
    g.map((x) => x.section?.title ?? null),
    [null, 'Fun', 'School stuff'],
  )
  assert.equal(g[1].cards[0].widget?.kind, 'weather')
  assert.equal(moveSection(p, 'all', s2.id, -1), p)
  // Folding hides the cards, never the title.
  p = toggleSection(p, 'all', s2.id)
  assert.equal(
    unfolded(p.layouts.all).some((c) => c.widget?.kind === 'weather'),
    false,
  )
  assert.ok(unfolded(p.layouts.all).some((c) => c.id === s2.id))
  p = renameSection(p, 'all', s2.id, 'Weekend')
  assert.equal(p.layouts.all.find((c) => c.id === s2.id)?.title, 'Weekend')
  assert.equal(renameSection(p, 'all', s2.id, '   '), p)
  // Kept across a save and load (title, fold, a small widget's quarter width).
  const back = cleanToday(JSON.parse(JSON.stringify(p)))
  assert.deepEqual(back.layouts.all, p.layouts.all)
  assert.equal(back.layouts.all.find((c) => c.widget?.kind === 'stock')?.size, 'quarter')
  // Removing a title keeps its cards; with them, they go too.
  const kept = removeSection(p, 'all', s1.id)
  assert.equal(kept.layouts.all.length, p.layouts.all.length - 1)
  const gone = removeSection(p, 'all', s1.id, true)
  assert.equal(gone.layouts.all.length, p.layouts.all.length - 2)
})

test('Today widgets: every widget kind, looks that fit the kind, websites need their area', async () => {
  const { defaultToday, addWidget, setWidgetLook, looksFor, lookOf, cleanToday, WIDGET_KINDS, widgetTitle } = await import('../src/shared/today.ts')
  for (const k of ['weather', 'calendar', 'reminders', 'stock', 'clock', 'battery', 'nowPlaying', 'notes', 'mail', 'timers', 'web']) assert.ok(WIDGET_KINDS.includes(k as never), k)
  assert.deepEqual(looksFor('clock'), ['small', 'medium', 'wide'])
  assert.deepEqual(looksFor('weather'), ['small', 'medium', 'large', 'wide'])
  let p = addWidget(defaultToday(), 'all', 'clock', { cities: 'Paris' }, 0, 'large')
  // A clock has no Large: it falls back to Medium.
  assert.equal(lookOf(p.layouts.all[0]), 'medium')
  p = setWidgetLook(p, 'all', p.layouts.all[0].id, 'small')
  assert.equal(p.layouts.all[0].size, 'quarter')
  assert.equal(p.layouts.all[0].tile, 'small')
  assert.equal(setWidgetLook(p, 'all', p.layouts.all[0].id, 'large').layouts.all[0].size, 'quarter')
  // A website widget keeps its long address and needs the id of its saved area.
  const url = `https://example.com/${'x'.repeat(400)}`
  const web = addWidget(defaultToday(), 'all', 'web', { url, clip: 'd1', name: 'Canvas' })
  assert.equal(web.layouts.all.at(-1)?.widget?.params.url, url)
  assert.equal(widgetTitle(web.layouts.all.at(-1)!.widget!), 'Canvas')
  assert.equal(addWidget(defaultToday(), 'all', 'web', { url }).layouts.all.length, defaultToday().layouts.all.length)
  // Only widgets are quarters; an old saved suggestion card is dropped.
  const c = cleanToday({ layouts: { all: [{ id: 'r', kind: 'reminders', size: 'quarter' }, { id: 's', kind: 'suggestion', size: 'full' }] } })
  assert.deepEqual(
    c.layouts.all.map((x) => [x.kind, x.size]),
    [['reminders', 'half']],
  )
})

test('shownSizes: small widgets share a row; a lone half still fills its row', async () => {
  const { shownSizes } = await import('../src/shared/today.ts')
  const q = { size: 'quarter' as const, kind: 'widget' as const }
  const h = { size: 'half' as const }
  const f = { size: 'full' as const }
  const sec = { size: 'full' as const, kind: 'section' as const }
  assert.deepEqual(shownSizes([q, q, q, q, h, sec, h, q]), ['quarter', 'quarter', 'quarter', 'quarter', 'full', 'full', 'half', 'quarter'])
  assert.deepEqual(shownSizes([h, f, h, h]), ['full', 'full', 'half', 'half'])
  assert.deepEqual(shownSizes([q, h, h]), ['quarter', 'half', 'full'])
})

test('moveToSection: a card dropped on a title goes to the top of that section', async () => {
  const { defaultToday, moveToSection, groupsOf } = await import('../src/shared/today.ts')
  const p = defaultToday()
  const s = p.layouts.all.find((c) => c.kind === 'section' && c.title === 'People and AIs')!
  const moved = moveToSection(p, 'all', 'reminders', s.id)
  const g = groupsOf(moved.layouts.all).find((x) => x.section?.id === s.id)!
  assert.equal(g.cards[0].id, 'reminders')
  assert.equal(moveToSection(p, 'all', s.id, null), p)
  assert.equal(moveToSection(p, 'all', 'reminders', null).layouts.all[0].id, 'reminders')
})
