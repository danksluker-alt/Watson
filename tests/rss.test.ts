import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { ago, decode, mergeHeadlines, parseFeed, sameStory } from '../src/shared/rss.ts'

const fx = (n: string) => fs.readFileSync(path.join(import.meta.dirname, 'fixtures/rss', n), 'utf8')
const NOW = Date.parse('2026-11-29T00:00:00Z')

test('RSS 2.0: titles (CDATA, entities), links, times; items without a link are left out', () => {
  const items = parseFeed(fx('bbc-top.xml'), 'BBC News')
  assert.equal(items.length, 3)
  assert.equal(items[0].title, 'Central bank holds interest rates steady for third month')
  assert.equal(items[0].url, 'https://www.bbc.co.uk/news/articles/rates1?at_medium=RSS&at_campaign=rss')
  assert.equal(items[0].summary, 'Policymakers said inflation is "moving the right way".')
  assert.equal(items[1].title, 'Storm brings heavy snow to the Alps & closes passes')
  assert.equal(items[0].at, Date.parse('Sat, 28 Nov 2026 21:22:56 GMT'))
  assert.equal(items[0].source, 'BBC News')
})

test('Atom: the alternate link, published or updated', () => {
  const items = parseFeed(fx('verge-atom.xml'), 'Tech')
  assert.equal(items.length, 2)
  assert.equal(items[1].url, 'https://example.com/chips')
  assert.equal(items[1].at, Date.parse('2026-11-28T20:30:00Z'))
})

test('broken XML gives nothing', () => {
  assert.deepEqual(parseFeed('<html>not a feed</html>', 'x'), [])
})

test('merging takes turns between sources, drops the same story and old items', () => {
  const merged = mergeHeadlines([parseFeed(fx('bbc-top.xml'), 'BBC News'), parseFeed(fx('verge-atom.xml'), 'Tech')], 10, NOW)
  const titles = merged.map((h) => h.title)
  assert.deepEqual(titles, ['Central bank holds interest rates steady for third month', 'New laptop chips promise twice the battery life', 'Storm brings heavy snow to the Alps & closes passes'])
  assert.equal(mergeHeadlines([parseFeed(fx('bbc-top.xml'), 'BBC News')], 1, NOW).length, 1)
})

test('same story, different words', () => {
  assert.ok(sameStory('Central bank holds interest rates steady', 'Central bank holds rates steady again'))
  assert.ok(!sameStory('Central bank holds rates', 'Storm closes Alpine passes'))
})

test('decode and ago', () => {
  assert.equal(decode('A &amp; B &#8217; &#x2014; <b>bold</b>'), 'A & B ’ — bold')
  assert.equal(ago(NOW - 5 * 60_000, NOW), '5 min ago')
  assert.equal(ago(NOW - 3 * 3_600_000, NOW), '3 h ago')
  assert.equal(ago(0, NOW), '')
})
