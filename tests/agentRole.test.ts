import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pieSlices, roleOf, rolesLine, themesOf } from '../src/shared/agentRole.ts'

test('requests map to themes', () => {
  assert.deepEqual(themesOf('Fix the bug in my React app'), ['code'])
  assert.ok(themesOf('Help me study for my calculus exam').includes('study'))
  assert.deepEqual(themesOf('hi'), [])
})

test('a clear lead names the role; a spread is an all-rounder; too little says nothing', () => {
  const coder = roleOf([
    { text: 'debug this python script' },
    { text: 'refactor the API' },
    { text: 'why does my build fail with this error' },
    { text: 'write a cover letter' },
    { text: 'x', theme: 'code', weight: 3 },
  ])
  assert.equal(coder?.role, 'Coder')
  assert.equal(coder?.themes[0].id, 'code')
  assert.ok(Math.abs(coder!.themes.reduce((a, t) => a + t.share, 0) - 1) < 1e-9)
  const spread = roleOf([{ text: 'a logo idea' }, { text: 'homework problem 3' }, { text: 'recipe for dinner' }, { text: 'excel formula' }])
  assert.equal(spread?.role, 'All-rounder')
  assert.equal(roleOf([{ text: 'debug this' }, { text: 'hello' }]), null)
})

test('the pie folds small slices into Other', () => {
  const p = roleOf([...Array(20)].map(() => ({ text: 'fix this bug' })).concat([{ text: 'recipe for dinner' }]))!
  const s = pieSlices(p)
  assert.equal(s[0].label, 'Code')
  assert.equal(s.at(-1)?.label, 'Other')
  assert.ok(Math.abs(s.reduce((a, x) => a + x.share, 0) - 1) < 1e-9)
})

test("Watson's line needs two AIs with a role", () => {
  const p = roleOf([{ text: 'fix this bug' }, { text: 'debug the build' }, { text: 'deploy the api' }])!
  assert.equal(rolesLine([{ name: 'Claude', p }]), '')
  assert.match(rolesLine([{ name: 'Claude', p }, { name: 'Codex', p }]), /Claude = Coder \(code\); Codex = Coder/)
})

test('a month of coding sessions makes the coder, whatever a few chats say', () => {
  const p = roleOf([{ text: 'help me study for my exam' }, { text: 'explain this history chapter' }, { text: 'a logo idea' }, { text: '', theme: 'code', weight: 75 }])
  assert.equal(p?.role, 'Coder')
  assert.ok((p?.themes[0].share ?? 0) > 0.9)
  assert.equal(p?.samples, 78)
  assert.equal(roleOf([{ text: '', theme: 'code', weight: 12 }])?.role, 'Coder')
})
