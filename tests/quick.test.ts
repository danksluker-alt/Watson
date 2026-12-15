import assert from 'node:assert/strict'
import { test } from 'node:test'
import { calculate, formatNumber, matchAwake, matchFocus, matchPlay } from '../src/shared/quick.ts'

test('arithmetic said or typed', () => {
  assert.equal(calculate("What's 18% of 64?")?.value, 11.52)
  assert.equal(calculate('12 times 7')?.value, 84)
  assert.equal(calculate('what is 2 to the power of 10')?.value, 1024)
  assert.equal(calculate('square root of 144')?.value, 12)
  assert.equal(calculate('(3 + 4) * 2')?.value, 14)
  assert.equal(calculate('100 divided by 8')?.value, 12.5)
  assert.equal(calculate('1,250 minus 75')?.value, 1175)
  assert.equal(calculate('5 squared plus 1')?.value, 26)
  assert.equal(calculate('-3 + 10')?.value, 7)
})

test('not arithmetic', () => {
  assert.equal(calculate('What is the weather in Lisbon'), null)
  assert.equal(calculate('How tall is the Eiffel Tower'), null)
  assert.equal(calculate('Remind me at 5 to call mom'), null)
  assert.equal(calculate('42'), null)
  assert.equal(calculate('process(1)'), null)
})

test('numbers are written plainly', () => {
  assert.equal(formatNumber(11.52), '11.52')
  assert.equal(formatNumber(1234567), '1,234,567')
  assert.equal(formatNumber(1 / 3), '0.333333')
})

test('focus sessions', () => {
  assert.deepEqual(matchFocus('Start a focus session'), { action: 'start', minutes: 25 })
  assert.deepEqual(matchFocus('pomodoro'), { action: 'start', minutes: 25 })
  assert.deepEqual(matchFocus('Focus for 50 minutes'), { action: 'start', minutes: 50 })
  assert.deepEqual(matchFocus('start a focus session for forty-five minutes'), { action: 'start', minutes: 45 })
  assert.deepEqual(matchFocus('Stop the focus session'), { action: 'stop' })
  assert.equal(matchFocus('Help me focus on my essay'), null)
})

test('keeping the Mac awake', () => {
  assert.deepEqual(matchAwake('Keep my Mac awake'), { action: 'start', minutes: 0 })
  assert.deepEqual(matchAwake('keep my mac awake for 2 hours'), { action: 'start', minutes: 120 })
  assert.deepEqual(matchAwake("Don't let my computer sleep for 30 minutes"), { action: 'start', minutes: 30 })
  assert.deepEqual(matchAwake('Let my Mac sleep'), { action: 'stop' })
  assert.equal(matchAwake('I need to stay awake for my exam'), null)
})

test('try again: plain retries only', async () => {
  const { isRetry } = await import('../src/shared/quick.ts')
  for (const t of ['try again', 'Try again.', 'please try that again', 'retry', 'can you try it again?', 'do it again', 'one more time', 'okay, try again please']) assert.ok(isRetry(t), t)
  for (const t of ['try again to call mom', 'retry the summary of my lecture in Notes with Claude', 'again and again', 'try the new app']) assert.ok(!isRetry(t), t)
})

test('everyday phrasings stay local: a timer with a purpose, a focus length first, keep awake with a reason, a website', async () => {
  const q = await import('../src/shared/quick.ts')
  const { matchRecordCommand } = await import('../src/shared/recording.ts')
  assert.deepEqual(q.matchTimer('Set a timer for 25 minutes for deep work'), { action: 'start', seconds: 1500, label: 'deep work' })
  assert.deepEqual(q.matchTimer('set a timer for 10 minutes'), { action: 'start', seconds: 600 })
  assert.deepEqual(q.matchFocus('Start a 50 minute focus session'), { action: 'start', minutes: 50 })
  assert.deepEqual(q.matchAwake('Keep my Mac awake while I download this'), { action: 'start', minutes: 0 })
  assert.deepEqual(q.matchAwake('keep my mac awake for 2 hours until the upload is done'), { action: 'start', minutes: 120 })
  assert.deepEqual(q.siteFor('YouTube'), { name: 'YouTube', url: 'https://www.youtube.com' })
  assert.equal(q.siteFor('Photoshop'), null)
  assert.deepEqual(matchRecordCommand('Record this meeting'), { action: 'start', kind: 'meeting' })
  assert.deepEqual(matchRecordCommand('Record this zoom call'), { action: 'start', kind: 'call' })
})

