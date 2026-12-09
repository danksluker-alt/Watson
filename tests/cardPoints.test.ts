import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cardPoints } from '../src/shared/cardPoints.ts'

test('a short sentence stays a sentence', () => {
  assert.equal(cardPoints('Plays music on Spotify or Apple Music.'), null)
  assert.equal(cardPoints(''), null)
  assert.equal(cardPoints(undefined), null)
})

test('a run-on semicolon list becomes tidy points', () => {
  const body = 'Open apps, files and websites; control volume, mute, dark or light mode; read the screen and windows; arrange windows; tidy the desktop.'
  assert.deepEqual(cardPoints(body), ['Open apps, files and websites', 'Control volume, mute, dark or light mode', 'Read the screen and windows', 'Arrange windows', 'Tidy the desktop'])
})

test('lines and bullets the model wrote are kept, marks dropped', () => {
  assert.deepEqual(cardPoints('- timers\n- reminders\n• notes'), ['Timers', 'Reminders', 'Notes'])
})

test('a long comma list of short items becomes points', () => {
  const body = 'timers, reminders, calendar events, notes, weather, stocks, music playback, keep-awake, focus sessions, and arithmetic'
  assert.deepEqual(cardPoints(body), ['Timers', 'Reminders', 'Calendar events', 'Notes', 'Weather', 'Stocks', 'Music playback', 'Keep-awake'])
})

test('a real paragraph with sentences is left alone', () => {
  const body = 'I read the window you are in, so you can ask about it. If the text is too thin, I take one picture, but never of private apps, and nothing is kept.'
  assert.equal(cardPoints(body), null)
})
