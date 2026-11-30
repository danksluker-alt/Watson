import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pastTense } from '../src/shared/activityText.ts'

test('finished steps read in the past tense; unknown verbs stay as they are', () => {
  assert.equal(pastTense('Checking the weather in Lisbon'), 'Checked the weather in Lisbon')
  assert.equal(pastTense("Reading Grok's answer"), "Read Grok's answer")
  assert.equal(pastTense('Looking up AAPL'), 'Looked up AAPL')
  assert.equal(pastTense('Finding Midnight City on Spotify'), 'Found Midnight City on Spotify')
  assert.equal(pastTense('Thinking'), 'Thinking')
  assert.equal(pastTense('Sent to Claude'), 'Sent to Claude')
  assert.equal(pastTense('Checkingout'), 'Checkingout')
})
