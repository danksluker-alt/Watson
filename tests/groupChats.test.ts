import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chatWords, matchChats, parseChats, soundsLikeGroup } from '../src/shared/groupChats.ts'

const chats = parseChats(
  'iMessage;+;chat1\tAcme Company Team\t9\niMessage;+;chat2\tFamily 🏡\t5\niMessage;+;chat3\tmissing value\t3\niMessage;+;chat4\tSoccer Moms\t7\nSMS;-;+1801\tSam\t1\niMessage;+;chat5\tCompany Offsite 2026\t12\n',
)

test('reads named group chats only', () => {
  assert.deepEqual(
    chats.map((c) => c.name),
    ['Acme Company Team', 'Family 🏡', 'Soccer Moms', 'Company Offsite 2026'],
  )
})

test('finds a group chat by the words that name it', () => {
  assert.deepEqual(chatWords('the company group chat'), ['company'])
  assert.ok(soundsLikeGroup('the family group chat') && soundsLikeGroup('soccer thread') && !soundsLikeGroup('Mom'))
  assert.deepEqual(
    matchChats(chats, 'the family group chat').map((c) => c.id),
    ['iMessage;+;chat2'],
  )
  assert.deepEqual(
    matchChats(chats, 'Soccer Moms').map((c) => c.id),
    ['iMessage;+;chat4'],
  )
  // Two company chats: ask which.
  assert.equal(matchChats(chats, 'the company group chat').length, 2)
  assert.deepEqual(
    matchChats(chats, 'acme team chat').map((c) => c.id),
    ['iMessage;+;chat1'],
  )
  assert.deepEqual(matchChats(chats, 'the work group chat'), [])
  assert.deepEqual(matchChats(chats, 'group chat'), [])
})
