import assert from 'node:assert/strict'
import { test } from 'node:test'
import { replyRepeatsPanel } from '../src/shared/sayOrShow.ts'

const verse = 'And now, my sons, remember, remember that it is upon the rock of our Redeemer, who is Christ, the Son of God, that ye must build your foundation.'
const card = [{ type: 'cards' as const, items: [{ title: 'Helaman 5:12', body: verse }] }]

test('a reply that reads out the card is not printed again', () => {
  assert.equal(replyRepeatsPanel(`Here is today's scripture, Helaman 5:12. ${verse}`, card), true)
})

test('a short lead-in or a reply with its own point stays', () => {
  assert.equal(replyRepeatsPanel("Here's today's verse.", card), false)
  assert.equal(replyRepeatsPanel('This verse reminds you to rely on Christ when things feel unsteady at work this week, especially before your big presentation on Friday.', card), false)
  assert.equal(replyRepeatsPanel(verse, undefined), false)
  assert.equal(replyRepeatsPanel(verse, [{ type: 'weather', data: {} as never }]), false)
})
