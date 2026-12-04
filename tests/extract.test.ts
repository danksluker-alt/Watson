import { test } from 'node:test'
import assert from 'node:assert/strict'
import { extractReply, findReply } from '../src/main/extract.ts'

const prompt = 'Improve the hero section on bloom-tracking.com so the headline is shorter and the button says Start free.'

test('reply after a single-line prompt', () => {
  const before = ['New chat', 'How can I help you today?']
  const after = ['New chat', prompt, 'Here is a shorter headline:', 'Track your cycle, simply.', 'Copy', 'Retry', 'Claude can make mistakes. Please double-check responses.']
  assert.equal(extractReply(before, after, prompt), 'Here is a shorter headline:\nTrack your cycle, simply.')
})

test('prompt split over several lines', () => {
  const after = ['Earlier chat', 'Improve the hero section on bloom-tracking.com so the headline', 'is shorter and the button says Start free.', 'Done. I changed two files.']
  assert.equal(extractReply([], after, prompt), 'Done. I changed two files.')
})

test('uses the last occurrence when the prompt was sent twice', () => {
  const after = [prompt, 'First answer', prompt, 'Second answer']
  assert.equal(extractReply([], after, prompt), 'Second answer')
})

test('falls back to new lines when the prompt is not visible', () => {
  const before = ['Old message', 'Old reply']
  const after = ['Old message', 'Old reply', 'Brand new reply line']
  assert.equal(extractReply(before, after, 'something not rendered at all in the window'), 'Brand new reply line')
})

test('nothing yet', () => {
  assert.equal(extractReply([], [prompt], prompt), '')
})

import { replyFromWindows } from '../src/main/extract.ts'

test('picks the browser window that holds the conversation', () => {
  const before = [{ title: 'Inbox', lines: ['Inbox', 'Mail from Sam'], busy: false }]
  const after = [
    { title: 'Inbox', lines: ['Inbox', 'Mail from Sam', 'Mail from Ana'], busy: false },
    { title: 'Grok', lines: ['Grok', 'What is 2+2 in binary?', '2 + 2 = 4, which is 100 in binary.', 'Stop'], busy: true },
  ]
  const r = replyFromWindows(before, after, 'What is 2+2 in binary?')
  assert.equal(r.found, true)
  assert.equal(r.busy, true)
  assert.equal(r.reply, '2 + 2 = 4, which is 100 in binary.')
})

// ---------- Built from real Claude desktop app snapshots (see tests/fixtures) ----------

import fs from 'node:fs'
import { joinInline } from '../src/main/extract.ts'

const real = JSON.parse(fs.readFileSync(new URL('./fixtures/claude-chat-ready.json', import.meta.url), 'utf8'))

test('real Claude chat: reads just the reply, without screen-reader copies or the footer', () => {
  const r = replyFromWindows([real.before], [real.after], real.prompt)
  assert.equal(r.found, true)
  assert.equal(r.reply, 'ready')
  assert.equal(r.busy, false)
})

test('real Claude chat: an answer still being written', () => {
  // Mid-answer, Claude shows "Claude is responding" (the helper turns that into busy) and part of the text.
  const upToPrompt = real.after.lines.slice(0, real.after.lines.lastIndexOf(real.prompt) + 1)
  const partial = { ...real.after, busy: true, lines: [...upToPrompt, 'rea'] }
  const r = replyFromWindows([real.before], [partial], real.prompt)
  assert.equal(r.reply, 'rea')
  assert.equal(r.busy, true)
})

test('rejoins paragraphs that the app split at bold words and links', () => {
  const lines = ['What you should see:', 'A dialog asks for access. Click', 'Open System Settings', '.', 'Under Accessibility there should now be a single', 'Watson', 'entry, switched off. Turn it', 'on', 'and confirm with Touch ID.', '1. Save your work.']
  assert.deepEqual(joinInline(lines), [
    'What you should see:',
    'A dialog asks for access. Click Open System Settings.',
    'Under Accessibility there should now be a single Watson entry, switched off. Turn it on and confirm with Touch ID.',
    '1. Save your work.',
  ])
})

