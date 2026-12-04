import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Approvals, payloadHash, stableJson } from '../src/main/approval.ts'
import { gateReply, handoffOutcome, HEDGE, oneQuestion, outcomeNote, PENDING, type Outcome, userWhy } from '../src/shared/outcomes.ts'
import { DOUBLE_MS, HOLD_MS, pttIdle, pttStep, type PttAction, type PttEvent } from '../src/shared/holdToTalk.ts'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { AwakeClock, MAX_AGE_MS, PendingHandoffs } from '../src/main/durableHandoffs.ts'

// ---------------- Durable hand-offs ----------------

test('a pending hand-off is written down until it is answered, and old ones are let go', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'watson-handoffs-')), 'handoffs.json')
  const p = new PendingHandoffs(file)
  const now = Date.now()
  p.add({ jobId: 'j1', agentId: 'claude', agent: 'Claude', prompt: 'Fix the bug', typed: 'Fix the bug', bundleId: 'com.anthropic.claudefordesktop', sentAt: now - 1000 })
  p.add({ jobId: 'j2', agentId: 'grok', agent: 'Grok', prompt: 'Old', typed: 'Old', bundleId: 'com.apple.Safari', sentAt: now - MAX_AGE_MS - 1 })
  const again = new PendingHandoffs(file).list(now)
  assert.deepEqual(again.map((r) => r.jobId), ['j1'])
  assert.equal(again[0].promptHash, payloadHash('Fix the bug'))
  p.remove('j1')
  assert.deepEqual(new PendingHandoffs(file).list(now), [])
  assert.deepEqual(new PendingHandoffs(path.join(os.tmpdir(), 'nope', 'x.json')).list(), [])
})

test('waiting counts awake time only; just after waking, failures are forgiven', () => {
  const c = new AwakeClock()
  assert.equal(c.now(1000), 1000)
  c.suspend(2000)
  assert.ok(c.asleep && c.waking(2500))
  assert.equal(c.now(2000 + 8 * 3600_000), 2000)
  c.resume(2000 + 8 * 3600_000)
  assert.equal(c.now(3000 + 8 * 3600_000), 3000)
  assert.ok(c.waking(3000 + 8 * 3600_000))
  assert.ok(!c.waking(2000 + 8 * 3600_000 + 61_000))
})

// ---------------- Approval bound to the payload ----------------

test('the same payload always hashes the same, whatever the key order', () => {
  assert.equal(stableJson({ b: 1, a: { d: 2, c: [3, { f: 4, e: 5 }] } }), '{"a":{"c":[3,{"e":5,"f":4}],"d":2},"b":1}')
  assert.equal(payloadHash({ to: 'Sam', text: 'Hi' }), payloadHash({ text: 'Hi', to: 'Sam' }))
  assert.notEqual(payloadHash({ to: 'Sam', text: 'Hi' }), payloadHash({ to: 'Sam', text: 'Hi!' }))
  assert.equal(payloadHash({ a: 1, b: undefined }), payloadHash({ a: 1 }))
})

test('an OK counts only for the hash that was shown', () => {
  const a = new Approvals()
  const h = a.bind('c1', { agent: 'claude', text: 'Email Sarah' })
  assert.deepEqual(a.answer('c1', true, 'nope'), { ok: false, reason: 'stale' })
  const r = a.answer('c1', true, h)
  assert.ok(r.ok)
  assert.deepEqual(r.ok && r.payload, { agent: 'claude', text: 'Email Sarah' })
  // One approval, one run.
  assert.deepEqual(a.answer('c1', true, h), { ok: false, reason: 'unknown' })
})

test('a changed payload must be approved again, and the approved copy is what runs', () => {
  const a = new Approvals()
  const payload = { agent: 'claude', text: 'Email Sarah: launch is Friday' }
  const h1 = a.bind('c2', payload)
  // Changing the caller's object afterwards changes nothing: a frozen copy was taken.
  payload.text = 'Email everyone'
  assert.equal(a.payload<{ text: string }>('c2')?.text, 'Email Sarah: launch is Friday')
  const h2 = a.update('c2', { agent: 'claude', text: 'Email Sarah: launch is Monday' })
  assert.ok(h2 && h2 !== h1)
  assert.equal(a.version('c2'), 2)
  assert.deepEqual(a.answer('c2', true, h1), { ok: false, reason: 'stale' })
  const r = a.answer('c2', true, h2!)
  assert.ok(r.ok)
  const approved = (r.ok ? r.payload : null) as { text: string }
  assert.equal(approved.text, 'Email Sarah: launch is Monday')
  assert.throws(() => {
    approved.text = 'tampered'
  })
})

test('a No needs no hash and clears the entry', () => {
  const a = new Approvals()
  a.bind('c3', { x: 1 })
  assert.deepEqual(a.answer('c3', false, undefined), { ok: false, reason: 'declined' })
  assert.equal(a.hash('c3'), null)
})

// ---------------- Outcomes gate the wording ----------------

const unverified: Outcome = { tool: 'add_calendar_event', status: 'unverified', what: 'Dentist', why: 'it wasn’t in the calendar when read back' }

test('a verified action keeps its wording', () => {
  const r = 'Added "Dentist" tomorrow at 3. You\'re free then.'
  assert.equal(gateReply(r, [{ tool: 'add_calendar_event', status: 'done', what: 'Dentist' }]), r)
  assert.equal(gateReply(r, []), r)
})

