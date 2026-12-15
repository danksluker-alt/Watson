import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pickPlanTools } from '../src/shared/planToolPick.ts'

const tools = ['get_weather', 'delegate', 'notes', 'spreadsheet', 'world_clock', 'scripture'].map((name) => ({ name }))
const rare = new Set(['notes', 'spreadsheet', 'world_clock', 'scripture'])
const names = (recent: string[]) => pickPlanTools(tools, rare, recent).map((t) => t.name)

test('everyday tools always go; rare ones only when the words call for them', () => {
  assert.deepEqual(names(['What is the weather?']), ['get_weather', 'delegate'])
  assert.deepEqual(names(['Add milk to my grocery note']), ['get_weather', 'delegate', 'notes'])
  assert.deepEqual(names(['What time is it in Tokyo?']), ['get_weather', 'delegate', 'world_clock'])
  assert.deepEqual(names(['Share a verse from the Book of Mormon']), ['get_weather', 'delegate', 'scripture'])
})

test('a follow-up keeps the tool the conversation was using', () => {
  assert.ok(names(['Add eggs to my shopping note', 'Added.', 'and bread too']).includes('notes'))
})

test('asking to speed the Mac up brings the tune-up tool', async () => {
  const { RARE_TOOL_HINTS } = await import('../src/shared/planToolPick.ts')
  for (const t of ['Can you optimize the performance in my computer without closing my Chrome tabs?', 'make my mac faster', 'my laptop keeps lagging', 'free up some memory']) assert.ok(RARE_TOOL_HINTS.mac_tuneup.test(t), t)
})
