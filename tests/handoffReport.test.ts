import { test } from 'node:test'
import assert from 'node:assert/strict'

test('spoken summaries keep prices, versions and abbreviations whole', async () => {
  const { clipSpoken, sentences } = await import('../src/shared/handoffReport.ts')
  assert.deepEqual(sentences('A costs $3.99. B costs $5.49.'), ['A costs $3.99.', 'B costs $5.49.'])
  assert.deepEqual(sentences('Use v2.5, e.g. the fast one. Done!'), ['Use v2.5, e.g. the fast one.', 'Done!'])
  assert.equal(clipSpoken('A costs $3.99. B costs $5.49. C is free. D is $1.'), 'A costs $3.99. B costs $5.49. C is free.')
})