test('"copy it" copies Watson’s last words, cleaned for pasting', async () => {
  const q = await import('../src/shared/quick.ts')
  for (const t of ['Copy it', 'copy that', 'Copy the post to my clipboard', 'please copy it', 'copy what you wrote']) assert.equal(q.matchCopy(t), true, t)
  for (const t of ['copy this', 'copy the file to my desktop', 'copy my notes from yesterday into an email', 'Copy Ana on the email']) assert.equal(q.matchCopy(t), false, t)
  assert.equal(q.copyableText('## Christmas\n\n**Merry Christmas!** 🎄 Grateful for my *wife*.\n\n- love\n- joy\n\n[our photo](https://x.com/p)'), 'Christmas\n\nMerry Christmas! 🎄 Grateful for my wife.\n\n• love\n• joy\n\nour photo')
})

test('a hyphenated "10-minute timer" starts right away', async () => {
  const { matchTimer } = await import('../src/shared/quick.ts')
  assert.deepEqual(matchTimer('Start a 10-minute timer please'), { action: 'start', seconds: 600 })
  assert.deepEqual(matchTimer('Set a 1-hour timer'), { action: 'start', seconds: 3600 })
})

test('names, dates and ranges written with / or - are not sums unless asked to calculate', () => {
  for (const t of ["What's 9/11?", 'what is 24/7', 'what is 1-800', 'what is 2020-2021']) assert.equal(calculate(t), null, t)
  assert.equal(calculate('calculate 9/11')?.value, 9 / 11)
  assert.equal(calculate('100-37')?.value, 63)
  assert.equal(calculate("what's 12 / 4")?.value, 3)
})

test('"play X" goes straight to the music app; videos, games and other apps do not', () => {
  assert.deepEqual(matchPlay('Play Clair de Lune on Spotify'), { query: 'Clair de Lune', kind: 'track', app: 'spotify' })
  for (const t of ['play gentle piano after this song', 'play Clair de Lune next', 'play Married Life when this song ends']) assert.equal(matchPlay(t), null, t)
  // Said the polite way, the instant path still plays it (no model call).
  assert.deepEqual(matchPlay('Play Hello by Adele on Spotify please'), { query: 'Hello by Adele', kind: 'track', app: 'spotify' })
  assert.deepEqual(matchPlay('Hey, can you play Hello by Adele?'), { query: 'Hello by Adele', kind: 'track' })
  assert.deepEqual(matchPlay('play the album Abbey Road'), { query: 'Abbey Road', kind: 'album' })
  assert.deepEqual(matchPlay('play my workout playlist'), { query: 'workout', kind: 'playlist' })
  assert.deepEqual(matchPlay('play songs by Coldplay'), { query: 'Coldplay', kind: 'artist' })
  assert.equal(matchPlay('Can you play Bohemian Rhapsody please')?.query, 'Bohemian Rhapsody')
  for (const t of ['play', 'play next', 'pause the music', 'play a video about cats', 'play Clair de Lune on YouTube', 'play it again', 'play chess with me', 'play the TED one', 'play the second one', 'listen to me', 'play along', 'put on my jacket', 'put on the kettle', 'play back my last recording', 'listen to my voicemail', 'listen to my messages', 'play my voice memo', 'put on some coffee', 'put on some sunscreen'])
    assert.equal(matchPlay(t), null, t)
})

test('matchPlay leaves described songs and "next" to the model, plain names stay local', () => {
  for (const t of ['can you play up theme song next?', 'play the Up theme song', 'play the song from Frozen', 'play the Interstellar soundtrack', 'play the Disney cartoon theme', 'play Clair de Lune next'])
    assert.equal(matchPlay(t), null, t)
  assert.equal(matchPlay('play Clair de Lune')?.query, 'Clair de Lune')
  assert.equal(matchPlay('play songs by Hans Zimmer')?.kind, 'artist')
})
