import assert from 'node:assert/strict'
import { test } from 'node:test'
import fs from 'node:fs'
import { answerText, approvalButtons, approvalStillShown, cleanAnswer, askHeadline, askKey, classifyAsk, needsReminder, parseAskAnswer, REMIND_AFTER_MS } from '../src/shared/agentAsk.ts'
import { findReply } from '../src/main/extract.ts'

const fixture = (name: string) => JSON.parse(fs.readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))

test("Claude's Allow/Deny prompt: its own buttons, in order, nothing else", () => {
  const f = fixture('claude-permission-prompt.json')
  const { reply } = findReply([], f.window.lines, f.prompt)
  const a = classifyAsk({ lines: reply.split('\n'), buttons: f.window.buttons })
  assert.equal(a?.kind, 'approval')
  assert.deepEqual(a?.buttons, ['Allow once', 'Always allow', 'Deny'])
  assert.equal(a!.question, 'Allow Claude to use Chrome from Claude in Chrome?')
})

test('approval needs both an allow and a deny button', () => {
  assert.equal(approvalButtons(['Allow once', 'Copy']), null)
  assert.equal(approvalButtons(['Deny', 'Retry']), null)
  assert.deepEqual(approvalButtons(['Approve', 'Reject', 'Stop']), ['Approve', 'Reject'])
  assert.deepEqual(approvalButtons(["Don't Allow", 'Allow']), ["Don't Allow", 'Allow'])
})

test('numbered options at the end of a reply become choices', () => {
  const f = fixture('claude-numbered-question.json')
  const { reply } = findReply([], f.window.lines, f.prompt)
  const a = classifyAsk({ lines: reply.split('\n'), buttons: f.window.buttons })
  assert.equal(a?.kind, 'options')
  assert.equal(a?.question, 'Which one should I apply to first?')
  assert.deepEqual(a?.options?.map((o) => o.title), ['Product Designer', 'UX Designer', 'Design Intern'])
  assert.equal(a?.options?.[1].detail, 'Contoso Labs, Austin')
  assert.equal(a?.multiple, undefined)
})

test('"pick one or several" after the list allows several', () => {
  const a = classifyAsk({ lines: ['Happy to build it. Which kind do you want?', '1. A reusable marketing skill', '2. A Claude Code subagent', '3. A voice agent', 'Pick one or several.'] })
  assert.equal(a?.kind, 'options')
  assert.equal(a?.multiple, true)
  assert.equal(a?.options?.length, 3)
})

test('a numbered list that is just steps is not a question', () => {
  assert.equal(classifyAsk({ lines: ['Here is how to do it:', '1. Open Settings', '2. Click General', '3. Turn it on'] }), null)
})

test('yes/no and open questions; plain answers are nothing to answer', () => {
  assert.equal(classifyAsk({ lines: ['I drafted the cover letter.', 'Would you like me to submit it now?'] })?.kind, 'yesno')
  assert.equal(classifyAsk({ lines: ['Before I start: what salary range should I put down?'] })?.kind, 'question')
  assert.equal(classifyAsk({ lines: ['Done. I applied to all three roles.'] }), null)
  assert.equal(classifyAsk({ lines: [] }), null)
})

test('a native file dialog in the agent', () => {
  assert.deepEqual(classifyAsk({ lines: ['Upload your resume'], dialog: { kind: 'file', title: 'Open' } }), { kind: 'file', question: 'Open' })
})

test('the same question twice has the same key', () => {
  const a = classifyAsk({ lines: ['Which one?', '1. A', '2. B'] })!
  const b = classifyAsk({ lines: ['Which one?', '1. A', '2. B'] })!
  assert.equal(askKey(a), askKey(b))
  assert.notEqual(askKey(a), askKey(classifyAsk({ lines: ['Which one?', '1. A', '2. C'] })!))
})

const opts = { kind: 'options' as const, agent: 'Claude', options: [{ title: 'Product Designer' }, { title: 'UX Designer' }, { title: 'Design Intern' }] }

