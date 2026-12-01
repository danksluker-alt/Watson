import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  asksForScreenshot,
  asksToSee,
  chatOptions,
  clipScreenText,
  currentChat,
  decideAuto,
  pickFromAnswer,
  RECENT_CHAT_MS,
  sameChatTitle,
  textTooThin,
  usableTitle,
  type ChatRead,
} from '../src/main/chats.ts'

const read: ChatRead = {
  current: 'Weekend trip ideas - Claude',
  chats: [
    { title: 'Weekend trip ideas', current: true },
    { title: 'Quarterly budget review' },
    { title: 'Recipe ideas for Sunday' },
    { title: 'Quarterly budget review' },
  ],
  mode: 'Claude',
}

test('chat titles match loosely but not wrongly', () => {
  assert.ok(sameChatTitle('Weekend trip ideas', 'weekend  trip ideas'))
  assert.ok(sameChatTitle('Weekend trip ideas - Claude', 'Weekend trip ideas'))
  assert.ok(sameChatTitle('Quarterly budget rev…', 'Quarterly budget review'))
  assert.ok(sameChatTitle('It’s a plan', "it's a plan"))
  assert.ok(!sameChatTitle('Weekend trip', 'Weekend trip ideas'))
  assert.ok(!sameChatTitle('Plan…', 'Planet facts')) // too short to trust a cut title
  assert.ok(!sameChatTitle(null, 'x'))
  assert.ok(!sameChatTitle('', ''))
})

test('generic titles are not real chat titles', () => {
  assert.equal(usableTitle('New chat'), null)
  assert.equal(usableTitle('Claude'), null)
  assert.equal(usableTitle('  Weekend   trip '), 'Weekend trip')
})

test('the open chat is read from the sidebar first, only in the chat view', () => {
  assert.equal(currentChat(read, 'Claude'), 'Weekend trip ideas')
  assert.equal(currentChat({ ...read, mode: 'Code' }, 'Claude'), null)
  assert.equal(currentChat({ current: 'Plan - Claude', chats: [] }), 'Plan - Claude')
  assert.equal(currentChat(null), null)
})

test('chat picker options: new, current, last used, then recent ones without repeats', () => {
  const { options, picks } = chatOptions(read, { chatMode: 'Claude', remembered: 'Launch plan' })
  assert.deepEqual(
    options.map((o) => o.title),
    ['New chat', 'Current chat: Weekend trip ideas', 'Launch plan', 'Quarterly budget review', 'Recipe ideas for Sunday'],
  )
  assert.deepEqual(picks[0], { kind: 'new' })
  assert.deepEqual(picks[1], { kind: 'open', title: 'Weekend trip ideas' })
  assert.deepEqual(picks[3], { kind: 'open', title: 'Quarterly budget review' })
  // The remembered chat is the open one: listed once.
  assert.equal(chatOptions(read, { remembered: 'Weekend trip ideas' }).options.length, 4)
  // In the Code view the sidebar holds sessions, not chats.
  assert.deepEqual(chatOptions({ ...read, mode: 'Code' }, { chatMode: 'Claude' }).options.map((o) => o.title), ['New chat'])
  assert.equal(chatOptions({ current: null, chats: Array.from({ length: 12 }, (_, i) => ({ title: `Chat number ${i}` })) }).options.length, 7)
})

test('dictation box rule: current if just used, else ask when there is a choice, else new', () => {
  const now = Date.now()
  assert.equal(decideAuto({ title: 'Weekend trip ideas', at: now - 60_000 }, read, now, 'Claude'), 'current')
  assert.equal(decideAuto({ title: 'Weekend trip ideas', at: now - RECENT_CHAT_MS - 1 }, read, now, 'Claude'), 'ask')
  assert.equal(decideAuto({ title: 'Something else', at: now }, read, now, 'Claude'), 'ask')
  assert.equal(decideAuto(undefined, { current: null, chats: [] }, now), 'new')
  assert.equal(decideAuto(undefined, null, now), 'new')
})

