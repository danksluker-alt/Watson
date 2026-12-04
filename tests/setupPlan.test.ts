import assert from 'node:assert/strict'
import { test } from 'node:test'
import { missingFor, planSetup, rowsToAsk, stepAfter, stepFrom, wantedRows, type PlanInput } from '../src/main/setupPlan.ts'
import type { PermissionStatus } from '../src/shared/types.ts'

const none: PermissionStatus = { microphone: 'unknown', speech: 'unknown', accessibility: false, calendar: 'notDetermined', reminders: 'notDetermined', screenRecording: 'unknown', location: 'unknown' }
const all: PermissionStatus = { microphone: 'granted', speech: 'granted', accessibility: true, calendar: 'granted', reminders: 'granted', screenRecording: 'granted', location: 'granted' }
const base: PlanInput = { hasApiKey: true, perms: none, hasAppChoices: true, wantsName: false, agentsPicked: false }

test('a fresh Mac: the questions, then one permissions screen at the end', () => {
  assert.deepEqual(planSetup(base), ['intro', 'address', 'voice', 'look', 'purpose', 'talk', 'wake', 'apps', 'agent', 'permissions'])
  assert.deepEqual(planSetup({ ...base, agentsPicked: true, wantsName: true, hasApiKey: false, musicApps: 2 }), [
    'intro',
    'address',
    'name',
    'voice',
    'look',
    'purpose',
    'key',
    'talk',
    'wake',
    'apps',
    'agent',
    'music',
    'permissions',
  ])
})

test('the music step only when there is a choice of apps', () => {
  assert.ok(!planSetup({ ...base, musicApps: 1 }).includes('music'))
  assert.ok(planSetup({ ...base, musicApps: 2 }).includes('music'))
})

test('granted permissions are never asked: no screen when all are on, rows only for what is missing', () => {
  assert.deepEqual(planSetup({ ...base, perms: all, agentsPicked: true }), ['intro', 'address', 'voice', 'look', 'purpose', 'talk', 'wake', 'apps', 'agent'])
  const p = { ...all, speech: 'denied' }
  assert.deepEqual(rowsToAsk({ ...base, perms: p }), ['perm-voice'])
  assert.deepEqual(missingFor('perm-voice', p).map((f) => f.pane), ['SpeechRecognition'])
})

test('calendar and reminders are one row; either missing keeps it', () => {
  const p = { ...all, reminders: 'denied' }
  assert.deepEqual(rowsToAsk({ ...base, perms: p }), ['perm-calendar'])
  assert.deepEqual(missingFor('perm-calendar', p).map((f) => f.pane), ['Reminders'])
  assert.deepEqual(rowsToAsk({ ...base, perms: { ...all, location: 'granted' } }), [])
})

test('no permissions screen when the helper could not be asked', () => {
  assert.deepEqual(planSetup({ ...base, perms: null, agentsPicked: true }), ['intro', 'address', 'voice', 'look', 'purpose', 'talk', 'wake', 'apps', 'agent'])
})

test('resuming after a restart picks up at the saved step, or the next one still needed', () => {
  const plan = planSetup({ ...base, agentsPicked: true })
  assert.equal(stepFrom(plan, 'permissions'), 'permissions')
  assert.equal(stepFrom(plan, undefined), 'intro')
  assert.equal(stepFrom(plan, 'nonsense'), 'intro')
  // Everything came on with the restart: nothing left to do.
  assert.equal(stepFrom(planSetup({ ...base, agentsPicked: true, perms: all }), 'permissions'), undefined)
  // Saved at the name (no longer planned): carries on with the next step.
  assert.equal(stepFrom(plan, 'name'), 'voice')
})

test('the next step follows the setup order, whatever was added or dropped', () => {
  const plan = planSetup({ ...base, perms: all, agentsPicked: true, wantsName: true })
  assert.equal(stepAfter(plan, 'address'), 'name')
  assert.equal(stepAfter(plan, 'name'), 'voice')
  assert.equal(stepAfter(plan, 'intro'), 'address')
  assert.equal(stepAfter(plan, 'apps'), 'agent')
  assert.equal(stepAfter(plan, 'agent'), undefined)
  assert.equal(stepAfter(planSetup({ ...base, musicApps: 2 }), 'music'), 'permissions')
})

test('only the permissions the chosen purposes need get a row', () => {
  // Just talking: the microphone only.
  assert.deepEqual(wantedRows({ ...base, purposes: [] }), ['perm-voice'])
  assert.deepEqual(rowsToAsk({ ...base, purposes: ['calendar', 'screen'] }), ['perm-voice', 'perm-calendar', 'perm-screen'])
  // Working in apps asks Accessibility even with no AI picked; an AI picked asks it too.
  assert.ok(wantedRows({ ...base, purposes: ['apps'] }).includes('perm-accessibility'))
  assert.ok(wantedRows({ ...base, purposes: [], agentsPicked: true }).includes('perm-accessibility'))
  assert.ok(wantedRows({ ...base, purposes: ['local'] }).includes('perm-location'))
})

test('the personal agents step in every shape, after the AI apps', () => {
  for (const notch of [false, true]) {
    const plan = planSetup({ ...base, notch })
    assert.equal(plan[plan.indexOf('apps') + 1], 'agent')
  }
})
