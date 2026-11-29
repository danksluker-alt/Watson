import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MAX_TILES, pickTiles, tileKey } from '../src/shared/tiles.ts'
import type { Block, HistoryTurn, WeatherData } from '../src/shared/types.ts'

const weather = (place: string, here = false): Block => ({ type: 'weather', data: { place, here, unit: 'F', now: { temp: 50, feelsLike: 48, code: 1, isDay: true, humidity: 40, wind: 5 }, today: { high: 55, low: 40, rainChance: 0 }, hourly: [], daily: [] } as WeatherData })
const stock = (symbol: string): Block => ({ type: 'stock', data: { symbol, name: symbol, currency: 'USD', price: 1, change: 0, changePct: 0, range: '1D', points: [], source: 'x' } })
let n = 0
const turn = (...blocks: Block[]): HistoryTurn => ({ id: String(++n), at: n, mode: 'text', you: 'question?', watson: 'answer', title: 'A title', blocks })

test('only widget kinds become tiles: no lists, files, automations, timers, tables, hand-offs or choices', () => {
  const turns = [
    turn({ type: 'list', items: [{ title: 'README.md' }] }),
    turn({ type: 'table', columns: ['a'], rows: [['b']] }),
    turn({ type: 'timers', data: { items: [] } }),
    turn({ type: 'text', markdown: 'hi' }),
    turn(weather('Lisbon'), { type: 'calendar', data: { range: 'today', title: 'Today', days: [] } }),
    turn({ type: 'battery', data: { percent: 80, charging: false, onAC: false, state: 'discharging' } }),
  ]
  assert.deepEqual(pickTiles(turns).map((t) => t.key), ['battery', 'weather:lisbon', 'calendar'])
  assert.equal(tileKey({ type: 'automations', data: { items: [] } } as unknown as Block), null)
})

test('the newest of each: weather per city, a stock per symbol; "here" follows the Mac', () => {
  const old = weather('Lisbon')
  const newer = weather('Lisbon')
  const turns = [turn(old), turn(stock('AAPL')), turn(newer), turn(weather('Provo', true)), turn(stock('aapl'))]
  const tiles = pickTiles(turns)
  assert.deepEqual(tiles.map((t) => t.key), ['stock:AAPL', 'weather:here', 'weather:lisbon'])
  assert.equal(tiles[2].block, newer)
})

test('removed tiles stay removed, and there are at most eight', () => {
  const turns = Array.from({ length: 12 }, (_, i) => turn(stock(`S${i}`)))
  assert.equal(pickTiles(turns).length, MAX_TILES)
  assert.ok(!pickTiles(turns, ['stock:S11']).some((t) => t.key === 'stock:S11'))
})

// ---- The user-arranged layout ----

import { addWidget, defaultLayout, fitSize, matchWidgets, moveWidget, normalizeLayout, removeWidget, resizeWidget, editWidget, seedLayout, widgetKey } from '../src/shared/tiles.ts'
import type { DashWidget } from '../src/shared/types.ts'

const here = (place: string): Block => {
  const b = weather(place, true)
  return b
}

test('a new install starts with weather here, calendar, reminders, a world clock and the battery', () => {
  const l = seedLayout([], [], 'Denver')
  assert.deepEqual(l.map((w) => widgetKey(w)), ['weather:here', 'calendar', 'reminders', 'clock', 'battery'])
  assert.equal(new Set(l.map((w) => w.id)).size, l.length)
  assert.deepEqual(defaultLayout().map((w) => w.kind), l.map((w) => w.kind))
})

test('the first layout is what the section showed, minus removed tiles and the stale time-zone city', () => {
  const turns = [
    turn(weather('Denver')), // asked once with the old time-zone default
    turn(stock('AAPL')),
    turn({ type: 'clock', data: { cities: [{ name: 'Local', timeZone: 'America/Denver' }, { name: 'Tokyo', timeZone: 'Asia/Tokyo' }, { name: 'London', timeZone: 'Europe/London' }] } }),
    turn(weather('Lisbon')),
    turn(here('Highland')),
    turn(weather('Highland')), // the city the Mac is in, by name: shows once, as "here"
    turn({ type: 'battery', data: { percent: 100, charging: false, onAC: true, state: 'charged' } }),
  ]
  const l = seedLayout(turns, ['weather:lisbon'], 'Denver')
  assert.deepEqual(l.map((w) => widgetKey(w)), ['battery', 'weather:here', 'clock', 'stock:AAPL'])
  assert.deepEqual(l.find((w) => w.kind === 'clock')!.params, { cities: 'Tokyo,London' })
  assert.ok(l.every((w) => w.size === 'small'))
  // Without a "here" weather the named city stays (it may have been asked for).
  assert.ok(seedLayout([turn(weather('Denver'))], [], 'Denver').some((w) => widgetKey(w) === 'weather:denver'))
  // Everything removed: the defaults.
  assert.equal(seedLayout([turn(stock('AAPL'))], ['stock:AAPL'], 'Denver').length, 5)
})

