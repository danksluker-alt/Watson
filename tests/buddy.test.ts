import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanLook, isDark, shade, starterLook } from '../src/shared/buddy.ts'

test('a saved look is cleaned: unknown parts fall back to the agent’s starter, logo by default', () => {
  assert.deepEqual(cleanLook(undefined, 'muse'), starterLook('muse'))
  assert.equal(cleanLook({ style: 'buddy', shape: 'pyramid', color: 'red', eyes: 'specs' }, 'duet').shape, 'drop')
  const l = cleanLook({ style: 'buddy', shape: 'frog', color: '#93DB3A', eyes: 'specs', extra: 'helmet' })
  assert.deepEqual(l, { style: 'buddy', shape: 'frog', color: '#93DB3A', eyes: 'specs', extra: 'helmet' })
  assert.equal(starterLook('nobody').shape, 'cloud')
})

test('shading and dark colours', () => {
  assert.equal(shade('#808080', 1), '#ffffff')
  assert.equal(shade('#808080', -1), '#000000')
  assert.ok(isDark('#3A3A40') && !isDark('#FFC21A'))
})
