import assert from 'node:assert/strict'
import { test } from 'node:test'
import { desks, estimateTokens, formatTokens, lookOf, poseOf, type RoomJob } from '../src/shared/agentRoom.ts'
import { clipSpoken, gist, isFiller, plainText } from '../src/shared/handoffReport.ts'

const NOW = new Date('2026-12-01T15:00:00').getTime()
const job = (over: Partial<RoomJob>): RoomJob => ({ jobId: Math.random().toString(36), agentId: 'claude', agent: 'Claude', prompt: 'Write a haiku', status: 'done', at: NOW - 60_000, ...over })

test('poses follow the hand-off', () => {
  assert.equal(poseOf(null, NOW), 'idle')
  assert.equal(poseOf(job({ status: 'confirming' }), NOW), 'waitingOnYou')
  assert.equal(poseOf(job({ status: 'sending' }), NOW), 'grab')
  assert.equal(poseOf(job({ status: 'waiting' }), NOW), 'thinking')
  assert.equal(poseOf(job({ status: 'waiting', reply: 'Here' }), NOW), 'typing')
  assert.equal(poseOf(job({ status: 'reading' }), NOW), 'handing')
  assert.equal(poseOf(job({ status: 'done', endedAt: NOW - 2000 }), NOW), 'cheer')
  assert.equal(poseOf(job({ status: 'done', endedAt: NOW - 60_000 }), NOW), 'idle')
  assert.equal(poseOf(job({ status: 'failed', endedAt: NOW - 5000 }), NOW), 'stuck')
  assert.equal(poseOf(job({ status: 'done' }), NOW, true), 'asking')
})

test('desks: front ones first, a live job wins, today counts and tokens', () => {
  const jobs = [
    job({ agentId: 'gemini', agent: 'Gemini', status: 'waiting', at: NOW - 5000 }),
    job({ prompt: 'a'.repeat(400), reply: 'b'.repeat(800) }),
    job({ status: 'waiting', at: NOW - 120_000 }),
    job({ agentId: 'grok', agent: 'Grok', at: NOW - 3 * 86_400_000 }),
  ]
  const d = desks([{ id: 'grok', name: 'Grok' }, { id: 'gemini', name: 'Gemini' }, { id: 'claude', name: 'Claude' }, { id: 'claude-duet', name: 'Claude Duet' }], jobs, NOW)
  assert.deepEqual(d.map((x) => x.id), ['claude-duet', 'claude', 'gemini', 'grok'])
  const claude = d[1]
  assert.equal(claude.pose, 'thinking')
  assert.equal(claude.today, 2)
  assert.equal(claude.tokens.sent, 100 + estimateTokens('Write a haiku'))
  assert.equal(claude.tokens.received, 200)
  assert.equal(d[3].today, 0)
  assert.equal(d[3].job?.agentId, 'grok')
})

test('a turned-off AI keeps its desk only if it worked today', () => {
  const d = desks([], [job({ agentId: 'deepseek', agent: 'DeepSeek' }), job({ agentId: 'copilot', agent: 'Copilot', at: NOW - 5 * 86_400_000 })], NOW)
  assert.deepEqual(d.map((x) => x.id), ['deepseek'])
  assert.equal(d[0].enabled, false)
})

test('tokens and looks', () => {
  assert.equal(estimateTokens(''), 0)
  assert.equal(formatTokens(860), '860')
  assert.equal(formatTokens(1200), '1.2k')
  assert.equal(formatTokens(12_400), '12k')
  assert.equal(lookOf('claude-web', 'Claude (web)').extra, 'beanie')
  assert.equal(lookOf('my-ai', 'My AI').hoodie, lookOf('my-ai', 'My AI').hoodie)
})

test('progress chatter is never announced; questions and results are', () => {
  for (const t of ['Searching the web…', "Let me check that for you.", 'Okay!', 'Thought for 12 seconds', 'Opening linkedin.com\nScrolling the page']) assert.equal(isFiller(t), true, t)
  for (const t of ['Should I submit the form?', 'Your flight is booked for 9:40.', 'I found 3 apartments under $1,800.']) assert.equal(isFiller(t), false, t)
})

test('spoken reports stay short and keep the closing question', () => {
  assert.equal(plainText('**Done.** See [the doc](https://x.y) and `npm i`'), 'Done. See the doc and npm i')
  const long = 'I reviewed all twelve files. The main bug is in the parser. It drops the last token. I also fixed two typos. The tests pass now. Want me to open a pull request?'
  const s = clipSpoken(long, 30, 3)
  assert.ok(s.endsWith('Want me to open a pull request?'), s)
  assert.ok(s.split(/\s+/).length <= 30, s)
  assert.equal(gist('Booked. Confirmation code QX12.\n\n- detail one\n- detail two'), 'Booked. Confirmation code QX12.')
  assert.ok(clipSpoken('word '.repeat(80), 20).endsWith('…'))
})
