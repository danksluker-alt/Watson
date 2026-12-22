import assert from 'node:assert/strict'
import { test } from 'node:test'
import { signInStep } from '../src/shared/partner.ts'

test('a school or work sign-in stays inside Watson; links in an answer still go to your browser', () => {
  const chat = 'https://chatgpt.com/'
  // Already in a sign-in (OpenAI's page, the school chooser, the school's own login): every step stays.
  assert.ok(signInStep(chat, 'https://auth.openai.com/log-in', 'https://cas.byu.edu/cas/login?service=x'))
  assert.ok(signInStep(chat, 'https://cas.byu.edu/cas/login', 'https://duo.byu.edu/frame'))
  // The chat site's own login page (Claude: claude.ai/login → your company's sign-in).
  assert.ok(signInStep('https://claude.ai/new', 'https://claude.ai/login', 'https://acme.okta.com/app/x'))
  // From the chat itself nothing stays: a connector's sign-in tab and links in answers go to your browser.
  assert.ok(!signInStep(chat, 'https://chatgpt.com/c/1', 'https://accounts.example.com/oauth/start'))
  assert.ok(!signInStep(chat, 'https://chatgpt.com/c/123', 'https://en.wikipedia.org/wiki/Utah'))
  assert.ok(!signInStep(chat, 'https://chatgpt.com/c/123', 'https://www.nytimes.com/2026/12/16/story.html'))
  // Never plain http.
  assert.ok(!signInStep(chat, 'https://auth.openai.com/', 'http://cas.byu.edu/'))
})
