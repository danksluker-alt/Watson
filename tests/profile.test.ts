import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  MAX_AREAS,
  MAX_ITEMS,
  MAX_TEXT,
  PROMPT_CHARS,
  addItem,
  applyPatch,
  areaActivity,
  contextFor,
  digestDue,
  digestTurns,
  emptyProfile,
  keepable,
  matchArea,
  matchItems,
  mergeAreas,
  normalizeProfile,
  parsePatch,
  promptLines,
  removeItem,
  renameArea,
} from '../src/shared/profile.ts'

const NOW = new Date('2026-11-28T10:00:00').getTime()

function sample() {
  const p = emptyProfile()
  applyPatch(
    p,
    {
      ops: [
        { op: 'area', name: 'School', keywords: ['econ', 'quiz', 'canvas', 'homework'] },
        { op: 'add', area: 'School', kind: 'fact', text: 'Student at BYU' },
        { op: 'add', area: 'School', kind: 'goal', text: 'Econ 110 quiz every Friday' },
        { op: 'add', area: 'School', kind: 'person', text: 'Professor Hale (Econ)' },
        { op: 'area', name: 'Bloom app', keywords: ['bloom', 'react native', 'expo'] },
        { op: 'add', area: 'Bloom app', kind: 'fact', text: 'Building Bloom, a React Native app' },
        { op: 'add', area: 'Preferences', kind: 'pref', text: 'Likes short answers' },
      ],
    },
    NOW,
  )
  return p
}

test('patch: areas, items and preferences land where they belong', () => {
  const p = sample()
  assert.deepEqual(p.areas.map((a) => a.name), ['School', 'Bloom app'])
  assert.equal(p.areas[0].items.length, 3)
  assert.equal(p.areas[0].icon, '🎓')
  assert.deepEqual(p.prefs.map((i) => i.text), ['Likes short answers'])
  assert.ok(p.areas[0].keywords.includes('econ'))
})

test('patch caps: 8 areas, 12 items per area, 120 characters, 3 suggestions', () => {
  const p = emptyProfile()
  const ops = []
  for (let a = 0; a < 12; a++) for (let i = 0; i < 20; i++) ops.push({ op: 'add', area: `Area ${a}`, text: `Thing number ${i} about area ${a} ${'x'.repeat(i * 10)}` })
  applyPatch(p, { ops: ops.slice(0, 40) }, NOW)
  applyPatch(p, { ops: ops.slice(40, 80) }, NOW)
  for (let k = 0; k < 6; k++) applyPatch(p, { ops: ops.slice(80 + k * 40, 120 + k * 40) }, NOW)
  assert.ok(p.areas.length <= MAX_AREAS, `areas ${p.areas.length}`)
  for (const a of p.areas) assert.ok(a.items.length <= MAX_ITEMS, `${a.name} has ${a.items.length}`)
  for (const i of p.areas.flatMap((a) => a.items)) assert.ok(i.text.length <= MAX_TEXT, i.text)
  applyPatch(p, { suggestions: ['One', 'Two things to do', 'Three more', 'Four', 'Five'].map((text) => ({ text })) }, NOW)
  assert.equal(p.suggestions.length, 3)
  // Over 40 ops in one patch: the rest are ignored.
  const q = emptyProfile()
  applyPatch(q, { ops: Array.from({ length: 60 }, (_, i) => ({ op: 'add', area: 'A', text: `Fact ${i} is here` })) }, NOW)
  assert.equal(q.areas[0].items.length, MAX_ITEMS)
})

test('patch validation: junk, unknown ids and the user’s own items', () => {
  const p = sample()
  const mine = addItem(p, 'School', 'fact', 'My student id card is in the blue wallet', 'you', NOW)!
  const r = applyPatch(p, { ops: [null, 3, 'x', { op: 'explode' }, { op: 'update', id: 'nope', text: 'x' }, { op: 'remove', id: mine.id }, { op: 'update', id: mine.id, text: 'changed' }, { op: 'add', area: 'School', text: '' }] }, NOW)
  assert.equal(r.changed, 0)
  assert.ok(p.areas[0].items.some((i) => i.id === mine.id && i.text.includes('blue wallet')))
  assert.equal(applyPatch(p, { ops: 'not a list' } as never, NOW).changed, 0)
  assert.equal(applyPatch(p, null as never, NOW).changed, 0)
  // A learned item can be fixed and removed by a later digest.
  const learned = p.areas[0].items.find((i) => i.text === 'Student at BYU')!
  assert.equal(applyPatch(p, { ops: [{ op: 'update', id: learned.id, text: 'Student at Utah State' }] }, NOW).changed, 1)
  assert.equal(p.areas[0].items.find((i) => i.id === learned.id)!.text, 'Student at Utah State')
  assert.equal(applyPatch(p, { ops: [{ op: 'remove', id: learned.id }] }, NOW).changed, 1)
  // Near-duplicates are merged, not added twice.
  const before = p.areas[1].items.length
  applyPatch(p, { ops: [{ op: 'add', area: 'Bloom app', text: 'building bloom, a react native app' }] }, NOW)
  assert.equal(p.areas[1].items.length, before)
})

