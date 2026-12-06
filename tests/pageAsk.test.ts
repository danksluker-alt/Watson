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
