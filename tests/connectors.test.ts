import assert from 'node:assert/strict'
import { test } from 'node:test'
import { accountOnScreen, connectCard, connectorPrompt, isConnectPage, notConnected, serviceOf } from '../src/shared/connectors.ts'

test('services by id or name', () => {
  assert.equal(serviceOf('google_calendar')?.name, 'Google Calendar')
  assert.equal(serviceOf('Google Calendar')?.id, 'google_calendar')
  assert.equal(serviceOf('gmail')?.id, 'gmail')
  assert.equal(serviceOf('calendar')?.id, 'google_calendar')
  assert.equal(serviceOf('myspace'), undefined)
})

test('the account a page is signed in to', () => {
  assert.equal(accountOnScreen(['Google Calendar', 'Today', 'Google Account: Dana Smith', '(Dana@Work.com)']), undefined)
  assert.equal(accountOnScreen(['Google Calendar', 'Google Account: Dana Smith (Dana@Work.com)', 'Meet with sam@x.com']), 'dana@work.com')
  assert.equal(accountOnScreen(['Signed in as lee@school.edu', 'Inbox']), 'lee@school.edu')
  assert.equal(accountOnScreen(['Lunch with sam@x.com']), undefined)
})

test('the prompt asks for the account check first, and the answer is read', () => {
  const s = serviceOf('google_calendar')!
  const p = connectorPrompt(s, 'Add "Team sync" every Monday 9–9:30 starting Dec 7 with the Zoom link https://zoom.us/j/123.', 'dana@work.com')
  assert.match(p, /^Using your Google Calendar connector/)
  assert.match(p, /signed in as dana@work\.com/)
  assert.match(p, /reply with "NOT CONNECTED"/)
  assert.deepEqual(notConnected('NOT CONNECTED. I can see dana@gmail.com.'), { account: 'dana@gmail.com' })
  assert.deepEqual(notConnected("I don't have access to your Google Calendar."), {})
  assert.equal(notConnected('Done: I added Team sync on Mondays.'), null)
})

test('the connect card names the steps and only opens known pages', () => {
  const c = connectCard('chatgpt', 'ChatGPT', serviceOf('google_calendar')!, 'dana@work.com', 'dana@gmail.com')
  assert.equal(c.url, 'https://chatgpt.com/#settings/Connectors')
  assert.match(c.steps[2], /dana@work\.com/)
  assert.ok(isConnectPage(c.url) && !isConnectPage('https://evil.example/connectors'))
})

test('review fixes: only real aliases, and a normal answer is not "not connected"', () => {
  assert.equal(serviceOf('outlook_calendar'), undefined)
  assert.equal(serviceOf('calendar')?.id, 'google_calendar')
  assert.equal(notConnected("Done. I don't have access to the meeting notes, but I added the event."), null)
  assert.equal(notConnected('Not connected yet, but here is a tip.'), null)
})
