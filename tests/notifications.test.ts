import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addNote, NOTE_KEEP_MS, noteLine, noteLines, parseBanner, type Note } from '../src/shared/notifications.ts'

const APPS = ['Messages', 'Slack', 'Mail', 'Calendar']

test('banners: named parts, a description that starts with the app, or the app as the first text', () => {
  assert.deepEqual(
    parseBanner(
      'Slack',
      [
        { id: 'title', text: 'Dana' },
        { id: 'body', text: 'are you free at 3?' },
      ],
      APPS,
    ),
    { app: 'Slack', title: 'Dana', body: 'are you free at 3?' },
  )
  assert.deepEqual(parseBanner('Messages, Mom, Call me when you can', [], APPS), { app: 'Messages', title: 'Mom', body: 'Call me when you can' })
  assert.deepEqual(
    parseBanner(
      '',
      [
        { id: '', text: 'Mail' },
        { id: '', text: 'Ana Lima' },
        { id: '', text: 'Lunch moved to 1:30' },
      ],
      APPS,
    ),
    { app: 'Mail', title: 'Ana Lima', body: 'Lunch moved to 1:30' },
  )
  assert.deepEqual(parseBanner('', [{ id: 'title', text: 'Battery low' }], APPS), { app: 'Notification', title: 'Battery low', body: '' })
  assert.equal(parseBanner('', [], APPS), null)
})

test('the list: newest first, repeats once, codes hidden, two hours', () => {
  const T = 1_000_000
  let l: Note[] = []
  l = addNote(l, { key: 'a', app: 'Slack', title: 'Dana', body: 'are you free?' }, T)
  l = addNote(l, { key: 'b', app: 'Slack', title: 'Dana', body: 'are you free?' }, T + 1)
  assert.equal(l.length, 1)
  l = addNote(l, { key: 'c', app: 'Messages', title: 'Bank', body: 'Your code is sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789ABCD' }, T + 2)
  assert.match(l[0].body, /\[hidden:/)
  assert.equal(noteLine(l[1]), 'Slack · Dana: are you free?')
  assert.match(noteLines(l, T + 60_000), /^1\. 1 min ago · Messages · Bank/)
  assert.match(noteLines(l, T + 60_000, 'slack'), /^2\. .*Slack · Dana/)
  assert.match(noteLines(l, T + NOTE_KEEP_MS + 5), /No notifications/)
})