test('parsePatch: the JSON inside a code fence or words, null for nonsense', () => {
  assert.deepEqual(parsePatch('```json\n{"ops":[]}\n```'), { ops: [] })
  assert.deepEqual(parsePatch('Here: {"ops":[{"op":"remove","id":"f1"}]} done'), { ops: [{ op: 'remove', id: 'f1' }] })
  assert.equal(parsePatch('no json here'), null)
  assert.equal(parsePatch('{broken'), null)
})

test('credentials, card numbers and keys are never kept; health only when asked', () => {
  for (const t of [
    'My password is hunter2',
    'Gmail pwd: s3cret!',
    'API key sk-ant-api03-abcdefghijklmnop',
    'Token ghp_abcdefghijklmnopqrstuvwxyz123456',
    'Card 4111 1111 1111 1111 expires 09/28',
    'SSN 123-45-6789',
    'Bank account number at Chase',
    'IBAN DE89 3704 0044 0532 0130 00',
    'Seed phrase for the wallet',
    'abcdefABCDEF0123456789abcdefABCDEF0123',
  ]) {
    assert.equal(keepable(t, 'you'), null, t)
    assert.equal(keepable(t, 'learned'), null, t)
  }
  assert.equal(keepable('Takes 20mg of medication daily', 'learned'), null)
  assert.equal(keepable('Diagnosed with ADHD', 'learned'), null)
  assert.ok(keepable('Takes allergy medication in spring', 'you'))
  assert.ok(keepable('Runs three times a week', 'learned'))
  assert.equal(keepable('Email is dan@example.com', 'learned'), null)
  assert.equal(keepable('Call mom at +1 801 555 0199', 'learned'), null)
  assert.ok(keepable('Parked on level 3, spot B12', 'you'))
  // Secrets in a digest patch never land.
  const p = emptyProfile()
  applyPatch(p, { ops: [{ op: 'add', area: 'Personal', text: 'Wifi password: tulips2026' }], suggestions: [{ text: 'Save your PIN: 1234 somewhere' }] }, NOW)
  assert.equal(p.areas.length, 0)
  assert.equal(p.suggestions.length, 0)
})

test('the user’s own items are never pushed out by learned ones', () => {
  const p = emptyProfile()
  for (let i = 0; i < MAX_ITEMS; i++) addItem(p, 'Personal', 'fact', `Kept thing number ${i}`, 'you', NOW)
  assert.equal(addItem(p, 'Personal', 'fact', 'A learned thing about it', 'learned', NOW), null)
  assert.equal(p.areas[0].items.length, MAX_ITEMS)
  assert.ok(p.areas[0].items.every((i) => i.source === 'you'))
})

test('forget, rename and merge', () => {
  const p = sample()
  addItem(p, undefined, 'fact', 'Parked on level 3, spot B12', 'you', NOW)
  const hits = matchItems(p, 'that I parked on level 3')
  assert.equal(hits.length, 1)
  assert.ok(removeItem(p, hits[0].id))
  assert.ok(!p.areas.some((a) => a.name === 'Personal'), 'an empty area stays')
  assert.equal(matchItems(p, 'all').length, 5)
  assert.ok(renameArea(p, p.areas[1].id, 'Bloom'))
  assert.ok(!renameArea(p, p.areas[1].id, 'school'), 'two areas with one name')
  const [school, bloom] = p.areas
  assert.ok(mergeAreas(p, bloom.id, school.id))
  assert.equal(p.areas.length, 1)
  assert.ok(p.areas[0].items.some((i) => /Bloom/.test(i.text)) && p.areas[0].keywords.includes('bloom'))
})

test('hand-off context: picked by area words, plainly written, no people', () => {
  const p = sample()
  addItem(p, undefined, 'fact', 'Locker code is in my notes app', 'you', NOW)
  assert.equal(matchArea(p, 'Make me a study plan for my econ quiz')?.name, 'School')
  assert.equal(matchArea(p, 'Fix the login screen of the Bloom app')?.name, 'Bloom app')
  assert.equal(matchArea(p, 'What is the capital of France?'), null)
  const c = contextFor(p, 'Make me a study plan for my econ quiz')
  assert.match(c, /^Context about me: Student at BYU\. Econ 110 quiz every Friday\. Likes short answers\.$/)
  assert.ok(!c.includes('Hale') && !c.includes('Locker'))
  assert.equal(contextFor(p, 'Write a haiku about autumn'), '')
  assert.ok(contextFor(p, 'Bloom app: add dark mode').includes('React Native'))
  assert.deepEqual(Object.values(areaActivity(p, ['econ quiz tomorrow', 'bloom crash', 'bloom build', 'weather'])), [1, 2, 0])
})

