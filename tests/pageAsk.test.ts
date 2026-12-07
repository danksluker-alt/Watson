import { test } from 'node:test'
import assert from 'node:assert/strict'
import { classifyPageAsk, webApprovalButtons } from '../src/shared/agentAsk.ts'

test('a web agent asking with its own buttons is an approval, with the line that asks', () => {
  const r = classifyPageAsk({ lines: ['I found the application form.', 'Upload resume.pdf to jobs.acme.com?', 'Allow', 'Deny'], buttons: ['Allow', 'Deny'], idle: false })
  assert.equal(r?.kind, 'approval')
  assert.equal(r?.question, 'Upload resume.pdf to jobs.acme.com?')
  assert.deepEqual(r?.buttons, ['Allow', 'Deny'])
})

test('only both kinds count: a lone Cancel or Send never does', () => {
  assert.equal(webApprovalButtons(['Send message', 'Cancel']), null)
  assert.equal(webApprovalButtons(['Continue']), null)
  assert.deepEqual(webApprovalButtons(['Sign', 'Decline', 'Copy']), ['Sign', 'Decline'])
})

test('a question in words counts only once the agent has finished', () => {
  const lines = ['I filled in the form.', 'Should I submit the application now?']
  assert.equal(classifyPageAsk({ lines, buttons: [], idle: false }), null)
  assert.equal(classifyPageAsk({ lines, buttons: [], idle: true })?.kind, 'yesno')
})

test("hints under the buttons aren't the question: the agent's own message is", () => {
  const r = classifyPageAsk({
    lines: ['I found a degree on your resume from 2019.', 'The form asks where you studied.', 'Was it at BYU?', 'Yes, it was BYU', 'Sends it as your reply', 'No, not BYU', 'Sends it as your reply'],
    near: ['Yes, it was BYU', 'Sends it as your reply', 'No, not BYU', 'Sends it as your reply'],
    buttons: ['Yes, it was BYU', 'No, not BYU'],
    idle: true,
  })
  assert.equal(r?.question, 'Was it at BYU?')
  assert.equal(r?.context, 'I found a degree on your resume from 2019. The form asks where you studied.')
  assert.deepEqual(r?.buttons, ['Yes, it was BYU', 'No, not BYU'])
})

test('"Answer with one tap: Yes, No, Not now" is never shown as the question', () => {
  const buttons = ['No', 'Not now', 'Yes']
  // On its own line, under the agent's real question.
  const a = classifyPageAsk({
    lines: ['I found two flights to Provo on Friday.', 'Should I book the 9:40 one for $212?', 'Answer with one tap: Yes, No, Not now', 'No', 'Not now', 'Yes'],
    near: ['Answer with one tap: Yes, No, Not now'],
    buttons,
    idle: true,
  })
  assert.equal(a?.question, 'Should I book the 9:40 one for $212?')
  assert.equal(a?.context, 'I found two flights to Provo on Friday.')
  // Trailing the question on the same line.
  const b = classifyPageAsk({ lines: ['Want me to add it to your calendar? Answer with one tap: Yes, No, Not now'], buttons, idle: true })
  assert.equal(b?.question, 'Want me to add it to your calendar?')
})

test('"Sends it as your reply" under the buttons is never the question, and the whole message comes along for More', () => {
  const r = classifyPageAsk({
    lines: ['Two of your background jobs stopped overnight: the photo backup and the calendar sync.', 'Restarting them takes about a minute.', 'Do you want me to restart them now?', 'Not now', 'Sends it as your reply', 'Yes, restart them', 'Sends it as your reply'],
    near: ['Not now', 'Sends it as your reply', 'Yes, restart them', 'Sends it as your reply'],
    buttons: ['Not now', 'Yes, restart them'],
    idle: true,
  })
  assert.equal(r?.question, 'Do you want me to restart them now?')
  assert.ok(r?.message?.includes('photo backup') && !r.message.includes('Sends it as your reply'), r?.message)
  // Only the hints near the buttons, no question in its message: still never the hint.
  const q = classifyPageAsk({ lines: ['I can restart the two jobs that stopped.', 'Sends it as your reply'], near: ['Sends it as your reply'], buttons: ['Not now', 'Yes, restart them'], idle: true })
  assert.equal(q?.question, 'I can restart the two jobs that stopped.')
})
