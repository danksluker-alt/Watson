import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appTerms, countBySource, parseSearch, rankHits, scoreHit, snippetAround, stem, type SearchHit } from '../src/shared/search.ts'

const NOW = new Date(2026, 11, 15, 12).getTime()
const DAY = 86_400_000

test('a question becomes words, a person, places and a time', () => {
  const q = parseSearch('What did Sam say about the trip?', NOW)
  assert.deepEqual(q.words, ['trip'])
  assert.equal(q.person, 'Sam')
  const m = parseSearch('find the email from Sam Lee about the Paris trip last week', NOW)
  assert.equal(m.person, 'Sam Lee')
  assert.deepEqual(m.sources, ['mail'])
  assert.deepEqual(m.words, ['paris', 'trip'])
  assert.ok(m.since! < NOW && m.until! < NOW)
  const n = parseSearch('anything in my work notes about the budget', NOW)
  assert.deepEqual(n.sources, ['notes'])
  assert.deepEqual(n.words, ['work', 'budget'])
})

test('a place word used as a plain word is kept', () => {
  const q = parseSearch('notes on the trip', NOW)
  assert.equal(q.sources, undefined)
  assert.ok(q.words.includes('notes') && q.words.includes('trip'))
  assert.equal(parseSearch('plans for the trip to Paris', NOW).person, undefined)
  assert.equal(parseSearch('homework from class', NOW).person, undefined)
  assert.equal(parseSearch('due by Friday', NOW).person, undefined)
})

test('lower-case speech still finds the person', () => {
  assert.equal(parseSearch('what did sam send me', NOW).person, 'sam')
  assert.equal(parseSearch('mail from my mom', NOW).person, undefined)
})

test('stems join plurals and -ing forms', () => {
  assert.equal(stem('trips'), 'trip')
  assert.equal(stem('planning'), 'plann')
  assert.equal(stem('plan'), 'plan')
  assert.equal(stem('classes'), 'class')
  assert.equal(stem('Sam’s'), 'sam')
})

test('apps get the longest words, one at a time', () => {
  assert.deepEqual(appTerms(parseSearch('budget for the Paris trip', NOW)), ['budget', 'paris'])
  assert.deepEqual(appTerms(parseSearch('what did Sam say', NOW)), ['Sam'])
})

const hit = (h: Partial<SearchHit> & { title: string }): SearchHit => ({ ref: `x:${h.title}`, source: 'notes', ...h })

test('title beats body, all words beat some, the person must be there', () => {
  const q = parseSearch('paris trip', NOW)
  const t = scoreHit(q, hit({ title: 'Paris trip' }), NOW)
  const b = scoreHit(q, hit({ title: 'Packing', snippet: 'for the trip to paris' }), NOW)
  const one = scoreHit(q, hit({ title: 'Trip ideas' }), NOW)
  assert.ok(t > b && b > one && one > 0)
  assert.equal(scoreHit(q, hit({ title: 'Groceries' }), NOW), 0)
  const p = parseSearch('what did Sam say about the trip', NOW)
  const fromSam = scoreHit(p, hit({ title: 'Re: trip', who: 'Sam Lee <sam@x.com>', source: 'mail' }), NOW)
  const other = scoreHit(p, hit({ title: 'Re: trip', who: 'Alex', source: 'mail' }), NOW)
  assert.ok(fromSam > other * 2)
})

test('ranking filters by time and place, newer first among equals, one per ref', () => {
  const q = parseSearch('trip in my notes this week', NOW)
  const hits: SearchHit[] = [
    hit({ title: 'Trip', at: NOW - 2 * DAY, ref: 'a' }),
    hit({ title: 'Trip', at: NOW - 1 * DAY, ref: 'b' }),
    hit({ title: 'Trip', at: NOW - 40 * DAY, ref: 'c' }),
    hit({ title: 'Trip', at: NOW - DAY, ref: 'd', source: 'mail' }),
    hit({ title: 'Trip', at: NOW - DAY, ref: 'b' }),
  ]
  assert.deepEqual(rankHits(q, hits, NOW).map((h) => h.ref), ['b', 'a'])
})

test('snippets sit around the match, cut at whole words', () => {
  const text = `${'lorem ipsum dolor '.repeat(20)}we booked the Paris trip for June ${'and more words here '.repeat(20)}`
  const s = snippetAround(text, ['paris'], 80)
  assert.ok(s.includes('Paris'))
  assert.ok(s.startsWith('…') && s.endsWith('…'))
  assert.ok(s.length <= 84)
  assert.equal(snippetAround('short one', ['x']), 'short one')
})

test('counts per source', () => {
  assert.deepEqual(countBySource([hit({ title: 'a' }), hit({ title: 'b', source: 'mail' }), hit({ title: 'c' })]), { notes: 2, mail: 1 })
})
