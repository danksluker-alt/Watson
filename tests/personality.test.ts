import { test } from 'node:test'
import assert from 'node:assert/strict'
import { personalityLine, personalityPatch } from '../src/main/personality.ts'

const base = { personality: 'butler', customPersonality: '', address: 'sir', userName: '' } as const

test('the default is the butler, calling the user sir, and stays brief', () => {
  const l = personalityLine(base)
  assert.match(l, /refined English butler/)
  assert.match(l, /"sir"/)
  assert.match(l, /brief/)
  assert.ok(l.split(/(?<=\.) /).length <= 4, 'more than a few sentences')
})

test('the line depends only on the settings (stable for prompt caching)', () => {
  assert.equal(personalityLine(base), personalityLine({ ...base }))
})

test('prompts for other AIs stay in the user’s own words', () => {
  assert.match(personalityLine(base), /delegate, ask_several\) is in the user's own plain words/)
})

test('by name, ma’am, or nothing', () => {
  assert.match(personalityLine({ ...base, address: 'name', userName: 'Dan' }), /Call the user Dan/)
  assert.match(personalityLine({ ...base, address: 'maam' }), /"ma'am"/)
  assert.match(personalityLine({ ...base, address: 'none' }), /Don't use "sir"/)
  // "By name" without a name falls back to no form of address.
  assert.match(personalityLine({ ...base, address: 'name' }), /Don't use "sir"/)
})

test('friendly, direct and custom manners', () => {
  assert.match(personalityLine({ ...base, personality: 'friendly' }), /friendly/)
  assert.match(personalityLine({ ...base, personality: 'direct' }), /straight to the point/)
  assert.match(personalityLine({ ...base, personality: 'custom', customPersonality: 'a cheerful pirate' }), /Your manner: a cheerful pirate\./)
  // Custom with no words keeps the butler.
  assert.match(personalityLine({ ...base, personality: 'custom' }), /butler/)
})

test('"stop calling me sir, call me Dan" and "reset" become settings', () => {
  assert.deepEqual(personalityPatch({ address: 'name', name: 'Dan' }), { userName: 'Dan', address: 'name' })
  assert.deepEqual(personalityPatch({ address: 'none', name: 'Dan' }), { userName: 'Dan', address: 'name' })
  assert.deepEqual(personalityPatch({ address: 'none' }), { address: 'none' })
  assert.deepEqual(personalityPatch({ style: 'custom', custom: 'a pirate' }), { personality: 'custom', customPersonality: 'a pirate' })
  assert.deepEqual(personalityPatch({ style: 'friendly' }), { personality: 'friendly' })
  assert.deepEqual(personalityPatch({ reset: true }), { personality: 'butler', customPersonality: '', address: 'sir', voiceCharacter: 'watson' })
})
