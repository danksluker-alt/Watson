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
