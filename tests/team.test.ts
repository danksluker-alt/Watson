import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setShown, setUsed, teamRows, visibleDesks } from '../src/shared/team.ts'
import type { AgentTarget } from '../src/shared/types.ts'

const agents: AgentTarget[] = [
  { id: 'chatgpt', name: 'ChatGPT', kind: 'web', url: 'https://chatgpt.com/', enabled: false },
  { id: 'claude', name: 'Claude', kind: 'app', bundleId: 'com.anthropic.claudefordesktop', url: 'https://claude.ai/', enabled: true },
  { id: 'grok', name: 'Grok', kind: 'web', url: 'https://grok.com/', enabled: true },
]

test('teamRows: used ones first, a mode right after its app, hidden ones marked', () => {
  const rows = teamRows(agents, ['grok'])
  assert.deepEqual(
    rows.map((r) => r.id),
    ['claude', 'claude-duet', 'grok', 'chatgpt'],
  )
  assert.equal(rows.find((r) => r.id === 'grok')!.shown, false)
  assert.equal(rows.find((r) => r.id === 'claude-duet')!.modeOf, 'claude')
  assert.equal(rows.find((r) => r.id === 'chatgpt')!.enabled, false)
})

test('setUsed: turning one on picks its app when installed, else its site; the default moves off a turned-off AI', () => {
  const on = setUsed(agents, 'claude', 'chatgpt', true, ['com.openai.chat'])
  assert.equal(on.agents.find((a) => a.id === 'chatgpt')!.kind, 'app')
  assert.equal(on.agents.find((a) => a.id === 'chatgpt')!.enabled, true)
  const web = setUsed(agents, 'claude', 'chatgpt', true, [])
  assert.equal(web.agents.find((a) => a.id === 'chatgpt')!.kind, 'web')
  const off = setUsed(agents, 'claude', 'claude', false, null)
  assert.equal(off.defaultAgent, 'grok')
  assert.equal(off.agents.find((a) => a.id === 'claude')!.enabled, false)
})

test('setShown and visibleDesks: a hidden desk still shows while it works or needs you', () => {
  const hidden = setShown([], 'grok', false)
  assert.deepEqual(hidden, ['grok'])
  assert.deepEqual(setShown(hidden, 'grok', true), [])
  const desks = [
    { id: 'claude', pose: 'idle' },
    { id: 'grok', pose: 'idle' },
  ]
  assert.deepEqual(
    visibleDesks(desks, hidden).map((d) => d.id),
    ['claude'],
  )
  assert.deepEqual(
    visibleDesks([{ id: 'grok', pose: 'asking' }], hidden).map((d) => d.id),
    ['grok'],
  )
})
