import assert from 'node:assert/strict'
import { test } from 'node:test'
import { handoffLooksRisky } from '../src/shared/handoffRisk.ts'

test('questions and explanations go without a Send card', () => {
  for (const q of [
    'What order should I read the Harry Potter books in?',
    'How do I remove a stain from a shirt',
    'Explain git push vs commit',
    'Should I buy or lease a car?',
    'Is it smart to pay off my loans early?',
    'Summarize this blog post',
    'Make the hero headline shorter',
    'Read this book summary and give me three takeaways',
    'Write a cover letter for a marketing internship',
    'Reply with one word',
  ])
    assert.equal(handoffLooksRisky(q), false, q)
})

test('actions in the world still ask first', () => {
  for (const q of [
    'Email Sarah that the launch moved to Friday',
    'Send the report to my team',
    'Delete my old branches',
    'Open a pull request and merge it',
    'Fix the bug, then push it to main',
    'Post this on X',
    'Can you cancel my Netflix subscription',
    'Please order me a pizza',
    'Book a table for two at 7',
    'Text Ana that I am running late',
    'What did Sam say? Then reply to him with a thank you',
    'Explain the change and then push it',
    'Reply to all with the new date',
  ])
    assert.equal(handoffLooksRisky(q), true, q)
})

test('more ways of asking an AI to act get the Send card', async () => {
  const { handoffLooksRisky } = await import('../src/shared/handoffRisk.ts')
  for (const t of ['When the tests pass, merge the PR', 'Do it: delete the old branches', 'Email Sarah the invoice', 'Text mom I’m late', 'Share the doc with the team', 'Archive these emails', 'Approve the request'])
    assert.equal(handoffLooksRisky(t), true, t)
  for (const t of ['When was the Eiffel Tower built?', 'Did they merge it?', 'How do I email a big file?', 'Explain how to share a calendar', 'Write an email I can send to my landlord about the heater', 'Email me a summary'])
    assert.equal(handoffLooksRisky(t), false, t)
})

test('an order in a later sentence, or after "and if", still needs the Send card', () => {
  for (const t of ['Is the build green? If so, merge PR 12.', 'What changed in the PR? Merge it if the tests pass.', 'How does this look? Send it to Sarah.', 'Should we ship? Deploy to production now.', 'Explain the diff, and if it looks fine push it to main'])
    assert.equal(handoffLooksRisky(t), true, t)
  for (const t of ['What is git? Should I commit first?', 'What does deploy mean? Explain it simply.']) assert.equal(handoffLooksRisky(t), false, t)
})
