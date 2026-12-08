import { test } from 'node:test'
import assert from 'node:assert/strict'
import { atRest, between, easeDown, easeUp, veilBounds } from '../src/main/veil.ts'

const display = { x: 0, y: 0, width: 1512, height: 982 }
const win = { x: 376, y: 33, width: 760, height: 720 }

test('hidden: the island’s top centre goes to the top centre of its display (the camera)', () => {
  // Pill at the top: island 4 pt below the window top, centred at 380.
  const b = veilBounds(display, win, { centerX: 380, dir: 'down' }, 4, 38)
  assert.equal(b.x + 380, 756)
  assert.equal(b.y + 4, 0)
  assert.equal(b.width, 760)
})

test('a pill near the bottom (opening upward) still travels to the top centre', () => {
  const b = veilBounds(display, { ...win, y: 230 }, { centerX: 120, dir: 'up' }, 4, 38)
  assert.equal(b.x + 120, 756)
  assert.equal(b.y + (720 - 4 - 38), 0)
})

test('on a second display, its own top centre', () => {
  const ext = { x: 1512, y: -300, width: 2560, height: 1440 }
  const b = veilBounds(ext, win, { centerX: 380, dir: 'down' }, 4, 38)
  assert.equal(b.x + 380, 1512 + 1280)
  assert.equal(b.y + 4, -300)
})

test('easing starts at 0 and ends at 1; coming down settles with a little spring', () => {
  for (const e of [easeUp, easeDown]) {
    assert.ok(Math.abs(e(0)) < 1e-9)
    assert.ok(Math.abs(e(1) - 1) < 1e-9)
  }
  assert.ok([0.6, 0.7, 0.8, 0.9].some((t) => easeDown(t) > 1), 'no settle')
  assert.deepEqual(between({ x: 0, y: 0, width: 1, height: 1 }, { x: 100, y: -50, width: 760, height: 720 }, 0.5), { x: 50, y: -25, width: 760, height: 720 })
})

test('at rest only when nothing needs the user', () => {
  const idle = { phase: 'idle', panel: null, confirm: null, error: null, notice: null, ringing: null, draft: null, expanded: false, reply: '', arranging: false } as never
  assert.equal(atRest(idle), true)
  assert.equal(atRest({ ...(idle as object), phase: 'listening' } as never), false)
  // An agent's answer open in the notch is being read: a hidden Watson stays down.
  assert.equal(atRest({ ...(idle as object), agentTalk: { step: 'answered', open: true } } as never), false)
  assert.equal(atRest({ ...(idle as object), agentTalk: { step: 'answered', open: false } } as never), true)
  assert.equal(atRest({ ...(idle as object), agentCall: { step: 'live' } } as never), false)
  assert.equal(atRest({ ...(idle as object), confirm: { id: '1' } } as never), false)
  assert.equal(atRest({ ...(idle as object), ringing: { id: 't' } } as never), false)
  assert.equal(atRest({ ...(idle as object), homeAttached: true } as never), false)
})

test('a hidden Watson comes down for the toolbox and the teleprompter', () => {
  const idle = { phase: 'idle', panel: null, confirm: null, error: null, notice: null, ringing: null, draft: null, expanded: false, reply: '', arranging: false }
  assert.equal(atRest({ ...idle, toolbox: true } as never), false)
  assert.equal(atRest({ ...idle, prompter: { v: 1, title: '' } } as never), false)
})