test('add, remove, reorder, resize and edit', () => {
  let l: DashWidget[] = [
    { id: 'a', kind: 'weather', params: {}, size: 'small' },
    { id: 'b', kind: 'calendar', params: {}, size: 'small' },
  ]
  l = addWidget(l, { id: 'c', kind: 'stock', params: { symbol: 'TSLA' }, size: 'medium' })
  assert.deepEqual(l.map((w) => w.id), ['a', 'b', 'c'])
  l = addWidget(l, { id: 'd', kind: 'battery', params: {}, size: 'large' }, 0)
  assert.equal(l[0].id, 'd')
  assert.equal(l[0].size, 'medium', 'battery has no large size')
  l = moveWidget(l, 'd', 3)
  assert.deepEqual(l.map((w) => w.id), ['a', 'b', 'c', 'd'])
  l = moveWidget(l, 'c', 0)
  assert.deepEqual(l.map((w) => w.id), ['c', 'a', 'b', 'd'])
  l = resizeWidget(l, 'a', 'large')
  assert.equal(l.find((w) => w.id === 'a')!.size, 'large')
  l = resizeWidget(l, 'd', 'large')
  assert.equal(l.find((w) => w.id === 'd')!.size, 'medium')
  l = editWidget(l, 'a', { location: 'Tokyo' })
  assert.equal(widgetKey(l.find((w) => w.id === 'a')!), 'weather:tokyo')
  l = removeWidget(l, 'b')
  assert.deepEqual(l.map((w) => w.id), ['c', 'a', 'd'])
  assert.equal(fitSize('clock', 'large'), 'medium')
  assert.equal(fitSize('timers', 'nonsense'), 'small')
})

test('finding widgets to remove: by kind, by city, by symbol', () => {
  const l: DashWidget[] = [
    { id: 'a', kind: 'weather', params: {}, size: 'small' },
    { id: 'b', kind: 'weather', params: { location: 'Tokyo' }, size: 'medium' },
    { id: 'c', kind: 'stock', params: { symbol: 'TSLA' }, size: 'small' },
    { id: 'd', kind: 'clock', params: { cities: 'London' }, size: 'small' },
  ]
  assert.deepEqual(matchWidgets(l, 'clock').map((w) => w.id), ['d'])
  assert.deepEqual(matchWidgets(l, 'weather', { location: 'tokyo' }).map((w) => w.id), ['b'])
  assert.deepEqual(matchWidgets(l, 'weather').map((w) => w.id), ['a', 'b'])
  assert.deepEqual(matchWidgets(l, 'stock', { symbol: 'aapl' }).map((w) => w.id), [])
})

test('a saved layout is checked: unknown kinds, bad sizes and repeated ids are fixed', () => {
  const l = normalizeLayout([
    { id: 'x', kind: 'weather', params: { location: ' Tokyo ', bogus: 3 }, size: 'large' },
    { id: 'x', kind: 'clock', params: {}, size: 'large' },
    { id: 'y', kind: 'macWidget', params: {}, size: 'small' },
    null,
    'nope',
  ])
  assert.equal(l.length, 2)
  assert.deepEqual(l[0].params, { location: 'Tokyo' })
  assert.equal(l[1].size, 'medium')
  assert.notEqual(l[1].id, 'x')
  assert.deepEqual(normalizeLayout(undefined), [])
})

test('a website widget keeps a long address (after sign-in pages have long query strings)', () => {
  const url = `https://school.example.com/courses/123/assignments?filter=todo&session=${'x'.repeat(300)}`
  const [w] = normalizeLayout([{ id: 'w1', kind: 'web', params: { url, name: 'n'.repeat(200) } }])
  assert.equal(w.params.url, url)
  assert.equal(w.params.name.length, 120)
})