const grok = JSON.parse(fs.readFileSync(new URL('./fixtures/grok-bot-ready.json', import.meta.url), 'utf8'))

test('real Grok Bot app: drops sender labels, times and "Atlas replied"', () => {
  const r = replyFromWindows([], [grok.after], grok.prompt)
  assert.equal(r.found, true)
  assert.equal(r.reply, 'ready')
})

test('a one-off speaker name in a new chat is still dropped via "<name> replied"', () => {
  const lines = ['You', grok.prompt, '6:40 PM', 'Nova', 'Sure, here it is.', '6:41 PM', 'Nova replied']
  assert.equal(replyFromWindows([], [{ title: 'x', busy: false, lines }], grok.prompt).reply, 'Sure, here it is.')
})

test('code lines are never glued together', () => {
  const before = ['Claude']
  const after = ['Claude', 'Make it shorter', 'Updated `Home.tsx`:', '```tsx', '<h1>Know your cycle.</h1>', '<Button>Start free</Button>', '```', 'Opened a pull request.']
  assert.equal(extractReply(before, after, 'Make it shorter'), 'Updated `Home.tsx`:\n```tsx\n<h1>Know your cycle.</h1>\n<Button>Start free</Button>\n```\nOpened a pull request.')
  // Unfenced code, as an app's screen reader text shows it.
  const plain = ['Claude', 'Fix it', 'Use this:', 'const total = items.length;', 'return total', 'That should work.']
  assert.equal(extractReply(before, plain, 'Fix it'), 'Use this:\nconst total = items.length;\nreturn total\nThat should work.')
})

test('a short follow-up ("2") is found as its own line, not inside the earlier answer', () => {
  const before = ['Which one?', '1. Rewrite it in 2 steps', '2. Keep it as is']
  const after = [...before, '2', 'Option 2 it is: keeping it as is.']
  const r = findReply(before, after, '2')
  assert.equal(r.found, true)
  assert.equal(r.reply, 'Option 2 it is: keeping it as is.')
})

test('newText: only what a watched chat added', async () => {
  const { newText } = await import('../src/main/extract.ts')
  assert.equal(newText('Which one?\n1. A\n2. B', 'Which one?\n1. A\n2. B'), '')
  assert.equal(newText('Working on it.', 'Working on it.\nDone: applied to Contoso Labs.'), 'Done: applied to Contoso Labs.')
  assert.equal(newText('Step one.\nAllow Claude to use Chrome?', 'Step one.\nApplied to the first role.'), 'Applied to the first role.')
  assert.equal(newText('', 'Hello'), 'Hello')
})

test("Gemini's account and apps panel is not part of the answer", () => {
  const lines = [
    'Explain the derivative of x^2',
    'The derivative of x² is 2x.',
    'Use the power rule: bring the 2 down and lower the exponent by one.',
    'someone@example.com Seus apps estão conectados ao Gemini Google Workspace conectado',
    'Inclui serviços como Gmail, Agenda e Drive',
    'Serviços da Pesquisa conectados',
    'Fazer upgrade',
  ]
  const r = extractReply(['Gemini', 'Hello, Daniel'], lines, 'Explain the derivative of x^2')
  assert.equal(r, 'The derivative of x² is 2x.\nUse the power rule: bring the 2 down and lower the exponent by one.')
})

test('a short first line with context after it is found as its own line', () => {
  const prompt = 'Fix the login bug\n\nContext about me: I use TypeScript and Electron for this app.'
  const r = findReply([], ['Older chat line', 'Fix the login bug', 'Context about me: I use TypeScript and Electron for this app.', 'Sure, here is the fix for the login.'], prompt)
  assert.deepEqual(r, { found: true, reply: 'Sure, here is the fix for the login.' })
})
