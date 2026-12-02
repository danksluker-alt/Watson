import assert from 'node:assert/strict'
import { test } from 'node:test'
import { missingFor, planSetup, stepAfter, stepFrom, type PlanInput } from '../src/main/setupPlan.ts'
import type { PermissionStatus } from '../src/shared/types.ts'

const none: PermissionStatus = { microphone: 'unknown', speech: 'unknown', accessibility: false, calendar: 'notDetermined', reminders: 'notDetermined', screenRecording: 'unknown', location: 'unknown' }
const all: PermissionStatus = { microphone: 'granted', speech: 'granted', accessibility: true, calendar: 'granted', reminders: 'granted', screenRecording: 'granted', location: 'granted' }
const base: PlanInput = { hasApiKey: true, perms: none, hasAppChoices: true, wantsName: false, agentsPicked: false }

test('a fresh Mac: every step in order, Accessibility only once assistants are picked', () => {
  assert.deepEqual(planSetup(base), ['intro', 'address', 'voice', 'look', 'purpose', 'perm-voice', 'talk', 'wake', 'apps', 'perm-calendar', 'perm-location', 'perm-screen'])
  assert.deepEqual(planSetup({ ...base, agentsPicked: true, wantsName: true, hasApiKey: false }), [
    'intro',
    'address',
    'name',
    'voice',
    'look',
    'purpose',
    'key',
    'perm-voice',
    'talk',
    'wake',
    'apps',
    'perm-accessibility',
    'perm-calendar',
    'perm-location',
    'perm-screen',
  ])
})

test('granted permissions are never asked', () => {
  assert.deepEqual(planSetup({ ...base, perms: all, agentsPicked: true }), ['intro', 'address', 'voice', 'look', 'purpose', 'talk', 'wake', 'apps'])
  // Only speech recognition missing: the voice step stays, asking just that.
  const p = { ...all, speech: 'denied' }
  assert.deepEqual(planSetup({ ...base, perms: p }), ['intro', 'address', 'voice', 'look', 'purpose', 'perm-voice', 'talk', 'wake', 'apps'])
  assert.deepEqual(missingFor('perm-voice', p).map((f) => f.pane), ['SpeechRecognition'])
})

test('calendar and reminders are one step; either missing keeps it', () => {
  const p = { ...all, reminders: 'denied' }
  assert.ok(planSetup({ ...base, perms: p }).includes('perm-calendar'))
  assert.deepEqual(missingFor('perm-calendar', p).map((f) => f.pane), ['Reminders'])
  // "Allowed while using" and other newer kinds are reported as granted by the helper.
  assert.ok(!planSetup({ ...base, perms: { ...all, location: 'granted' } }).includes('perm-location'))
})

test('no permission steps when the helper could not be asked', () => {
  assert.deepEqual(planSetup({ ...base, perms: null, agentsPicked: true }), ['intro', 'address', 'voice', 'look', 'purpose', 'talk', 'wake', 'apps'])
})

test('resuming after a restart picks up at the saved step, or the next one still needed', () => {
  const plan = planSetup({ ...base, agentsPicked: true })
  assert.equal(stepFrom(plan, 'perm-screen'), 'perm-screen')
  assert.equal(stepFrom(plan, undefined), 'intro')
  assert.equal(stepFrom(plan, 'nonsense'), 'intro')
  // Screen Recording came on with the restart: nothing left to do.
  const after = planSetup({ ...base, agentsPicked: true, perms: { ...none, screenRecording: 'granted' } })
  assert.equal(stepFrom(after, 'perm-screen'), undefined)
  // Saved at the name (no longer planned): carries on with the next step.
  assert.equal(stepFrom(plan, 'name'), 'voice')
})

test('the next step follows the setup order, whatever was added or dropped', () => {
  const plan = planSetup({ ...base, perms: all, agentsPicked: true, wantsName: true })
  assert.equal(stepAfter(plan, 'address'), 'name')
  assert.equal(stepAfter(plan, 'name'), 'voice')
  assert.equal(stepAfter(plan, 'intro'), 'address')
  assert.equal(stepAfter(plan, 'apps'), undefined)
  assert.equal(stepAfter(planSetup(base), 'perm-location'), 'perm-screen')
})

test('only the permissions the chosen purposes need are asked', () => {
  const none2 = { ...none }
  // Just talking: the microphone only.
  assert.deepEqual(planSetup({ ...base, perms: none2, purposes: [] }).filter((s) => s.startsWith('perm-')), ['perm-voice'])
  assert.deepEqual(planSetup({ ...base, perms: none2, purposes: ['calendar', 'screen'] }).filter((s) => s.startsWith('perm-')), ['perm-voice', 'perm-calendar', 'perm-screen'])
  // Working in apps asks Accessibility even with no AI picked.
  assert.ok(planSetup({ ...base, perms: none2, purposes: ['apps'] }).includes('perm-accessibility'))
  assert.ok(planSetup({ ...base, perms: none2, purposes: ['local'] }).includes('perm-location'))
})
