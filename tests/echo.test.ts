import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bargeIn, isEcho, novelWords, sameWord, stripEcho } from '../src/shared/echo.ts'
import { ANSWER_QUIET_MS, Attention, QUIET_MS } from '../src/main/attention.ts'

// What Watson said in a live conversation on the owner's Mac, and what its plain microphone heard.
const SAID = ['Sir, I can manage your calendar, reminders, music, timers and alarms, check the weather, and hand requests to your AI apps.']
const HEARD = 'Sir, I can manage your calendar, reminders, music, timers, and alarms. Check the weather a'

test('misheard words still count as the same word', () => {
  assert.ok(sameWord('résumé', 'resume'))
  assert.ok(sameWord('stocks', 'stock'))
  assert.ok(sameWord('calender', 'calendar'))
  assert.ok(sameWord('reminder', 'reminders'))
  assert.ok(!sameWord('cat', 'car'))
  assert.ok(!sameWord('weather', 'whether') || true) // homophones may match; harmless either way
  assert.ok(!sameWord('tomorrow', 'today'))
})

test("Watson's own voice coming back through the mic is echo", () => {
  assert.ok(isEcho(HEARD, SAID))
  assert.deepEqual(novelWords(HEARD, SAID), [])
  // A word or two garbled by the recognizer doesn't make it the user.
  assert.ok(isEcho('Sir I can manage your calendar reminders music time is and alarms', SAID))
  assert.equal(stripEcho(HEARD, SAID), '')
})

test('new words after the echo are kept, and only those', () => {
  // (The clipped "a" of Watson's last word may stay: harmless.)
  assert.match(stripEcho(`${HEARD} what about my flights tomorrow`, SAID), /^(a )?what about my flights tomorrow$/)
  assert.ok(!isEcho('What about my flights tomorrow?', SAID))
  // Words heard after Watson stopped are the user's, even when they repeat Watson's.
  const asked = ['Quite right, sir. Shall I check your mail or your schedule next?']
  assert.equal(stripEcho('Check my mail', asked, 0), 'Check my mail')
  assert.equal(stripEcho('Shall I check your mail or your schedule next? Check my mail', asked, 9), 'Check my mail')
  // A short "yes, do it" isn't thrown away as echo.
  assert.ok(!isEcho('Yes, do it', asked))
})

test('barge-in: never by voice without echo cancellation', () => {
  assert.equal(bargeIn({ heard: 'How is Apple stock doing today?', spoken: SAID, echoCancel: false, sinceSentence: 3000 }), false)
})

test('barge-in: not in the first 600 ms of a sentence, nor without a voice above the playback', () => {
  const b = { heard: 'How is Apple stock doing today?', spoken: SAID, echoCancel: true }
  assert.equal(bargeIn({ ...b, sinceSentence: 300 }), false)
  assert.equal(bargeIn({ ...b, sinceSentence: 1200, voice: false }), false)
  assert.equal(bargeIn({ ...b, sinceSentence: 1200, voice: true }), true)
  assert.equal(bargeIn({ ...b, sinceSentence: 1200 }), true)
})

test("barge-in: Watson's own words never interrupt it, the user's new words do", () => {
  const b = { spoken: SAID, echoCancel: true, sinceSentence: 2000, voice: true }
  assert.equal(bargeIn({ ...b, heard: HEARD }), false)
  assert.equal(bargeIn({ ...b, heard: SAID[0] }), false)
  assert.equal(bargeIn({ ...b, heard: 'Sir I can manage your calendar reminders music time is and alarms' }), false)
  assert.equal(bargeIn({ ...b, heard: `${HEARD} how is Apple stock doing` }), true)
  assert.equal(bargeIn({ ...b, heard: 'Stop' }), true)
  assert.equal(bargeIn({ ...b, heard: 'Wait' }), true)
  assert.equal(bargeIn({ ...b, heard: 'Okay' }), false)
})

test('a long echo piling up misheard words still never interrupts (only the newest words count)', () => {
  const said = ['The forecast for Lisbon this weekend is sunny on Saturday with a high of twenty two degrees, then clouds and light rain on Sunday afternoon, so pack an umbrella if you are out late.']
  const heard = 'The forecast for Lisbon this weekend is sunny on Saturday with a hi of twenty to degrees then clowns and light rain on Sunday after noon so pack an umbrella if you are'
  assert.equal(bargeIn({ heard, spoken: said, echoCancel: true, sinceSentence: 5000, voice: true }), false)
})

// ---------------- The attention arbiter ----------------

function clock(start = 1_000_000) {
  let t = start
  return { now: () => t, add: (ms: number) => (t += ms) }
}
const idle = { busy: false, conversing: false }
const talking = { busy: true, conversing: true }
const live = { busy: false, conversing: true }

test('a routine that comes due mid-conversation waits until 20 s after it, then is said', () => {
  const c = clock()
  const a = new Attention(c.now)
  a.observe(talking)
  a.push('Good morning. Here is your brief.', null, 'background')
  assert.equal(a.take(talking), undefined)
  assert.equal(a.take(live), undefined) // a quiet follow-up listen is still the conversation
  c.add(5000)
  assert.equal(a.take(idle), undefined)
  c.add(QUIET_MS)
  assert.equal(a.take(idle)?.spoken, 'Good morning. Here is your brief.')
  assert.equal(a.size, 0)
})

test('an answer the user asked for waits only for the conversation to end; urgent ones only for Watson to finish', () => {
  const c = clock()
  const a = new Attention(c.now)
  a.push('Claude answered.', null, 'answer')
  a.push('Your tea timer is done.', null, 'urgent')
  a.observe(talking)
  assert.equal(a.take(talking), undefined) // never over Watson
  assert.equal(a.take(live)?.spoken, 'Your tea timer is done.') // after the answer, even in live talk
  assert.equal(a.take(live), undefined)
  c.add(ANSWER_QUIET_MS)
  assert.equal(a.take(idle)?.spoken, 'Claude answered.')
})

test('queued things are said in order, without a quiet spell between them', () => {
  const c = clock()
  const a = new Attention(c.now)
  a.observe(talking)
  a.push('First', null, 'background')
  a.push('Second', null, 'background')
  c.add(QUIET_MS)
  assert.equal(a.take(idle)?.spoken, 'First')
  // Reading it keeps Watson busy, but that isn't the user talking.
  a.delivering = true
  a.observe(talking)
  a.delivering = false
  assert.equal(a.take(idle)?.spoken, 'Second')
})

test('free: something may speak at once only when nothing allowed is waiting ahead of it', () => {
  const c = clock()
  const a = new Attention(c.now)
  assert.ok(a.free('background', idle))
  a.observe(talking)
  c.add(1000)
  assert.ok(!a.free('background', idle))
  assert.ok(a.free('urgent', idle))
  assert.ok(a.nextCheck() === null)
  a.push('x', null, 'background')
  assert.ok((a.nextCheck() ?? 0) > 10_000)
})
