import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanLook, eyeInk, isDark, shade, starterLook } from '../src/shared/buddy.ts'

test('a saved look is cleaned: unknown parts fall back to the agent’s starter, logo by default', () => {
  assert.deepEqual(cleanLook(undefined, 'muse'), starterLook('muse'))
  assert.equal(cleanLook({ style: 'buddy', shape: 'pyramid', color: 'red', eyes: 'specs' }, 'duet').shape, 'cloud')
  const l = cleanLook({ style: 'buddy', shape: 'frog', color: '#93DB3A', eyes: 'specs', extra: 'helmet' })
  // A look saved before textures existed keeps its fuzz.
  assert.deepEqual(l, { style: 'buddy', shape: 'frog', color: '#93DB3A', eyes: 'specs', extra: 'helmet', texture: 'plush', eyeColor: 'auto' })
  assert.equal(starterLook('nobody').shape, 'capsule')
  const m = cleanLook({ style: 'buddy', shape: 'ball', texture: 'metal', eyeColor: '#7cf7c8' })
  assert.equal(m.texture, 'metal')
  assert.equal(m.eyeColor, '#7CF7C8')
  assert.equal(cleanLook({ eyeColor: 'red', texture: 'velvet' }, 'grok').texture, 'glossy')
})

test('eye colour: chosen, else whatever shows on the body', () => {
  assert.equal(eyeInk({ color: '#3B82F6', eyes: 'pills', eyeColor: 'auto' }), '#FFFFFF')
  assert.equal(eyeInk({ color: '#F2F0EA', eyes: 'pills', eyeColor: 'auto' }), '#141414')
  assert.equal(eyeInk({ color: '#FFC21A', eyes: 'dots', eyeColor: 'auto' }), '#141414')
  assert.equal(eyeInk({ color: '#111113', eyes: 'dots', eyeColor: 'auto' }), '#F4F4F2')
  assert.equal(eyeInk({ color: '#111113', eyes: 'dots', eyeColor: '#FF6B9A' }), '#FF6B9A')
})

test('shading and dark colours', () => {
  assert.equal(shade('#808080', 1), '#ffffff')
  assert.equal(shade('#808080', -1), '#000000')
  assert.ok(isDark('#3A3A40') && !isDark('#FFC21A'))
})
