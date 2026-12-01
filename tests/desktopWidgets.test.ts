import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { findMacWidget, widgetLabel, widgetsText, widgetText, type DesktopWidget } from '../src/main/desktopWidgets.ts'

// Window names as macOS gives them for desktop widgets (see tests/fixtures/desktop-widgets.json).
const fixture: DesktopWidget[] = JSON.parse(fs.readFileSync(new URL('./fixtures/desktop-widgets.json', import.meta.url), 'utf8'))

test('kind names that are already readable stay as they are', () => {
  assert.equal(widgetLabel('To-do'), 'To-do')
  assert.equal(widgetLabel('Up Next'), 'Up Next')
  assert.equal(widgetLabel('Recently Played'), 'Recently Played')
})

test('bundle-style kind names become the app name', () => {
  assert.equal(widgetLabel('com.apple.stocks::com.apple.stocks.widget:detail'), 'Stocks')
  assert.equal(widgetLabel('com.apple.weather::com.apple.weather.widget:com.apple.weather'), 'Weather')
  assert.equal(widgetLabel('com.example.myBank'), 'My Bank')
})

test('a widget without a name (no Screen Recording permission) is just "Widget"', () => {
  assert.equal(widgetLabel(''), 'Widget')
  assert.equal(widgetLabel('  '), 'Widget')
})

test('the model gets the names numbered like the picture', () => {
  const t = widgetsText(fixture.map((w) => w.name))
  assert.match(t, /^Desktop widgets \(5\)/)
  assert.match(t, /\n1\. Stocks\n2\. Weather\n3\. Up Next\n4\. To-do\n5\. Announcements\n/)
  assert.match(t, /Read only/)
})

test('asked about one app: told to find that widget, or say it is not there', () => {
  const t = widgetsText(['To-do'], 'Canvas')
  assert.match(t, /asked about Canvas/)
  assert.match(t, /If none of these is Canvas, say so/)
  assert.match(t, /never say you couldn't find a widget labelled Canvas/)
  assert.match(t, /widget kinds .* not app names/)
})

test('one widget picked in the dashboard: its name, read only', () => {
  const t = widgetText('To-do', new Date(2026, 10, 29, 15, 0))
  assert.match(t, /^Desktop widget: To-do/)
  assert.match(t, /Right now it is Sunday, November 29, 2026/)
  assert.match(t, /past due/)
  assert.match(t, /Read only/)
})

test('a widget is found by its app or name only when exactly one fits', () => {
  assert.equal(findMacWidget(fixture, 'Stocks')?.id, 46)
  assert.equal(findMacWidget(fixture, 'up next')?.id, 48)
  assert.equal(findMacWidget(fixture, 'weather')?.id, 47)
  // Canvas's widget is named by its kind ("To-do"), not the app: no guess.
  assert.equal(findMacWidget(fixture, 'Canvas'), null)
  assert.equal(findMacWidget(fixture, ''), null)
})

test('a widget found by its words answers without a picture; unclear or wordless ones still send it', async () => {
  const { widgetFromWords, widgetsText } = await import('../src/main/desktopWidgets.ts')
  const ws = [
    { name: 'To-do', text: 'Canvas\nEssay - Cell Structure\nFri 11:59 PM' },
    { name: 'com.robinhood.release.Robinhood::Portfolio', text: 'Robinhood\nInvesting\n$12,480.55\n+$256.10 (2.10%) Today' },
    { name: 'Photos', text: '' },
  ]
  const t = widgetFromWords(ws, 'Robinhood')
  assert.ok(t && t.includes('$12,480.55') && t.includes('Robinhood'), t ?? 'null')
  assert.equal(widgetFromWords(ws, 'Photos'), null)
  assert.equal(widgetFromWords(ws, 'Spotify'), null)
  assert.equal(widgetFromWords(ws, undefined), null)
  assert.ok(widgetsText(['To-do', 'Photos'], undefined, new Date(), ['Canvas\nEssay', '']).includes('reads: “Canvas · Essay”'))
})
