import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readable } from '../src/shared/linkText.ts'

test('links show as titles or site names, never raw addresses', () => {
  assert.equal(readable('Here it is: [How to Pray](https://www.youtube.com/watch?v=abc123&t=5s).'), 'Here it is: How to Pray.')
  assert.equal(readable('Open https://www.youtube.com/watch?v=abc123xyz&list=PL1234567890 now.'), 'Open youtube.com now.')
  assert.equal(readable('[https://example.org/a/b](https://example.org/a/b)'), 'example.org')
  assert.equal(readable('See <https://m.youtube.com/watch?v=1>'), 'See youtube.com')
  assert.equal(readable('**Bold** and `code`'), 'Bold and code')
})
