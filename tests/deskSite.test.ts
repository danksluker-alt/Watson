import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deskSite, partnerAtDesk, partnerDesk, staysOnDesk, zoomFor } from '../src/shared/deskSite.ts'

const ids = ['claude', 'claude-duet', 'chatgpt', 'grok', 'gemini']

test('a personal agent sits at its AI’s desk (Duet at its own when there is one)', () => {
  assert.equal(partnerDesk('duet', ids), 'claude-duet')
  assert.equal(partnerDesk('duet', ['claude']), 'claude')
  assert.equal(partnerDesk('grok', ids), 'grok')
  assert.equal(partnerAtDesk('grok', ['grok'], ids), 'grok')
  assert.equal(partnerAtDesk('chatgpt', ['dots', 'grok'], ids), 'dots')
  assert.equal(partnerAtDesk('claude', ['duet'], ids), null)
  assert.equal(partnerAtDesk('gemini', ['duet', 'grok'], ids), null)
})

test('the desk shows the agent’s page, else the AI’s site; one sign-in per site', () => {
  const g = deskSite({ id: 'grok', url: 'https://grok.com/' }, ['grok'], ids)
  assert.deepEqual(g, { url: 'https://grok.com/', host: 'grok.com', partner: 'grok', partition: 'persist:partner-grok' })
  // Claude's own desk shares Claude Duet's sign-in (same site).
  const c = deskSite({ id: 'claude', url: 'https://claude.ai/new' }, ['duet'], ids)
  assert.equal(c?.partition, 'persist:partner-duet')
  assert.equal(c?.partner, null)
  assert.equal(deskSite({ id: 'claude-duet', url: 'https://claude.ai/new' }, [], ids)?.url, 'https://claude.ai/messages')
  const gem = deskSite({ id: 'gemini', url: 'https://gemini.google.com/app' }, ['duet'], ids)
  assert.equal(gem?.partition, 'persist:desk-google.com')
  assert.equal(deskSite({ id: 'x', url: 'http://insecure.example/' }, [], ids), null)
  assert.equal(deskSite({ id: 'x' }, [], ids), null)
})

test('links stay on the computer only on the site and sign-in pages', () => {
  const site = { host: 'grok.com' }
  assert.ok(staysOnDesk(site, 'https://grok.com/c/1'))
  assert.ok(staysOnDesk(site, 'https://accounts.x.ai/sign-in'))
  assert.ok(staysOnDesk(site, 'https://accounts.google.com/o/oauth2'))
  assert.ok(!staysOnDesk(site, 'https://evilgrok.com/'))
  assert.ok(!staysOnDesk(site, 'http://grok.com/'))
  assert.ok(!staysOnDesk(site, 'https://news.ycombinator.com/'))
})

test('a small computer draws the site a little smaller (its desktop layout), never tiny, never bigger', () => {
  assert.equal(zoomFor(1100), 1)
  assert.equal(zoomFor(1400), 1)
  assert.equal(zoomFor(880), 0.8)
  assert.equal(zoomFor(400), 0.78)
})
