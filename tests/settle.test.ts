import assert from 'node:assert/strict'
import { test } from 'node:test'
import { busyAgents, codingNote, isSettled, settling, unreadNote } from '../src/shared/settle.ts'

const chat = (id: string, o = {}) => ({ kind: 'claude-code', name: 'Claude Code', id, project: 'Watson', working: true, lastAt: 0, tokens: 0, ...o })
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const state = (o: object): any => ({ jobs: [], partners: [], coding: { sessions: [], limits: {} }, ...o })

test('working notes settle; what needs you never does', () => {
  const s = state({ coding: { sessions: [chat('a'), chat('b', { waiting: { question: 'Which?', since: 1 } }), chat('c', { working: false })], limits: {} }, agentTalk: { id: 'duet', at: 5, step: 'asking' } })
  assert.deepEqual(settling(s).map((n) => n.id), [codingNote('a')])
})

test('a settled note stays away as chats come and go; a new chat shows it again', () => {
  const settled = [codingNote('a'), codingNote('b')]
  assert.equal(isSettled([codingNote('a'), codingNote('b')], settled), true)
  // One finished: the note used to come back here as a "new" one.
  assert.equal(isSettled([codingNote('a')], settled), true)
  assert.equal(isSettled([codingNote('a'), codingNote('new')], settled), false)
  // Notes that never settle (a timer, an OK).
  assert.equal(isSettled(undefined, settled), false)
  assert.equal(isSettled([], settled), false)
})

test('one more unread message is a new note', () => {
  assert.equal(isSettled([unreadNote('duet', 2)], [unreadNote('duet', 1)]), false)
})

test('the green dot: work shows on the agent that lives in that app', () => {
  const partners = [{ id: 'duet' }, { id: 'chatgpt' }]
  const coding = { sessions: [chat('a')], limits: {} }
  assert.deepEqual([...busyAgents(state({ partners, coding }))], ['duet'])
  assert.deepEqual([...busyAgents(state({ partners: [{ id: 'claude' }, ...partners], coding }))], ['claude'])
  assert.deepEqual([...busyAgents(state({ partners, coding: { sessions: [chat('x', { kind: 'codex' })], limits: {} } }))], ['chatgpt'])
  assert.deepEqual([...busyAgents(state({ partners }))], [])
})