test('an unverified action never says done, added or sent', () => {
  const out = gateReply('Added "Dentist" on Saturday at 3:00 PM. You\'re free then.', [unverified])
  assert.ok(out.startsWith(HEDGE), out)
  assert.ok(!/\badded\b/i.test(out), out)
  assert.ok(out.includes("You're free then."), out)
  assert.equal(gateReply('Done.', [unverified]), HEDGE)
  assert.equal(gateReply('Sent to Claude.', [{ tool: 'delegate', status: 'unverified', what: 'x' }]), HEDGE)
})

test('a hand-off waiting for its Send card is pending: no "sent" until the user OKs it', () => {
  const waiting = handoffOutcome('delegate', 'claude', 'Not sent yet: nothing has been typed into Claude.')
  assert.equal(waiting.status, 'pending')
  assert.equal(handoffOutcome('delegate', 'claude', 'Not typed yet: if Claude has chats…').status, 'pending')
  assert.equal(handoffOutcome('delegate', 'claude', 'Sent to Claude. Its answer will be summarized…').status, 'done')
  assert.equal(gateReply('Sent it to Claude.', [waiting]), PENDING)
  assert.equal(gateReply('I’ve handed that to Claude. I’ll tell you what comes back.', [waiting]), `${PENDING} I’ll tell you what comes back.`)
  const ask = 'Say send or press Send on the card.'
  assert.equal(gateReply(ask, [waiting]), ask)
  // Its note is passed on as it is (it already tells the model what to say).
  assert.equal(outcomeNote(waiting, 'Not sent yet.'), 'Not sent yet.')
})

test('a reply that is already honest is left alone', () => {
  const r = "I tried to add it, but I couldn't confirm it was saved."
  assert.equal(gateReply(r, [unverified]), r)
})

test('a failed action says so with the reason', () => {
  const out = gateReply('Added it to your calendar.', [{ tool: 'add_calendar_event', status: 'failed', what: 'Dentist', why: 'Calendar access is off.' }])
  assert.equal(out, "That didn't go through: Calendar access is off.")
})

test('the tool result tells the model the status; done results are unchanged', () => {
  assert.equal(outcomeNote({ tool: 't', status: 'done', what: 'x' }, 'Added X.'), 'Added X.')
  assert.match(outcomeNote(unverified, 'Added X.'), /^UNVERIFIED: Added X\. .*couldn't confirm/)
})

test('at most one question per reply', () => {
  assert.equal(oneQuestion('Which day works? And what time? Also, where?'), 'Which day works?')
  assert.equal(oneQuestion('Sure. Which day works for you? I can do mornings. What time?'), 'Sure. Which day works for you? I can do mornings.')
  assert.equal(oneQuestion('It is 21 degrees. Want the forecast?'), 'It is 21 degrees. Want the forecast?')
})

// ---------------- Hold to talk ----------------

function run(events: [PttEvent['type'], number][]): PttAction[] {
  let s = pttIdle()
  const actions: PttAction[] = []
  for (const [type, at] of events) {
    const r = pttStep(s, { type, at })
    s = r.state
    if (r.action) actions.push(r.action)
  }
  return actions
}

test('hold, talk, let go: listen, then send', () => {
  assert.deepEqual(run([['down', 0], ['tick', 200], ['up', HOLD_MS + 500]]), ['start', 'send'])
})

test('a single short tap does nothing in the end', () => {
  assert.deepEqual(run([['down', 0], ['up', 80], ['tick', 80 + DOUBLE_MS + 10]]), ['start', 'cancel'])
})

test('a double tap is hands-free until the next tap', () => {
  assert.deepEqual(run([['down', 0], ['up', 80], ['down', 200], ['up', 260], ['tick', 5000], ['down', 9000], ['up', 9100]]), ['start', 'handsFree', 'send'])
})

test('the key used in a shortcut (⌥E) cancels instead of talking', () => {
  assert.deepEqual(run([['down', 0], ['other', 150], ['up', 400]]), ['start', 'cancel'])
})

test('listening that ended elsewhere (Esc) resets the key', () => {
  assert.deepEqual(run([['down', 0], ['up', 80], ['down', 200], ['reset', 300], ['down', 5000], ['up', 6000]]), ['start', 'handsFree', 'start', 'send'])
})

test('while streaming, only the first question is let through', async () => {
  const { QuestionLimiter } = await import('../src/shared/outcomes.ts')
  const q = new QuestionLimiter()
  const said = ['Sure. Whi', 'ch day? I can do 3.5 hours. And wh', 'at time? Thanks.'].map((d) => q.push(d)).join('') + q.flush()
  assert.equal(said, 'Sure. Which day? I can do 3.5 hours. Thanks.')
})

test('a failure reason shown to the user is its first sentence, never the notes meant for the model', () => {
  const why = 'I couldn\'t start "Clair de Lune" in Spotify. Tell the user in one short sentence: Connect Spotify lets Watson play it.'
  const said = gateReply('Playing Clair de Lune now.', [{ tool: 'music', status: 'failed', what: 'Clair de Lune', why }])
  assert.equal(said, 'That didn\'t go through: I couldn\'t start "Clair de Lune" in Spotify.')
  assert.equal(userWhy('No list called Groceries. Already added (never add these again): milk.'), 'No list called Groceries')
})
