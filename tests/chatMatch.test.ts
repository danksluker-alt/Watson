import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bestChat } from '../src/shared/chatMatch.ts'

test('a chat named in words: one clear fit, else ask', () => {
  const titles = ['Hills bills app redesign', 'Lumen Speak onboarding', 'Econ 110 study plan', 'Watson website']
  assert.equal(bestChat('my Hills app chat', titles), 'Hills bills app redesign')
  assert.equal(bestChat('the lumen one', titles), 'Lumen Speak onboarding')
  assert.equal(bestChat('my bank app', titles), null)
  assert.equal(bestChat('chat', titles), null)
  assert.equal(bestChat('Hills', ['Hills app', 'Hills widgets']), null)
})

test('a project named in words finds its folder from Claude Code’s project list', async () => {
  const { projectFolder } = await import('../src/shared/chatMatch.ts')
  const keys = ['-Users-daniel-Hills', '-Users-daniel-Developer-Watson', '-Users-daniel-Developer-Lumen']
  assert.equal(projectFolder('my Hills app', keys), '/Users/daniel/Hills')
  assert.equal(projectFolder('watson', keys), '/Users/daniel/Developer/Watson')
  assert.equal(projectFolder('my bank app', keys), null)
})
