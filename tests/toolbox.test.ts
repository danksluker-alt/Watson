import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  agoShort,
  aiItems,
  alertChips,
  clipCounts,
  clipKind,
  clipTitle,
  clipUrl,
  elapsed,
  fileCounts,
  fileGroup,
  filterAlerts,
  filterClips,
  filterFiles,
  shelfLine,
  tabCounts,
  tabForKey,
  tempAt,
  timelineDots,
  TOOLBOX_TABS,
} from '../src/shared/toolbox.ts'

const T = Date.parse('2026-12-03T12:00:00Z')

test('tab counts: zero or missing shows no badge; Home and Notes never have one', () => {
  const c = tabCounts({ ai: 2, alerts: 6, clips: 0, shelf: 3, reminders: 4 })
  assert.deepEqual(c, { home: null, ai: 2, alerts: 6, clipboard: null, shelf: 3, reminders: 4, calendar: null, timer: null, prompter: null })
})

test('keys: arrows wrap round, 1–8 pick a tab, other keys do nothing', () => {
  assert.equal(TOOLBOX_TABS.length, 9)
  assert.equal(tabForKey('ArrowRight', 'home'), 'ai')
  assert.equal(tabForKey('ArrowLeft', 'home'), 'prompter')
  assert.equal(tabForKey('ArrowRight', 'timer'), 'prompter')
  assert.equal(tabForKey('ArrowRight', 'prompter'), 'home')
  assert.equal(tabForKey('5', 'home'), 'shelf')
  assert.equal(tabForKey('8', 'home'), 'timer')
  assert.equal(tabForKey('9', 'home'), 'prompter')
  assert.equal(tabForKey('0', 'home'), null)
  assert.equal(tabForKey('a', 'home'), null)
})

test('clips: one address is a link, anything else text; counts and filters follow', () => {
  assert.equal(clipKind('https://example.com/report?q=1'), 'link')
  assert.equal(clipKind('  www.byu.edu  '), 'link')
  assert.equal(clipKind('see https://example.com'), 'text')
  assert.equal(clipKind('javascript:alert(1)'), 'text')
  assert.equal(clipUrl('www.byu.edu'), 'https://www.byu.edu/')
  assert.equal(clipUrl('ftp://x.org/a'), null)
  assert.equal(clipTitle('https://www.example.com/report'), 'example.com/report')
  assert.equal(clipTitle('\n\n  Meeting   notes: ship Friday\nmore'), 'Meeting notes: ship Friday')
  const list = [
    { id: 'a', text: 'https://a.com', at: T, chars: 13 },
    { id: 'b', text: 'Hello there', at: T, chars: 11 },
    { id: 'c', text: 'www.b.com/x', at: T, chars: 11 },
  ]
  assert.deepEqual(clipCounts(list), { all: 3, text: 1, link: 2 })
  assert.deepEqual(filterClips(list, 'link').map((c) => c.id), ['a', 'c'])
  assert.deepEqual(filterClips(list, 'text').map((c) => c.id), ['b'])
  assert.equal(filterClips(list, 'all').length, 3)
})

test('shelf files: images, documents and the rest', () => {
  assert.equal(fileGroup('image'), 'image')
  assert.equal(fileGroup('pdf'), 'document')
  assert.equal(fileGroup('text'), 'document')
  assert.equal(fileGroup('archive'), 'other')
  const files = [{ kind: 'image' as const }, { kind: 'image' as const }, { kind: 'pdf' as const }, { kind: 'archive' as const }]
  assert.deepEqual(fileCounts(files), { all: 4, image: 2, document: 1, other: 1 })
  assert.equal(filterFiles(files, 'image').length, 2)
  assert.equal(shelfLine(files), '2 images · 1 document · 1 other file')
  assert.equal(shelfLine([{ kind: 'doc' as const }]), '1 document')
  assert.equal(shelfLine([]), '')
})

test('alerts: chips by place (most first), filter, timeline over 12 hours', () => {
  const a = (key: string, source: string, label: string, at: number) => ({ key, source, label, from: 'x', text: 'y', at })
  const list = [a('1', 'app:slack', 'Slack', T - 60_000), a('2', 'app:mail', 'Mail', T - 30_000), a('3', 'app:slack', 'Slack', T - 3 * 3600_000)]
  assert.deepEqual(alertChips(list), [
    { id: 'all', label: 'All', count: 3 },
    { id: 'app:slack', label: 'Slack', count: 2 },
    { id: 'app:mail', label: 'Mail', count: 1 },
  ])
  assert.deepEqual(filterAlerts(list, 'app:mail').map((x) => x.key), ['2'])
  assert.equal(filterAlerts(list, 'all').length, 3)
  assert.deepEqual(timelineDots([T, T - 6 * 3600_000, T - 13 * 3600_000, T + 1000], T), [1, 0.5])
})

