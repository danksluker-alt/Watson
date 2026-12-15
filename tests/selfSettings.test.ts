import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planSelfSetting } from '../src/shared/selfSettings.ts'

const ok = (name: string, value: string, now = {}) => {
  const r = planSelfSetting(name, value, now)
  assert.ok('patch' in r, `${name}=${value}: ${'error' in r ? r.error : ''}`)
  return r as { patch: Record<string, unknown>; said: string }
}

test('Watson changes his own settings by name and plain words', () => {
  assert.deepEqual(ok('light', 'bright').patch, { lightIntensity: 'vivid' })
  assert.deepEqual(ok('shape', 'notch').patch, { pillShape: 'notch' })
  assert.deepEqual(ok('Wake word', 'off').patch, { wakeWord: false })
  assert.deepEqual(ok('accent', 'violet').patch, { accent: 'purple' })
  assert.deepEqual(ok('hat', 'no hat').patch, { faceHat: 'none' })
  assert.deepEqual(ok('music_app', 'Apple Music').patch, { musicApp: 'music' })
  assert.deepEqual(ok('live_wait', '2 minutes').patch, { liveIdleSeconds: 120 })
  assert.deepEqual(ok('live_wait', '5').patch, { liveIdleSeconds: 10 })
  assert.deepEqual(ok('surprises', 'toggle', { delight: true }).patch, { delight: false })
  assert.deepEqual(ok('home_city', 'Lisbon').patch, { homeCity: 'Lisbon' })
  assert.deepEqual(ok('home_city', 'automatic').patch, { homeCity: '' })
})

test('anything outside the safe list, or an unknown value, is refused with the choices', () => {
  const key = planSelfSetting('api key', 'abc', {})
  assert.ok('error' in key && /can't change/.test(key.error))
  const bad = planSelfSetting('light', 'purple', {})
  assert.ok('error' in bad && /subtle, normal, vivid/.test(bad.error))
})
