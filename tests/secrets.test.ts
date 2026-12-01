import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hideSecrets, withoutSecrets } from '../src/shared/secrets.ts'

test('API keys and tokens are hidden, ordinary words are not', () => {
  const r = hideSecrets('my key is sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123 and sk-learn is a library')
  assert.equal(r.text, 'my key is [hidden:anthropic-key] and sk-learn is a library')
  assert.deepEqual(r.hidden, { 'anthropic-key': 1 })
  assert.equal(withoutSecrets('ghp_' + 'a'.repeat(36)), '[hidden:github-token]')
  assert.equal(withoutSecrets('AKIAABCDEFGHIJKLMNOP'), '[hidden:aws-key]')
  assert.equal(withoutSecrets('Authorization: Bearer abcdefghijklmnopqrstuvwxyz'), 'Authorization: Bearer [hidden:bearer-token]')
  assert.equal(withoutSecrets('The weather in Provo is 41° and sunny.'), 'The weather in Provo is 41° and sunny.')
})

test('.env lines keep their name; private keys, cards and passwords in URLs are hidden', () => {
  assert.equal(withoutSecrets('STRIPE_SECRET_KEY=abc123xyz\nPORT=3000'), 'STRIPE_SECRET_KEY=[hidden:env-secret]\nPORT=3000')
  assert.equal(withoutSecrets('-----BEGIN RSA PRIVATE KEY-----\nMIIabc\n-----END RSA PRIVATE KEY-----'), '[hidden:private-key]')
  assert.equal(withoutSecrets('card 4242 4242 4242 4242 exp 12/30'), 'card [hidden:card-number] exp 12/30')
  assert.equal(withoutSecrets('postgres://me:hunter22@db.example.com/app'), '[hidden:url-with-password]')
  assert.equal(withoutSecrets('call 801 555 1234 at 10:30'), 'call 801 555 1234 at 10:30')
  assert.equal(withoutSecrets('id 6f1c2a3b-1234-5678-9abc-def012345678'), 'id 6f1c2a3b-1234-5678-9abc-def012345678')
})