test('system-prompt lines: stable, capped, remembered things first', () => {
  const p = sample()
  addItem(p, undefined, 'fact', 'Parked on level 3, spot B12', 'you', NOW)
  const a = promptLines(p)
  assert.match(a, /^What you know about the user/)
  assert.match(a.split('\n')[1], /How they like things: Likes short answers/)
  assert.match(a.split('\n')[2], /^- Personal: Parked on level 3/)
  assert.ok(a.includes('- School: Student at BYU; goal: Econ 110 quiz every Friday; person: Professor Hale (Econ)'))
  // Same items, different counters and times: the same text (the prompt cache keeps working).
  const q = normalizeProfile(JSON.parse(JSON.stringify(p)))
  q.lastDigestAt = NOW + 5
  q.digests = 9
  q.updatedAt = NOW + 99
  q.areas.forEach((x) => (x.updatedAt = 1))
  assert.equal(promptLines(q), a)
  assert.equal(promptLines(emptyProfile()), '')
  // A full profile stays within about 350 tokens.
  const big = emptyProfile()
  for (let k = 0; k < 8; k++) for (let i = 0; i < 12; i++) addItem(big, `Area ${k}`, 'fact', `A fairly long learned fact number ${i} about the area named ${k} with detail`, 'learned', NOW)
  for (let i = 0; i < 12; i++) addItem(big, 'Personal', 'fact', `Asked to remember item ${i} with plenty of words in it`, 'you', NOW)
  const s = promptLines(big)
  assert.ok(s.length <= PROMPT_CHARS, `${s.length}`)
  assert.equal(promptLines(normalizeProfile(JSON.parse(JSON.stringify(big)))), s)
})

test('digest timing: at most once a day and only after enough new turns', () => {
  const p = emptyProfile()
  assert.equal(digestDue(p, 3, NOW), false)
  assert.equal(digestDue(p, 8, NOW), true)
  p.lastDigestAt = NOW
  assert.equal(digestDue(p, 50, NOW + 3600_000), false, 'twice the same day')
  assert.equal(digestDue(p, 50, NOW + 24 * 3600_000), true)
  assert.equal(digestDue(p, 2, NOW + 24 * 3600_000), false)
})

test('digest input: new turns only, clipped, newest kept', () => {
  const turns = Array.from({ length: 200 }, (_, i) => ({ at: i + 1, you: `Question ${i} ${'word '.repeat(80)}`, watson: `Answer ${i} ${'more '.repeat(60)}` }))
  turns.push({ at: 500, you: '', watson: 'Claude answered.' })
  const d = digestTurns(turns, 100)
  assert.equal(d.count, 100)
  assert.equal(d.through, 200)
  assert.ok(d.text.length <= 12_000, `${d.text.length}`)
  assert.ok(d.text.includes('Question 199') && !d.text.includes('Question 100 '))
  assert.ok(!d.text.includes('Claude answered'))
  assert.equal(digestTurns(turns, 200).count, 0)
})

test('digest input: chats with your agents teach the brain too, labelled by agent', () => {
  const turns = [
    { at: 1, you: 'Build my landing page with Tailwind, one hero, short copy', watson: 'Here is the page…', agent: 'duet' },
    { at: 2, you: '', watson: 'Your flight to Lisbon is booked for Friday.', agent: 'grok' },
    { at: 3, you: 'Set a timer', watson: 'Done.' },
  ]
  const d = digestTurns(turns, 0, 12_000, (a) => ({ duet: 'Claude Duet', grok: 'Grok Bot' })[a] ?? a)
  assert.equal(d.count, 3)
  assert.ok(d.text.includes('User to Claude Duet: Build my landing page'), d.text)
  assert.ok(d.text.includes('Claude Duet: Here is the page'))
  assert.ok(d.text.includes('From Grok Bot: Your flight to Lisbon'))
  assert.ok(d.text.includes('User: Set a timer\nWatson: Done.'))
})

test('normalizeProfile: broken files load as an empty or cleaned profile', () => {
  assert.deepEqual(normalizeProfile(null).areas, [])
  assert.deepEqual(normalizeProfile('x').prefs, [])
  const p = normalizeProfile({ areas: [{ id: 'a1', name: 'School', items: [{ id: 'f1', text: 'x'.repeat(400), kind: 'weird' }, { nope: 1 }] }, { bad: true }], prefs: 'no' })
  assert.equal(p.areas.length, 1)
  assert.equal(p.areas[0].items[0].kind, 'fact')
  assert.ok(p.areas[0].items[0].text.length <= MAX_TEXT)
})
