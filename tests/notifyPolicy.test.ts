import assert from 'node:assert/strict'
import { test } from 'node:test'
import { burstLine, decide, sourceOf, type Context } from '../src/shared/notifyPolicy.ts'

const on: Context = { mode: 'on', muted: [], focus: null, work: false, busy: false }
const go = (app: string, title: string, body: string, c: Partial<Context> = {}) => {
  const n = { app, title, body }
  return decide(n, sourceOf(n), { ...on, ...c })
}

test('sources: apps by name, websites by the domain a browser banner names', () => {
  assert.deepEqual(sourceOf({ app: 'Google Chrome', title: 'Mick', body: 'chat.google.com · hi' }), { id: 'site:chat.google.com', label: 'Google Chat', kind: 'chat', work: true, site: 'chat.google.com' })
  assert.equal(sourceOf({ app: 'Safari', title: 'x', body: 'news.example.com · Breaking' }).kind, 'site')
  assert.equal(sourceOf({ app: 'Slack', title: 'Dana', body: 'hi' }).work, true)
  assert.equal(sourceOf({ app: 'Microsoft Outlook', title: 'Ana', body: 'Lunch' }).label, 'Outlook')
})

test('shown: people, mail from a person, the calendar; work chats longer at work', () => {
  assert.equal(go('Messages', 'Mom', 'Call me').show, true)
  assert.equal(go('Mail', 'Ana Lima', 'Lunch moved to 1:30').show, true)
  assert.equal(go('Calendar', 'Standup', 'in 5 minutes').show, true)
  assert.ok(go('Slack', 'Dana', 'free at 3?', { work: true }).ms > go('Slack', 'Dana', 'free at 3?').ms)
})

test('held: system, ads, newsletters, other websites, quiet Focus, work chats off work, while busy, muted, off', () => {
  assert.equal(go('System Settings', 'Update available', 'macOS 27.1').show, false)
  assert.equal(go('Mail', 'Shop Team', '40% off this weekend').show, false)
  assert.equal(go('Mail', 'noreply@bank.com', 'Your statement').show, false)
  assert.equal(go('Google Chrome', 'Breaking', 'news.example.com · Something happened').show, false)
  assert.equal(go('Messages', 'Mom', 'hi', { focus: 'Do Not Disturb' }).show, false)
  assert.equal(go('Slack', 'Dana', 'hi', { focus: 'Personal' }).show, false)
  assert.equal(go('Messages', 'Mom', 'hi', { focus: 'Personal' }).show, true)
  assert.equal(go('Messages', 'Mom', 'hi', { busy: true }).show, false)
  assert.equal(go('Messages', 'Mom', 'hi', { muted: ['app:messages'] }).show, false)
  assert.equal(go('Messages', 'Mom', 'hi', { mode: 'off' }).show, false)
})

test('a burst names the count and who wrote last, never the app twice', () => {
  assert.equal(burstLine(2, 'Ravi Patel'), '2 new · Ravi')
  assert.equal(burstLine(3, ''), '3 new')
})
