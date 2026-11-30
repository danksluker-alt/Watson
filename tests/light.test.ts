import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DONE_MS, lightMode } from '../src/shared/light.ts'

const base = { phase: 'idle' as const, error: null, confirm: null, jobs: [] as any[], veiled: false, asks: [] as any[], queued: 0, ringing: null }
const job = (status: string, extra: object = {}) => ({ jobId: 'j', agent: 'Claude', status, ...extra }) as any

test('the light follows what Watson is doing', () => {
  const now = 1_000_000
  assert.equal(lightMode(base, now), 'idle')
  assert.equal(lightMode({ ...base, phase: 'listening' }, now), 'listening')
  assert.equal(lightMode({ ...base, phase: 'thinking' }, now), 'thinking')
  assert.equal(lightMode({ ...base, phase: 'speaking' }, now), 'speaking')
  assert.equal(lightMode({ ...base, jobs: [job('waiting')] }, now), 'working')
  assert.equal(lightMode({ ...base, jobs: [job('confirming')] }, now), 'approve')
  assert.equal(lightMode({ ...base, confirm: { id: 'c' } as any }, now), 'approve')
  assert.equal(lightMode({ ...base, asks: [{ state: 'open' }] }, now), 'approve')
  assert.equal(lightMode({ ...base, jobs: [job('done', { endedAt: now - 500 })] }, now), 'done')
  assert.equal(lightMode({ ...base, jobs: [job('done', { endedAt: now - DONE_MS - 1 })] }, now), 'idle')
  assert.equal(lightMode({ ...base, queued: 1 }, now), 'notice')
  assert.equal(lightMode({ ...base, error: 'x' }, now), 'error')
})

test('priorities: an error first, then your OK, then Watson talking', () => {
  const now = 5
  assert.equal(lightMode({ ...base, error: 'x', phase: 'listening' }, now), 'error')
  assert.equal(lightMode({ ...base, phase: 'listening', jobs: [job('confirming')] }, now), 'approve')
  assert.equal(lightMode({ ...base, jobs: [job('confirming'), job('waiting')] }, now), 'approve')
  assert.equal(lightMode({ ...base, veiled: true, error: 'x' }, now), 'idle')
  // The answer's flash shows before its summary is spoken; your voice still wins.
  assert.equal(lightMode({ ...base, phase: 'speaking', jobs: [job('done', { endedAt: now })] }, now), 'done')
  assert.equal(lightMode({ ...base, phase: 'listening', jobs: [job('done', { endedAt: now })] }, now), 'listening')
})
