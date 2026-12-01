import assert from 'node:assert/strict'
import { test } from 'node:test'
import { normalizeRequest, repeatedRequests, repeatSuggestion } from '../src/shared/repeats.ts'

test('the same request said differently is one request', () => {
  assert.equal(normalizeRequest('Hey Watson, can you tell me the weather in Provo?'), 'the weather in provo')
  assert.equal(normalizeRequest('the weather in Provo please'), 'the weather in provo')
})

test('a request made 5+ times on 3+ days becomes a suggestion; rarer ones do not', () => {
  const day = 86_400_000
  const now = new Date(2026, 10, 30, 12).getTime()
  const at = (d: number, h: number) => new Date(2026, 10, 30 - d, h).getTime()
  const turns = [0, 1, 2, 3, 4, 7].map((d) => ({ you: d % 2 ? 'The weather in Provo?' : 'hey watson the weather in provo', at: at(d, 8) }))
  turns.push({ you: 'what time is it in Tokyo', at: at(1, 9) }, { you: 'what time is it in Tokyo', at: at(1, 10) })
  turns.push(...[1, 2, 3, 4, 5].map(() => ({ you: 'old request here', at: now - 40 * day })))
  const r = repeatedRequests(turns, now)
  assert.equal(r.length, 1)
  assert.equal(r[0].count, 6)
  assert.equal(r[0].hour, 8)
  assert.match(repeatSuggestion(r[0]), /6 times, usually around 8 am\. Want it in your daily brief\?/)
})
