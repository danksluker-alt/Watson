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

test('idle workers pick an activity from the situation', async () => {
  const { idleActivity, deskCaption, activityCaption } = await import('../src/shared/agentRoom.ts')
  const day = new Date('2026-12-01T15:00:00').getTime()
  const night = new Date('2026-12-01T23:30:00').getTime()
  const desk = (over: Partial<{ id: string; enabled: boolean; job: RoomJob | null }> = {}) => ({ id: 'claude', enabled: true, job: job({ endedAt: day - 2 * 3600_000 }), ...over })
  assert.equal(idleActivity(desk({ enabled: false }), day), 'away')
  assert.equal(idleActivity(desk(), night), 'sleeping')
  assert.equal(idleActivity(desk({ job: null }), day), 'hello')
  assert.equal(idleActivity(desk(), day, { musicPlaying: true }), 'music')
  assert.equal(idleActivity(desk({ job: job({ endedAt: day - 5 * 60_000 }) }), day), 'coffee')
  assert.ok(['gaming', 'reading', 'coffee'].includes(idleActivity(desk(), day)))
  // A long quiet spell is mostly sleep; every 15 minutes the pick may change, and desks differ.
  const picks = new Set<string>()
  for (let i = 0; i < 16; i++) for (const id of ['claude', 'chatgpt', 'gemini']) picks.add(idleActivity(desk({ id, job: job({ endedAt: day - 10 * 3600_000 }) }), day + i * 15 * 60_000))
  assert.ok(picks.has('sleeping') && picks.size >= 2, [...picks].join(','))
  assert.equal(activityCaption('coffee', 7), 'Refueling…')
  assert.equal(deskCaption({ pose: 'thinking', job: job({ status: 'waiting', startedAt: day - 10_000 }), today: 1 }, day, ['Grok']), 'Racing Grok!')
  assert.equal(deskCaption({ pose: 'thinking', job: job({ status: 'waiting', startedAt: day - 5 * 60_000 }), today: 1 }, day), 'Deep in thought…')
  assert.equal(deskCaption({ pose: 'cheer', job: job({}), today: 5 }, day), 'Done! #5 today')
})

test('two AIs asked together race each other', () => {
  const d = desks([{ id: 'claude', name: 'Claude' }, { id: 'grok', name: 'Grok' }], [job({ status: 'waiting', groupId: 'g1', at: NOW - 1000 }), job({ agentId: 'grok', agent: 'Grok', status: 'waiting', reply: 'Hi', groupId: 'g1', at: NOW - 1000 })], NOW)
  assert.equal(d.find((x) => x.id === 'claude')?.say, 'Racing Grok!')
  assert.equal(d.find((x) => x.id === 'grok')?.say, 'Racing Claude!')
})

test('an AI\'s requests grouped by the chat they went into', async () => {
  const { chatGroups } = await import('../src/shared/agentRoom.ts')
  const g = chatGroups([job({ chat: 'Trip plan', at: NOW - 5000 }), job({ chat: 'Resume', at: NOW - 1000, status: 'waiting' }), job({ chat: 'Trip plan', at: NOW - 3000 }), job({})])
  assert.deepEqual(g.map((x) => [x.title, x.count, x.live]), [['Resume', 1, true], ['Trip plan', 2, false]])
})

test('a plan or progress note is not the answer; results and questions are', async () => {
  const { looksInterim, mentionsVisual } = await import('../src/shared/handoffReport.ts')
  for (const t of [
    "Okay, I'll search for Black Friday deals on the Even Realities G2 and Meta Ray-Ban glasses.",
    "I'll start researching this now and get back to you with what I find.",
    'Let me look into that. Searching the web…',
    "Sure! I'm gathering the current prices from a few retailers.",
    'On it.',
  ])
    assert.equal(looksInterim(t), true, t)
  for (const t of [
    'Meta Ray-Ban (Gen 2) is $299 at Best Buy until Dec 2; the Even G2 is $599 with no deal.',
    'Should I include refurbished models?',
    "I'll need your login to continue. Can you sign in?",
    'Here is what I found:\n- Best Buy: 20% off\n- Amazon: no deal',
    'The Even G2 has no Black Friday deal this year. Meta Ray-Ban glasses are 25 percent off at Amazon and Target until Monday.',
  ])
    assert.equal(looksInterim(t), false, t)
  assert.equal(mentionsVisual('Here is the chart of prices over time.'), true)
  assert.equal(mentionsVisual('The deal ends Monday.'), false)
})

test('a long first sentence stays trimmed when a question is kept', async () => {
  const { clipSpoken } = await import('../src/shared/handoffReport.ts')
  const s = clipSpoken(`${'word '.repeat(60).trim()}. Want me to continue?`, 30, 3)
  assert.ok(s.split(/\s+/).length <= 30, s)
  assert.ok(s.endsWith('Want me to continue?'))
})

test('a chat named after the request itself is not worth showing', async () => {
  const { chatWorthShowing } = await import('../src/shared/agentRoom.ts')
  assert.equal(chatWorthShowing('Make the hero headline on', 'Make the hero headline on my website shorter and open a PR'), false)
  assert.equal(chatWorthShowing('Quarterly budget review', 'Add a line for the new office rent.'), true)
  assert.equal(chatWorthShowing(undefined, 'x'), false)
})

test('your own Claude Code work shows at the Claude desk; a Watson hand-off still wins; Cursor gets a desk', () => {
  const agents = [
    { id: 'claude', name: 'Claude' },
    { id: 'chatgpt', name: 'ChatGPT' },
  ]
  const cc = { kind: 'claude-code' as const, name: 'Claude Code', id: 's1', project: 'Watson', task: 'Fix the pill', working: true, startedAt: NOW - 120_000, lastAt: NOW - 1000, tokens: 5000, steps: [{ at: NOW - 1000, text: 'Editing pill.tsx' }] }
  let d = desks(agents, [], NOW, new Set(), [], { coding: [cc] })
  const claude = d.find((x) => x.id === 'claude')!
  assert.equal(claude.pose, 'typing')
  assert.ok(claude.fromCoding)
  assert.equal(claude.say, 'Coding…')
  assert.equal(claude.activity, undefined)
  assert.equal(claude.coding?.[0].id, 's1')
  // Thinking when its last step is a thought (or nothing yet).
  d = desks(agents, [], NOW, new Set(), [], { coding: [{ ...cc, steps: [{ at: NOW, text: 'Thinking' }] }] })
  assert.equal(d.find((x) => x.id === 'claude')!.pose, 'thinking')
  // A live Watson hand-off to Claude keeps the desk.
  d = desks(agents, [job({ status: 'waiting', reply: '' })], NOW, new Set(), [], { coding: [cc] })
  assert.equal(d.find((x) => x.id === 'claude')!.fromCoding, undefined)
  // Finished a moment ago: a cheer; long ago: idle, but never "away" for a desk Watson doesn't hand off to.
  d = desks(agents, [], NOW, new Set(), [], { coding: [{ ...cc, kind: 'cursor', name: 'Cursor', working: false, lastAt: NOW - 2000 }] })
  assert.equal(d.find((x) => x.id === 'cursor')!.pose, 'cheer')
  d = desks(agents, [], NOW, new Set(), [], { coding: [{ ...cc, kind: 'cursor', name: 'Cursor', working: false, lastAt: NOW - 3600_000 }] })
  const cursor = d.find((x) => x.id === 'cursor')!
  assert.equal(cursor.pose, 'idle')
  assert.notEqual(cursor.activity, 'away')
})
