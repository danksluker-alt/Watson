import assert from 'node:assert/strict'
import { test } from 'node:test'
import { looksLikePhone, whatsAppNumber } from '../src/shared/phone.ts'

test('a number is a number, a name is a name', () => {
  for (const n of ['(801) 555-1234', '+351 912 345 678', '801.555.1234', '07700 900123']) assert.ok(looksLikePhone(n), n)
  for (const n of ['Mom', 'Anabel Costa', '911', 'Room 101']) assert.ok(!looksLikePhone(n), n)
})

test('WhatsApp numbers carry the country code', () => {
  assert.equal(whatsAppNumber('+351 912 345 678', 'US'), '351912345678')
  assert.equal(whatsAppNumber('(801) 555-1234', 'US'), '18015551234')
  assert.equal(whatsAppNumber('1 801 555 1234', 'US'), '18015551234')
  assert.equal(whatsAppNumber('07700 900123', 'GB'), '447700900123')
  assert.equal(whatsAppNumber('0044 7700 900123', 'US'), '447700900123')
  assert.equal(whatsAppNumber('912 345 678', 'PT'), '351912345678')
  assert.equal(whatsAppNumber('(801) 555-1234', undefined), null)
  assert.equal(whatsAppNumber('(801) 555-1234', 'ZZ'), null)
})
