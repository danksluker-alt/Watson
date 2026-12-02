import assert from 'node:assert/strict'
import { test } from 'node:test'
import { matchMenu, menuDigest, menuLabel, menuNeedsOk, menuScore, type MenuEntry } from '../src/shared/menus.ts'

const M: MenuEntry[] = [
  { path: ['File', 'New'], enabled: true, keys: '⌘N' },
  { path: ['File', 'Export as PDF…'], enabled: true },
  { path: ['File', 'Close'], enabled: true, keys: '⌘W' },
  { path: ['Format', 'Make Plain Text'], enabled: true, keys: '⇧⌘T' },
  { path: ['Format', 'Font', 'Bold'], enabled: true, keys: '⌘B' },
  { path: ['Format', 'Font', 'Show Fonts'], enabled: true },
  { path: ['Edit', 'Bold Selection'], enabled: false },
  { path: ['View', 'Show Ruler'], enabled: true },
  { path: ['Window', 'Show Ruler'], enabled: true },
]

test('the command a request means', () => {
  assert.deepEqual(matchMenu(M, 'make plain text').map(menuLabel), ['Format → Make Plain Text (⇧⌘T)'])
  assert.deepEqual(
    matchMenu(M, 'export as pdf').map((e) => e.path.join('>')),
    ['File>Export as PDF…'],
  )
  // An exact title beats a longer one; enabled beats greyed out.
  assert.deepEqual(
    matchMenu(M, 'bold').map((e) => e.path.join('>')),
    ['Format>Font>Bold'],
  )
  // A menu named on the way narrows it.
  assert.deepEqual(
    matchMenu(M, 'Format > Font > Bold').map((e) => e.path.join('>')),
    ['Format>Font>Bold'],
  )
  assert.equal(menuScore(M[3], 'View > make plain text'), 0)
  // Two equally good: both come back (the caller asks which).
  assert.equal(matchMenu(M, 'show ruler').length, 2)
  assert.deepEqual(
    matchMenu(M, 'View > show ruler').map((e) => e.path[0]),
    ['View'],
  )
  assert.deepEqual(matchMenu(M, 'teleport'), [])
})

test('commands that close, send or delete need an OK', () => {
  assert.ok(menuNeedsOk(M[2]))
  assert.ok(menuNeedsOk({ path: ['Message', 'Send'], enabled: true }))
  assert.ok(menuNeedsOk({ path: ['Finder', 'Empty Trash…'], enabled: true }))
  assert.ok(!menuNeedsOk(M[3]))
  assert.ok(!menuNeedsOk(M[1]))
})

test('the menus as short lines, enabled only, narrowed by a word', () => {
  const d = menuDigest(M)
  assert.match(d, /^File: New \| Export as PDF… \| Close$/m)
  assert.match(d, /^Format: Make Plain Text \| Font > Bold \| Font > Show Fonts$/m)
  assert.ok(!d.includes('Bold Selection'))
  assert.equal(menuDigest(M, 'ruler'), 'View: Show Ruler\nWindow: Show Ruler')
  assert.ok(menuDigest(M, '', 40).length <= 45)
})
