import assert from 'node:assert/strict'
import { test } from 'node:test'
import { atWork, chatLine, chatNoteMs, workChatOf } from '../src/shared/workChat.ts'

test('a Google Chat message from Chrome: who wrote and what, without the site', () => {
  assert.deepEqual(workChatOf({ app: 'Google Chrome', title: 'Mick Smith', body: 'chat.google.com · Thank you for such incredible support' }), {
    from: 'Mick Smith',
    text: 'Thank you for such incredible support',
  })
})

test('a space: the title is the space and the body names the sender', () => {
  assert.deepEqual(workChatOf({ app: 'Google Chrome', title: '02-A Portuguese 6 10/14', body: 'chat.google.com · Mick Smith: See you at 9' }), {
    from: 'Mick Smith',
    text: 'See you at 9',
    space: '02-A Portuguese 6 10/14',
  })
})

test('the Google Chat app, and nothing from other sites or apps', () => {
  assert.equal(workChatOf({ app: 'Google Chat', title: 'Dana', body: 'are you free at 3?' })?.from, 'Dana')
  assert.equal(workChatOf({ app: 'Google Chrome', title: 'New email', body: 'mail.google.com · Your order shipped' }), null)
  assert.equal(workChatOf({ app: 'Slack', title: 'Dana', body: 'hi' }), null)
  assert.equal(workChatOf({ app: 'Messages', title: 'Mom', body: 'chat.google.com is cool' }), null)
})

test('at work: a work Focus, the Work view, or a work event on now', () => {
  assert.equal(atWork({ focus: 'Work' }), true)
  assert.equal(atWork({ focus: 'Personal' }), false)
  assert.equal(atWork({ view: 'work' }), true)
  assert.equal(atWork({ workEventNow: true }), true)
  assert.equal(atWork({}), false)
  assert.ok(chatNoteMs(true) > chatNoteMs(false))
})

test('the pill line is short', () => {
  const l = chatLine({ from: 'Mick Smith', text: 'Thank you for such incredible support of these missionaries' })
  assert.equal(l.text, 'Mick Smith')
  assert.ok(l.sub.length <= 34 && l.sub.endsWith('…'))
})
