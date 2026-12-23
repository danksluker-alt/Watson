import assert from 'node:assert/strict'
import test from 'node:test'
import { duetAsk, duetMessages, duetReply, linksIn } from '../src/shared/duetApp.ts'
import { controls } from '../src/shared/agentWatch.ts'
import { hangApp } from '../src/shared/partner.ts'

const items = [
  { mine: false, d: 'Claude, 2:30 PM, 38 of 1,041', v: 'Morning! Two things today.' },
  { mine: true, d: 'You: ok, move the dentist, please, 39 of 1,041', v: '2:31 PM' },
  { mine: false, d: '2:31 PM and the rest, 40 of 1,041', v: 'Done.' },
  { mine: false, d: 'Claude, 2:32 PM, 1,041 of 1,041', v: 'It is on Friday at 3.' },
]

test('messages: yours from the label, Claude’s from the value, with their place', () => {
  const m = duetMessages(items)
  assert.deepEqual(m[1], { mine: true, text: 'ok, move the dentist, please', n: 39 })
  assert.deepEqual(m[3], { mine: false, text: 'It is on Friday at 3.', n: 1041 })
})

test('messages come in any order: their place in the chat decides', () => {
  const m = duetMessages([items[3], items[0], items[2], items[1]])
  assert.deepEqual(m.map((x) => x.n), [38, 39, 40, 1041])
  assert.equal(duetReply(m, 'ok, move the dentist, please'), 'Done.\n\nIt is on Friday at 3.')
})

test('the reply is everything after your newest words, null before they show', () => {
  const m = duetMessages(items)
  assert.equal(duetReply(m, 'OK, move the dentist, please'), 'Done.\n\nIt is on Friday at 3.')
  assert.equal(duetReply(m, 'Book a table'), null)
  assert.equal(duetReply([...m, { mine: true, text: 'ok, move the dentist, please again' }], 'ok, move the dentist, please again'), '')
})

test('an approval card: no first, extras dropped, nothing without buttons', () => {
  const a = duetAsk({ headline: 'Let Claude use Reminders?', lines: ['Let Claude use Reminders?', 'Adds “Milk”.', 'Allow Once'], buttons: ['Allow Once', 'Show details', 'Deny'] })
  assert.deepEqual(a?.buttons, ['Deny', 'Allow Once'])
  assert.equal(a?.message, 'Adds “Milk”.')
  assert.equal(duetAsk({ headline: 'You allowed this', lines: [], buttons: [] }), null)
  assert.equal(duetAsk(null), null)
})

test('links, control and where the app hangs', () => {
  assert.deepEqual(linksIn('See https://a.com/x. and (https://b.com) http://c.com'), ['https://a.com/x', 'https://b.com'])
  const base = { bundleId: 'com.anthropic.aibo.macOS', layer: 1, w: 0, h: 0, screenW: 1, screenH: 1 }
  assert.equal(controls({ ...base, control: true }), true)
  assert.equal(controls(base), false)
  const work = { x: 0, y: 30, width: 1440, height: 840 }
  const notch = { x: 645, y: 0, width: 150, height: 30 }
  const one = hangApp(notch, work, false)
  assert.equal(one.app.x + one.app.width / 2, 720)
  assert.ok(one.app.y > 30 && one.app.y + one.app.height <= 870)
  const two = hangApp(notch, work, true)
  assert.ok(two.watson!.x >= 0 && two.watson!.x + two.watson!.width < two.app.x && two.app.x + two.app.width <= 1440)
})
