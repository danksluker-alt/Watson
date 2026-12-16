import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseSend, sendMailScript, sendTarget, sendTime, slot, whenLabel } from '../src/shared/scheduledSend.ts'

const now = new Date(2026, 11, 1, 15, 10, 20)

test('when a scheduled message goes', () => {
  assert.equal(sendTime(undefined, 30, now).getTime(), new Date(2026, 11, 1, 15, 40).getTime())
  assert.equal(sendTime('17:00', undefined, now).getTime(), new Date(2026, 11, 1, 17, 0).getTime())
  assert.equal(sendTime('09:00', undefined, now).getTime(), new Date(2026, 11, 2, 9, 0).getTime())
  assert.equal(sendTime('2026-12-04T08:30', undefined, now).getTime(), new Date(2026, 11, 4, 8, 30).getTime())
  assert.throws(() => sendTime('15:10', undefined, new Date(2026, 11, 1, 15, 9, 50)), /now or past/)
  assert.throws(() => sendTime(undefined, 0, now), /now or past/)
  assert.throws(() => sendTime(undefined, 60 * 24 * 40, now), /30 days/)
  assert.throws(() => sendTime('soon', undefined, now), /Say when/)
  assert.deepEqual(slot(new Date(2026, 11, 1, 15, 40)), { time: '15:40', date: '2026-12-01' })
  assert.equal(whenLabel(new Date(2026, 11, 1, 15, 40), now), 'at 3:40 PM')
  assert.equal(whenLabel(new Date(2026, 11, 2, 9, 0), now), 'tomorrow at 9:00 AM')
})

test('what goes, frozen and read back', () => {
  const a = { kind: 'agent' as const, agentId: 'claude', name: 'Claude', text: 'Add the rent line', chat: 'current' as const, chatTitle: 'Quarterly budget review' }
  assert.deepEqual(parseSend(JSON.stringify(a)), a)
  assert.equal(sendTarget(a), 'Claude · “Quarterly budget review”')
  assert.equal(sendTarget({ kind: 'message', name: 'Mom', number: '+18015550100', via: 'WhatsApp', text: 'hi' }), 'Mom · WhatsApp')
  assert.equal(parseSend('{"kind":"email","name":"Sam","address":"nope","subject":"","text":"x"}'), null)
  assert.equal(parseSend('not json'), null)
  assert.equal(parseSend(JSON.stringify({ ...a, text: '  ' })), null)
})

test('an approved scheduled email is sent quietly, with its words quoted safely', () => {
  const s = sendMailScript({ to: 'sam@example.com', subject: 'Launch "moved"', body: 'Hi Sam\\nFriday.' })
  assert.ok(s.includes('send msg') && s.includes('visible:false'))
  assert.ok(s.includes('subject:"Launch \\"moved\\""'))
})

test('impossible times and dates are refused, never rolled over', async () => {
  const { sendTime } = await import('../src/shared/scheduledSend.ts')
  const now = new Date(2026, 1, 10, 9, 0)
  assert.throws(() => sendTime('24:30', undefined, now))
  assert.throws(() => sendTime('2026-02-30T10:00', undefined, now))
  assert.equal(sendTime('2026-02-28T10:00', undefined, now).getDate(), 28)
})
