import { test } from 'node:test'
import assert from 'node:assert/strict'
import { APPLE_EPOCH_MS, appleDate, chatRowsSql, handleKey, openableHandle, parseChatRows, parseHandleBook, personHandle, talkedLine, topPeople } from '../src/shared/topPeople.ts'

const ns = (ms: number) => (ms - APPLE_EPOCH_MS) * 1e6

test('dates: nanoseconds and old seconds since 2001', () => {
  const t = Date.UTC(2026, 11, 1, 12)
  assert.equal(Math.round(appleDate(ns(t))), t)
  assert.equal(appleDate((t - APPLE_EPOCH_MS) / 1000), t)
  assert.equal(appleDate(0), 0)
})

test('the query never selects message text and skips group chats', () => {
  const q = chatRowsSql(Date.UTC(2026, 10, 1))
  assert.doesNotMatch(q, /\btext\b|attributedBody/)
  assert.match(q, /c\.style = 45/)
  assert.match(chatRowsSql(0, 'recent'), /ORDER BY MAX\(m\.date\) DESC/)
})

test('rows parse; handles meet across formatting', () => {
  const rows = parseChatRows(`+14155550134\t40\t${ns(Date.UTC(2026, 11, 2))}\t18\n\nbad\tx\n`)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].count, 40)
  assert.equal(handleKey('+1 (415) 555-0134'), handleKey('+14155550134'))
  assert.equal(handleKey('Ana@Studio.com'), 'ana@studio.com')
  assert.equal(personHandle('12345'), false)
  assert.equal(personHandle('+14155550134'), true)
  assert.equal(openableHandle('+14155550134'), true)
  assert.equal(openableHandle('ana@studio.com'), true)
  assert.equal(openableHandle('javascript:alert(1)'), false)
  assert.equal(openableHandle('a@b.com?body=x'), false)
})

test('people: merged per contact, two-way only, by count or recency', () => {
  const FS = '\u001f', RS = '\u001e', GS = '\u001d'
  const cards = parseHandleBook(
    [['p1', 'Ana Lima', `+1 (415) 555-0134${GS}+1 415 555 0199`, 'ana@studionorte.com'], ['p3', 'Sam Okafor', '+1 212 555 0110', ''], ['p4', 'Bea', '+1 646 555 0101', '']]
      .map((f) => f.join(FS))
      .join(RS),
  )
  assert.equal(cards[0].phones.length, 2)
  const d = (day: number) => Date.UTC(2026, 11, day)
  const rows = [
    { handle: '+14155550134', count: 30, last: d(1), mine: 12 },
    { handle: 'ana@studionorte.com', count: 10, last: d(2), mine: 5 },
    { handle: '+12125550110', count: 20, last: d(3), mine: 9 },
    { handle: '+16465550101', count: 50, last: d(3), mine: 0 }, // only they write: not a conversation
    { handle: '+19995550000', count: 99, last: d(3), mine: 40 }, // not in Contacts
    { handle: '72000', count: 80, last: d(3), mine: 0 }, // short code
  ]
  const top = topPeople(rows, cards)
  assert.deepEqual(top.map((p) => [p.name, p.count]), [['Ana Lima', 40], ['Sam Okafor', 20]])
  assert.equal(top[0].handle, 'ana@studionorte.com')
  assert.deepEqual(topPeople(rows, cards, 'recent').map((p) => p.name), ['Sam Okafor', 'Ana Lima'])
})

test('tooltip line', () => {
  const now = new Date(2026, 11, 3, 15).getTime()
  assert.equal(talkedLine({ count: 1, last: new Date(2026, 11, 3, 9).getTime() }, now), '1 message · today')
  assert.equal(talkedLine({ count: 12, last: new Date(2026, 11, 2, 23).getTime() }, now), '12 messages · yesterday')
})
