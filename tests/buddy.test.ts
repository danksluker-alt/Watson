import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanLook, isDark, lookLabel, starterLook, TYPE_COLORS, withType, wearsOnTop } from '../src/shared/buddy.ts'

test('a saved look is cleaned: unknown parts fall back to the agent’s starter, logo by default', () => {
  assert.deepEqual(cleanLook(undefined, 'muse'), starterLook('muse'))
  const l = cleanLook({ style: 'buddy', type: 'robot', color: 'red', finish: 'velvet', hat: 'crown', glasses: 'monocle', headphones: 'yes', accessoryColor: '#e5484d' }, 'duet')
  assert.equal(l.type, 'cloud')
  assert.equal(l.color, '#F0732E')
  assert.equal(l.finish, 'fabric')
  assert.equal(l.hat, 'crown')
  assert.equal(l.glasses, 'none')
  assert.equal(l.headphones, false)
  assert.equal(l.accessoryColor, '#E5484D')
  assert.equal(starterLook('nobody').type, 'pebble')
  assert.equal(starterLook('dots').type, starterLook('chatgpt').type)
})

test('a buddy saved before the bots is carried over', () => {
  const l = cleanLook({ style: 'buddy', shape: 'frog', color: '#93DB3A', eyes: 'specs', extra: 'helmet' })
  // Before textures every buddy was plush (fuzzy).
  assert.deepEqual(l, { style: 'buddy', type: 'alien', color: '#93DB3A', finish: 'fabric', face: 'eyes', hat: 'none', glasses: 'round', headphones: true, bowTie: false, accessoryColor: 'auto' })
  const m = cleanLook({ style: 'buddy', shape: 'ball', texture: 'metal', eyes: 'shades', extra: 'bow' }, 'grok')
  assert.equal(m.type, 'circle')
  assert.equal(m.finish, 'plastic')
  assert.equal(m.glasses, 'shades')
  assert.equal(m.bowTie, true)
  assert.equal(cleanLook({ style: 'buddy', shape: 'heart', extra: 'beret', texture: 'plain' }).hat, 'beret')
  assert.equal(cleanLook({ style: 'buddy', shape: 'heart', texture: 'plain' }).finish, 'smooth')
})

test('a new type takes its own colour unless one was picked', () => {
  const own = { ...starterLook('x'), type: 'cat' as const, color: TYPE_COLORS.cat }
  assert.equal(withType(own, 'star').color, TYPE_COLORS.star)
  assert.equal(withType({ ...own, color: '#1A1A1C' }, 'star').color, '#1A1A1C')
})

test('labels, hats and dark colours', () => {
  const l = { ...starterLook('duet'), hat: 'beret' as const, bowTie: true }
  assert.equal(lookLabel(l), 'Fuzzy cloud with beret, a bow tie')
  assert.ok(wearsOnTop(l) && !wearsOnTop(starterLook('duet')))
  assert.ok(isDark('#3A3A40') && !isDark('#FFC21A'))
})