test('spoken answers to options', () => {
  assert.deepEqual(parseAskAnswer('the second one', opts), { type: 'options', picks: [1] })
  assert.deepEqual(parseAskAnswer('2', opts), { type: 'options', picks: [1] })
  assert.deepEqual(parseAskAnswer('number three', opts), { type: 'options', picks: [2] })
  assert.deepEqual(parseAskAnswer('the last one', opts), { type: 'options', picks: [2] })
  assert.deepEqual(parseAskAnswer('the intern one', opts), { type: 'options', picks: [2] })
  assert.deepEqual(parseAskAnswer('one and three', { ...opts, multiple: true }), { type: 'options', picks: [0, 2] })
  assert.deepEqual(parseAskAnswer('tell it to apply to the second and skip the rest', opts), { type: 'text', text: 'apply to the second and skip the rest' })
  assert.equal(parseAskAnswer("what's the weather like in Provo tomorrow afternoon around five", opts), null)
  assert.equal(answerText(opts, { type: 'options', picks: [1] }), 'I choose: 2. UX Designer.')
})

test('spoken answers to an approval press only the button meant', () => {
  const ap = { kind: 'approval' as const, agent: 'Claude', buttons: ['Allow once', 'Always allow', 'Deny'] }
  assert.deepEqual(parseAskAnswer('deny', ap), { type: 'button', label: 'Deny' })
  assert.deepEqual(parseAskAnswer('no', ap), { type: 'button', label: 'Deny' })
  assert.deepEqual(parseAskAnswer('yes go ahead', ap), { type: 'button', label: 'Allow once' })
  assert.deepEqual(parseAskAnswer('always allow', ap), { type: 'button', label: 'Always allow' })
  assert.deepEqual(parseAskAnswer('allow it always', ap), { type: 'button', label: 'Always allow' })
  assert.equal(parseAskAnswer('tell it to use Safari instead', ap), null)
})

test('yes/no and open questions', () => {
  const yn = { kind: 'yesno' as const, agent: 'Claude' }
  assert.deepEqual(parseAskAnswer('yes go ahead', yn), { type: 'yes' })
  assert.deepEqual(parseAskAnswer('no', yn), { type: 'no' })
  assert.deepEqual(parseAskAnswer('tell Claude that 90 to 110 thousand is fine', { kind: 'question', agent: 'Claude' }), { type: 'text', text: '90 to 110 thousand is fine' })
  assert.equal(parseAskAnswer('90 to 110 thousand', { kind: 'question', agent: 'Claude' }), null)
})

test('headlines and one reminder after 10 minutes', () => {
  assert.equal(askHeadline({ agent: 'Claude', kind: 'options' }), 'Claude has a question for you')
  assert.equal(askHeadline({ agent: 'Claude', kind: 'approval' }), 'Claude needs your approval')
  const at = 1_000_000
  assert.equal(needsReminder({ at, state: 'open' }, at + REMIND_AFTER_MS - 1), false)
  assert.equal(needsReminder({ at, state: 'open' }, at + REMIND_AFTER_MS), true)
  assert.equal(needsReminder({ at, state: 'open', reminded: true }, at + 2 * REMIND_AFTER_MS), false)
  assert.equal(needsReminder({ at, state: 'done' }, at + REMIND_AFTER_MS), false)
})

test('answers from the renderer are checked against the card they are for', () => {
  const ask = { options: [{ title: 'A' }, { title: 'B' }], multiple: false }
  assert.deepEqual(cleanAnswer({ type: 'options', picks: [1, 1, 7, -1, 0.5, '0'] }, ask), { type: 'options', picks: [1] })
  assert.deepEqual(cleanAnswer({ type: 'options', picks: [0, 1] }, { ...ask, multiple: true }), { type: 'options', picks: [0, 1] })
  assert.equal(cleanAnswer({ type: 'options', picks: [5] }, ask), null)
  assert.equal(cleanAnswer({ type: 'options', picks: 'nope' }, ask), null)
  assert.equal(cleanAnswer({ type: 'button', label: 42 }, ask), null)
  assert.deepEqual(cleanAnswer({ type: 'button', label: 'Deny' }, ask), { type: 'button', label: 'Deny' })
  assert.equal(cleanAnswer({ type: 'text', text: '   ' }, ask), null)
  assert.equal((cleanAnswer({ type: 'text', text: 'x'.repeat(9000) }, ask) as { text: string }).text.length, 4000)
  assert.equal(cleanAnswer({ type: 'eval' }, ask), null)
  assert.equal(cleanAnswer(null, ask), null)
})