test('AI work: live hand-offs first with their status, then working coding sessions with their last 3 steps', () => {
  const jobs = [
    { jobId: 'j1', agent: 'Claude', prompt: 'Summarise   the report', status: 'waiting', reply: 'Intro\n\n- Revenue up 12%', startedAt: T - 60_000 },
    { jobId: 'j2', agent: 'Grok', prompt: 'old', status: 'done' },
  ]
  const sessions = [
    { kind: 'codex', name: 'Codex', id: 's1', project: 'Watson', task: 'Fix tests', working: true, lastAt: T, steps: [1, 2, 3, 4].map((n) => ({ at: T, text: `step ${n}` })) },
    { kind: 'claude-code', name: 'Claude Code', id: 's2', project: 'Other', working: false, lastAt: T },
  ]
  const items = aiItems(jobs, sessions)
  assert.equal(items.length, 2)
  assert.deepEqual(items[0], { key: 'job-j1', kind: 'handoff', agent: 'Claude', mark: 'Claude', task: 'Summarise the report', steps: ['Sent by Watson', 'Working on it', 'Revenue up 12%'], startedAt: T - 60_000, jobId: 'j1' })
  assert.equal(items[1].kind, 'coding')
  assert.equal(items[1].mark, 'ChatGPT')
  assert.deepEqual(items[1].steps, ['step 2', 'step 3', 'step 4'])
  assert.equal(items[1].jobId, undefined)
})

test('words: short ages, elapsed time, the temperature bar', () => {
  assert.equal(agoShort(T - 10_000, T), 'now')
  assert.equal(agoShort(T - 4 * 60_000, T), '4 min')
  assert.equal(agoShort(T - 2 * 3600_000, T), '2 h')
  assert.equal(agoShort(T - 50 * 3600_000, T), '2 d')
  assert.equal(elapsed(42_000), '0:42')
  assert.equal(elapsed(12 * 60_000 + 5000), '12:05')
  assert.equal(elapsed(3730_000), '1:02:10')
  assert.equal(tempAt(10, 20, 15), 0.5)
  assert.equal(tempAt(10, 20, 30), 1)
  assert.equal(tempAt(10, 10, 10), 0.5)
})

test('a month as Sunday-first weeks, and the days with events', async () => {
  const { monthCells, busyDays } = await import('../src/shared/toolbox.ts')
  const dec = monthCells(2026, 11) // December 2026 starts on a Tuesday
  assert.deepEqual(dec.slice(0, 3), [null, null, 1])
  assert.equal(dec.length % 7, 0)
  assert.equal(dec.filter((x) => x !== null).length, 31)
  const at = (d: number, h: number) => new Date(2026, 11, d, h).getTime()
  const busy = busyDays([{ start: at(3, 9), end: at(3, 10) }, { start: at(7, 9), end: at(9, 12) }, { start: at(31, 22), end: new Date(2027, 0, 1, 2).getTime() }], 2026, 11)
  assert.deepEqual([...busy].sort((a, b) => a - b), [3, 7, 8, 9, 31])
})

test('an event in another month marks no day', async () => {
  const { busyDays } = await import('../src/shared/toolbox.ts')
  const before = { start: new Date(2026, 10, 3, 9).getTime(), end: new Date(2026, 10, 3, 10).getTime() }
  const after = { start: new Date(2027, 0, 5, 9).getTime(), end: new Date(2027, 0, 5, 10).getTime() }
  assert.equal(busyDays([before, after], 2026, 11).size, 0)
  const across = { start: new Date(2026, 10, 30, 22).getTime(), end: new Date(2026, 11, 2, 1).getTime() }
  assert.deepEqual([...busyDays([across], 2026, 11)], [1, 2])
})

test('home cards keep a whole order and move by drag', async () => {
  const { cardOrder, moveCard, nearestSlot } = await import('../src/shared/toolbox.ts')
  assert.deepEqual(cardOrder(undefined), ['music', 'ai', 'weather', 'clock'])
  assert.deepEqual(cardOrder(['clock', 'bogus', 'clock', 'music']), ['clock', 'music', 'ai', 'weather'])
  assert.deepEqual(moveCard(['music', 'ai', 'weather', 'clock'], 'clock', 0), ['clock', 'music', 'ai', 'weather'])
  assert.deepEqual(moveCard(['music', 'ai', 'weather', 'clock'], 'music', 2), ['ai', 'weather', 'music', 'clock'])
  assert.equal(nearestSlot([80, 240, 400, 560], 300), 1)
  assert.equal(nearestSlot([80, 240, 400, 560], 9999), 3)
})

test('finished AI work shows when nothing runs, newest first', async () => {
  const { recentAi } = await import('../src/shared/toolbox.ts')
  const r = recentAi(
    [
      { jobId: 'a', agent: 'Claude', prompt: 'Fix the bug', status: 'done', reply: 'Fixed it.\nAll tests pass.', endedAt: 2000 },
      { jobId: 'b', agent: 'Grok', prompt: 'News', status: 'failed', endedAt: 3000 },
      { jobId: 'c', agent: 'Gemini', prompt: 'x', status: 'failed', endedAt: 4000, error: 'Cancelled' },
      { jobId: 'd', agent: 'Claude', prompt: 'y', status: 'waiting' },
    ],
    [{ kind: 'claude-code', name: 'Claude Code', id: 's1', project: 'Watson', task: 'Polish', working: false, lastAt: 1000 }],
  )
  assert.deepEqual(r.map((x) => x.key), ['job-b', 'job-a', 'coding-s1'])
  assert.equal(r[1].line, 'All tests pass.')
  assert.equal(r[0].ok, false)
})
