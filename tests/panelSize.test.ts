import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PANEL_H, PANEL_MIN_H, pageHeight } from '../src/shared/panelSize.ts'

test('a height per page: full for big pages, less for small ones, never below the minimum', () => {
  assert.equal(pageHeight('today'), PANEL_H)
  assert.equal(pageHeight('chat'), PANEL_H)
  assert.ok(pageHeight('timer') < pageHeight('calendar') && pageHeight('calendar') < PANEL_H)
  // Calendar, Reminders, Notifications and Clipboard share one height (the panel stays put between them).
  assert.ok(['reminders', 'alerts', 'clipboard'].every((t) => pageHeight(t) === pageHeight('calendar')))
  assert.ok(pageHeight('timer') >= PANEL_MIN_H)
  assert.equal(pageHeight('anything-else'), PANEL_H)
})

test('Today frames its widgets: four or fewer = one row shorter', async () => {
  const { gridRows, GRID_ROW } = await import('../src/shared/panelSize.ts')
  assert.equal(gridRows(4, false), 1)
  assert.equal(gridRows(4, true), 2)
  assert.equal(gridRows(3, true), 1)
  assert.equal(gridRows(5, false), 2)
  assert.equal(pageHeight('today', 1), PANEL_H - GRID_ROW)
  assert.equal(pageHeight('today', 2), PANEL_H)
})