test('an approval button is pressed only while that same prompt is on screen', () => {
  const ask = { question: 'Allow Claude to use Chrome from Claude in Chrome?', buttons: ['Allow once', 'Always allow', 'Deny'] }
  const win = { lines: ['Working on it', 'Allow Claude to use Chrome from Claude in Chrome?'], buttons: ['Allow once', 'Always allow', 'Deny', 'Copy'] }
  assert.equal(approvalStillShown([win], ask, 'Allow once'), true)
  // Another prompt with the same buttons took its place: not this one.
  assert.equal(approvalStillShown([{ ...win, lines: ['Allow Claude to delete 40 files?'] }], ask, 'Allow once'), false)
  // The buttons are gone (answered in the app).
  assert.equal(approvalStillShown([{ ...win, buttons: ['Copy'] }], ask, 'Allow once'), false)
  assert.equal(approvalStillShown([], ask, 'Deny'), false)
})

test('a polite offer at the end of an answer is not a question waiting on the user', () => {
  for (const q of ['Would you like me to expand on any section?', 'Do you want me to go deeper on the pricing?', 'Is there anything else you need?', 'Let me know if you want changes?', 'Does that help?', 'Want me to tweak the tone?'])
    assert.equal(classifyAsk({ lines: ['Here is the summary of the three plans.', q] }), null, q)
  assert.equal(classifyAsk({ lines: ['I drafted the cover letter.', 'Would you like me to submit it now?'] })?.kind, 'yesno')
})

test('only a real answer answers an AI: other requests go to Watson', () => {
  const yesno = { kind: 'yesno' as const, agent: 'Claude' }
  assert.equal(parseAskAnswer('Cancel my timer', yesno), null)
  assert.equal(parseAskAnswer("Okay, what's on my calendar?", yesno), null)
  assert.equal(parseAskAnswer('Stop the music', yesno), null)
  assert.deepEqual(parseAskAnswer('Yes, go ahead', yesno), { type: 'yes' })
  assert.deepEqual(parseAskAnswer('No thanks', yesno), { type: 'no' })
  assert.equal(parseAskAnswer('Tell me a joke', yesno), null)
  assert.equal(parseAskAnswer('Ask ChatGPT to write a poem', yesno), null)
  assert.deepEqual(parseAskAnswer('Tell it to use the blue one', yesno), { type: 'text', text: 'use the blue one' })
  assert.deepEqual(parseAskAnswer('Tell Claude that Friday works', yesno), { type: 'text', text: 'Friday works' })
  const options = { kind: 'options' as const, agent: 'Claude', options: [{ title: 'A skill' }, { title: 'A subagent' }, { title: 'A voice agent' }] }
  assert.equal(parseAskAnswer('Set a timer for 2 minutes', options), null)
  assert.deepEqual(parseAskAnswer('The second one, please', options), { type: 'options', picks: [1] })
  assert.deepEqual(parseAskAnswer('2', options), { type: 'options', picks: [1] })
  const approval = { kind: 'approval' as const, agent: 'Claude', buttons: ['Allow once', 'Always allow', 'Deny'] }
  assert.equal(parseAskAnswer('Stop the music', approval), null)
  assert.deepEqual(parseAskAnswer('Deny', approval), { type: 'button', label: 'Deny' })
  assert.deepEqual(parseAskAnswer('Allow it', approval), { type: 'button', label: 'Allow once' })
})

test('an approval names the command it is about', async () => {
  const { askCommand, buttonTone } = await import('../src/shared/agentAsk.ts')
  assert.equal(askCommand(['Claude wants to run a command', '$ npm run build']), 'npm run build')
  assert.equal(askCommand(['Allow Claude to run `git push origin main`?']), 'git push origin main')
  assert.equal(askCommand(['Allow Claude to use Chrome?']), undefined)
  assert.equal(askCommand(['Make sure the build passes.']), undefined)
  const a = classifyAsk({ lines: ['Run the tests?', 'npm test -- --watch=false'], buttons: ['Allow once', 'Deny'] })
  assert.equal(a?.command, 'npm test -- --watch=false')
  assert.equal(buttonTone('Deny'), 'deny')
  assert.equal(buttonTone("Don't allow"), 'deny')
  assert.equal(buttonTone('Always allow'), 'allow')
})
