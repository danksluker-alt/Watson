import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findDuetApp, setDuetApp, withModes } from '../src/shared/aiApps.ts'
import { macControlAsk } from '../src/shared/partner.ts'

const claude = { id: 'claude', name: 'Claude', kind: 'app' as const, bundleId: 'com.anthropic.claudefordesktop', enabled: true }

test('a Claude Duet Mac app is found by name, never the Claude app or another "duet"', () => {
  assert.equal(findDuetApp([{ name: 'Claude', bundleId: 'com.anthropic.claudefordesktop' }, { name: 'Claude Duet', bundleId: 'com.anthropic.duet' }]), 'com.anthropic.duet')
  assert.equal(findDuetApp([{ name: 'Claude', bundleId: 'com.anthropic.claudefordesktop' }]), null)
  assert.equal(findDuetApp([{ name: 'Duet Display', bundleId: 'com.kairos.duet' }]), null)
})

test('Duet hand-offs go to its own app when there is one, else to the Claude app\'s Duet', () => {
  setDuetApp(null)
  const inClaude = withModes([claude]).find((a) => a.id === 'claude-duet')!
  assert.equal(inClaude.bundleId, 'com.anthropic.claudefordesktop')
  assert.ok(inClaude.mode)
  setDuetApp('com.anthropic.duet')
  const own = withModes([claude]).find((a) => a.id === 'claude-duet')!
  assert.equal(own.bundleId, 'com.anthropic.duet')
  assert.equal(own.mode, undefined)
  assert.ok(withModes([]).some((a) => a.id === 'claude-duet'))
  setDuetApp(null)
})

test('jobs on the Mac or in Chrome are for Duet\'s app', () => {
  assert.ok(macControlAsk('In Chrome, find my last Amazon order'))
  assert.ok(macControlAsk('organize the files on my computer'))
  assert.ok(!macControlAsk('What is in my inbox today?'))
})
