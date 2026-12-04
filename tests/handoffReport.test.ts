import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isFiller, looksInterim } from '../src/shared/handoffReport.ts'

test('spoken summaries keep prices, versions and abbreviations whole', async () => {
  const { clipSpoken, sentences } = await import('../src/shared/handoffReport.ts')
  assert.deepEqual(sentences('A costs $3.99. B costs $5.49.'), ['A costs $3.99.', 'B costs $5.49.'])
  assert.deepEqual(sentences('Use v2.5, e.g. the fast one. Done!'), ['Use v2.5, e.g. the fast one.', 'Done!'])
  assert.equal(clipSpoken('A costs $3.99. B costs $5.49. C is free. D is $1.'), 'A costs $3.99. B costs $5.49. C is free.')
})

test('a result after a plan-like opening is an answer, not a progress note', () => {
  for (const t of ["Looking at your calendar, you're free Tuesday afternoon.", 'Starting tomorrow, the store opens at 9 AM.', 'Searching found nothing: there are no flights under $200.', "I'll be honest: Target has the better deal."]) {
    assert.equal(looksInterim(t), false, t)
    assert.equal(isFiller(t), false, t)
  }
  for (const t of ["I'll search the web, then check which store is cheapest.", 'Let me look at the deals, and see which one is best.', "I'm checking the sites now, this may take a minute."]) assert.equal(looksInterim(t), true, t)
})