test('spoken picks: numbers, ordinals, new, current and title words', () => {
  const { options } = chatOptions(read, { chatMode: 'Claude' })
  assert.equal(pickFromAnswer('2', options), 1)
  assert.equal(pickFromAnswer('Number 3.', options), 2)
  assert.equal(pickFromAnswer('the third one', options), 2)
  assert.equal(pickFromAnswer('New chat', options), 0)
  assert.equal(pickFromAnswer('the current one', options), 1)
  assert.equal(pickFromAnswer('same chat', options), 1)
  assert.equal(pickFromAnswer('the recipe one', options), 3)
  assert.equal(pickFromAnswer('9', options), null)
  assert.equal(pickFromAnswer('what is the weather like in Lisbon this weekend and next', options), null)
  assert.equal(pickFromAnswer('', options), null)
})

test('screenshots only when the words ask for one', () => {
  assert.ok(asksToSee('Look at Robinhood and summarize my portfolio'))
  assert.ok(asksToSee('can you see this chart?'))
  assert.ok(!asksToSee("What's on my screen?"))
  assert.ok(asksForScreenshot('Send a screenshot of this to Claude and ask what is wrong'))
  assert.ok(asksForScreenshot('send claude a picture of my screen'))
  assert.ok(!asksForScreenshot('Ask Claude what is wrong with my code'))
})

test('screen text is de-duplicated and clipped', () => {
  const { text, clipped } = clipScreenText(['Total', 'Total', '  $12,480  ', '', 'AAPL'])
  assert.equal(text, 'Total\n$12,480\nAAPL')
  assert.equal(clipped, false)
  const long = clipScreenText(Array.from({ length: 2000 }, (_, i) => `line ${i}`), 500)
  assert.ok(long.clipped && long.text.length <= 500)
  assert.ok(textTooThin('Chart\n$'))
  assert.ok(!textTooThin(Array.from({ length: 6 }, () => 'Apple Inc. 12 shares, up 1.2% today').join('\n')))
})

test('the real Claude app in its Code view: sessions are not offered as chats', async () => {
  const { readFileSync } = await import('node:fs')
  const fixture = JSON.parse(readFileSync(new URL('./fixtures/claude-sidebar-code-view.json', import.meta.url), 'utf8')) as { read: ChatRead }
  // In the Code view only "New chat" (and Watson's own last chat) can be offered.
  assert.deepEqual(chatOptions(fixture.read, { chatMode: 'Claude' }).options.map((o) => o.title), ['New chat'])
  assert.deepEqual(chatOptions(fixture.read, { chatMode: 'Claude', remembered: 'Launch plan' }).options.map((o) => o.title), ['New chat', 'Launch plan'])
  assert.equal(decideAuto(undefined, fixture.read, Date.now(), 'Claude'), 'new')
  // The same read in the chat view: the open entry (AXARIACurrent) is the current chat.
  const chatView = { ...fixture.read, mode: 'Claude' }
  assert.equal(currentChat(chatView, 'Claude'), 'Weekend trip planner')
  assert.equal(chatOptions(chatView, { chatMode: 'Claude' }).options.length, 8)
})

test('wanting everything on a page reads all of it', async () => {
  const { wantsWholePage, clipScreenText, WHOLE_PAGE_MAX } = await import('../src/main/chats.ts')
  for (const t of ['Put all my homework from Learning Suite into my School reminders', 'add every assignment on this page to reminders', 'read the whole page', 'put all the due dates on this page in my calendar']) assert.equal(wantsWholePage(t), true, t)
  for (const t of ["what's on my screen", 'look at Robinhood', 'explain problem number 2', 'what is this page about']) assert.equal(wantsWholePage(t), false, t)
  const lines = Array.from({ length: 400 }, (_, i) => `Assignment ${i + 1} (HIST 201) — due Wed, Dec ${(i % 28) + 1}, 11:59 PM`)
  assert.equal(clipScreenText(lines).clipped, true)
  const full = clipScreenText(lines, WHOLE_PAGE_MAX)
  assert.equal(full.clipped, false)
  assert.ok(full.text.includes('Assignment 400'))
})

test('whole page only when everything goes somewhere; a look at the view keeps its picture', async () => {
  const { wantsWholePage } = await import('../src/main/chats.ts')
  assert.equal(wantsWholePage('Can you see the chart below?'), false)
  assert.equal(wantsWholePage('Are all the assignments graded?'), false)
  assert.equal(wantsWholePage('Put all my homework from this page into reminders'), true)
  assert.equal(wantsWholePage('add every quiz to my calendar'), true)
})
