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

test('an ask with no words around it still says what the go-ahead does, and is never checked against the page', async () => {
  const { okLine } = await import('../src/shared/agentAsk.ts')
  const r = classifyPageAsk({ lines: [], near: [], buttons: ['Not now', 'Yes, tailor it'], idle: false })
  assert.equal(r?.question, 'Needs your OK to tailor it.')
  assert.equal(r?.guessed, true)
  assert.equal(okLine('Can I upload resume.pdf to jobs.acme.com?', ['Upload', 'Cancel']), 'Wants to upload resume.pdf to jobs.acme.com')
  assert.equal(okLine('', ['Allow', 'Deny']), 'Needs your permission')
  assert.equal(okLine(undefined, ['Upload', 'Not now']), 'Needs your OK to upload')
  assert.equal(okLine('Grok wants to send the email to Dana.', ['Send', 'Cancel']), 'Wants to send the email to Dana')
})

test('a question read from the page gets a summary and stays checkable', () => {
  const r = classifyPageAsk({ lines: ['I drafted a cover letter for the Acme role.', 'Should I tailor it to the job post before submitting?'], near: [], buttons: ['Not now', 'Yes, tailor it'], idle: false })
  assert.equal(r?.question, 'Should I tailor it to the job post before submitting?')
  assert.equal(r?.guessed, undefined)
  assert.equal(r?.summary, 'Wants to tailor it to the job post before submitting')
  assert.equal(r?.context, 'I drafted a cover letter for the Acme role.')
})

test('the headline drops a trailing "before I…" clause and keeps the line that led up to the question', () => {
  const r = classifyPageAsk({ lines: ['I found the posting at Acme and drafted your cover letter.', 'Should I tailor your resume to the job description before I upload it?'], near: ['I found the posting at Acme and drafted your cover letter.', 'Should I tailor your resume to the job description before I upload it?'], buttons: ['Not now', 'Yes, tailor it'], idle: false })
  assert.equal(r?.summary, 'Wants to tailor your resume to the job description')
  assert.equal(r?.context, 'I found the posting at Acme and drafted your cover letter.')
  const hint = classifyPageAsk({ lines: ['Can I send the draft to Dana?', 'Sends it as your reply'], near: ['Sends it as your reply'], buttons: ['Confirm', 'Cancel'], idle: false })
  assert.equal(hint?.question, 'Can I send the draft to Dana?')
})
