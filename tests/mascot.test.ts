import assert from 'node:assert/strict'
import { test } from 'node:test'
import { gaze, moodOf, MOVING } from '../src/shared/mascot.ts'

test('the face says what needs the user first, then what Watson is doing', () => {
  assert.equal(moodOf({ phase: 'idle' }), 'rest')
  assert.equal(moodOf({ phase: 'listening' }), 'listen')
  assert.equal(moodOf({ phase: 'thinking' }), 'think')
  assert.equal(moodOf({ phase: 'thinking', modeColor: '#f80' }), 'mode')
  assert.equal(moodOf({ phase: 'speaking', needsYou: true }), 'ok')
  assert.equal(moodOf({ phase: 'idle', error: true, needsYou: true }), 'error')
  assert.equal(moodOf({ phase: 'idle', hidden: true, error: true }), 'sleep')
  assert.equal(moodOf({ phase: 'idle', tone: 'greet' }), 'hello')
  assert.equal(moodOf({ phase: 'idle', tone: 'done' }), 'done')
  assert.equal(moodOf({ phase: 'idle', working: true, musicPlaying: true }), 'wait')
  assert.equal(moodOf({ phase: 'idle', musicPlaying: true }), 'music')
  assert.ok(!MOVING.has('rest') && !MOVING.has('music') && MOVING.has('speak'))
})

test('eyes follow a pointer that is near, and rest when it is far', () => {
  assert.deepEqual(gaze(300, 0), { x: 0, y: 0 })
  assert.deepEqual(gaze(120, 0), { x: 1, y: 0 })
  assert.deepEqual(gaze(0, -30), { x: 0, y: -0.5 })
})
