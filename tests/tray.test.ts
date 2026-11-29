import { test } from 'node:test'
import assert from 'node:assert/strict'
import { prettyAccel, trayChips, trayIconFile, trayIconState, trayStatus } from '../src/shared/tray.ts'

test('menu bar icon: listening beats muted beats hidden', () => {
  assert.equal(trayIconState({ phase: 'listening', muted: true, hidden: true }), 'listening')
  assert.equal(trayIconState({ phase: 'idle', muted: true, hidden: true }), 'muted')
  assert.equal(trayIconState({ phase: 'speaking', muted: false, hidden: true }), 'hidden')
  assert.equal(trayIconState({ phase: 'thinking', muted: false, hidden: false }), 'idle')
  assert.equal(trayIconFile('idle'), 'trayTemplate')
  assert.equal(trayIconFile('muted'), 'tray-mutedTemplate')
})

test('status line: activity, then what is coming up, then muted/hidden, then Ready', () => {
  assert.equal(trayStatus({ phase: 'listening', muted: true, hidden: false, live: 'Standup · in 4m' }), 'Listening…')
  assert.equal(trayStatus({ phase: 'idle', muted: true, hidden: false, live: 'Standup · in 4m' }), 'Standup · in 4m')
  assert.equal(trayStatus({ phase: 'idle', muted: true, hidden: true }), 'Muted · Hidden')
  assert.equal(trayStatus({ phase: 'idle', muted: false, hidden: true }), 'Hidden')
  assert.equal(trayStatus({ phase: 'idle', muted: false, hidden: false }), 'Ready')
  assert.equal(trayStatus({ phase: 'idle', muted: false, hidden: false, helperReady: false }), 'Starting…')
})

test('chips: unsent words first, then the next event or your day, then the weather; at most three', () => {
  const now = Date.parse('2026-11-28T10:00:00Z')
  const chips = trayChips({ parked: 'remind me to call the dentist about the appointment', nextEvent: { title: 'Design review', start: now + 3600_000 }, now })
  assert.deepEqual(chips.map((c) => c.key), ['draft', 'event', 'weather'])
  assert.equal(chips[0].action, 'draft')
  assert.ok(chips[0].label.length <= 24, chips[0].label)
  assert.match(chips[1].ask ?? '', /Design review/)
  assert.deepEqual(trayChips({ now }).map((c) => c.key), ['today', 'weather'])
  // An event that ended long ago or is days away is not suggested.
  assert.deepEqual(trayChips({ nextEvent: { title: 'Old', start: now - 3600_000 }, now }).map((c) => c.key), ['today', 'weather'])
})

test('shortcuts are written the macOS way', () => {
  assert.equal(prettyAccel('Alt+Space'), '⌥Space')
  assert.equal(prettyAccel('Alt+Shift+Space'), '⌥⇧Space')
  assert.equal(prettyAccel('Shift+Alt+Space'), '⌥⇧Space')
  assert.equal(prettyAccel('Command+,'), '⌘,')
  assert.equal(prettyAccel('CommandOrControl+Shift+k'), '⇧⌘K')
  assert.equal(prettyAccel('Command+Plus'), '⌘+')
  assert.equal(prettyAccel(''), '')
})
