import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addClip, CLIP_KEEP_MS, CLIP_MAX, clipLines, pickClip, type Clip } from '../src/shared/clipHistory.ts'

const T = Date.parse('2026-12-02T12:00:00Z')

test('copies are kept newest first; repeats move up; secrets hidden; a bare key is not kept', () => {
  let l: Clip[] = []
  l = addClip(l, 'Meeting notes: ship Friday', T - 60_000, 'Notes')!
  l = addClip(l, 'https://example.com/report', T - 30_000, 'Safari')!
  l = addClip(l, 'Meeting notes: ship Friday', T, 'Notes')!
  assert.deepEqual(
    l.map((c) => c.text),
    ['Meeting notes: ship Friday', 'https://example.com/report'],
  )
  l = addClip(l, 'token ghp_abcdefghijklmnopqrstuvwxyz0123456789 for the deploy script please', T)!
  assert.match(l[0].text, /\[hidden:github-token\]/)
  assert.equal(addClip(l, 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789ABCD', T), null)
  assert.equal(addClip(l, '   ', T), null)
})

test('old copies expire and the list is capped', () => {
  let l: Clip[] = addClip([], 'old one', T - CLIP_KEEP_MS - 1)!
  l = addClip(l, 'new one', T)!
  assert.deepEqual(
    l.map((c) => c.text),
    ['new one'],
  )
  for (let i = 0; i < CLIP_MAX + 5; i++) l = addClip(l, `item ${i}`, T + i)!
  assert.equal(l.length, CLIP_MAX)
})

test('lines for the model and picking one', () => {
  let l: Clip[] = []
  l = addClip(l, 'Address: 12 Elm St', T - 5 * 60_000, 'Mail')!
  l = addClip(l, 'function add(a, b) { return a + b }', T - 60_000, 'Xcode')!
  const lines = clipLines(l, T)
  assert.match(lines, /^1\. 1 min ago from Xcode \(\d+ chars\): function add/)
  assert.match(lines, /\n2\. 5 min ago from Mail/)
  assert.equal(pickClip(l, T, { index: 2 })?.text, 'Address: 12 Elm St')
  assert.equal(pickClip(l, T, { query: 'elm' })?.app, 'Mail')
  assert.equal(pickClip(l, T, {})?.app, 'Xcode')
  assert.match(clipLines(l, T, 'zebra'), /Nothing copied/)
})
