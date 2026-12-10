import { test } from 'node:test'
import assert from 'node:assert/strict'
import { agentKeyLabel, moveAgent, seedAgents, agentNoteWhere, chosenPartners, partnerForWake, replyAfterPrompt, replyGist, wakeNamesFor, withoutAgentWake, togglePartner, handText, hangRects, partnerLine, partnerOf, PARTNERS, staysInPanel } from '../src/shared/partner.ts'

const notch = { x: 645, y: 0, width: 150, height: 24 }
const work = { x: 0, y: 24, width: 1440, height: 876 }

test('one panel hangs centred under the notch; two sit side by side with the seam under it', () => {
  const one = hangRects(notch, work, { watson: true, partner: false })
  assert.ok(one.watson && !one.partner)
  assert.equal(one.watson!.x + one.watson!.width / 2, 720)
  assert.ok(one.watson!.y >= 30)
  assert.ok(one.watson!.y + one.watson!.height <= 900)
  const two = hangRects(notch, work, { watson: true, partner: true })
  assert.ok(two.watson!.x + two.watson!.width < 720 && two.partner!.x > 720)
  assert.equal(two.watson!.width, two.partner!.width)
})

test('panels stay on a small screen', () => {
  const small = hangRects({ x: 10, y: 0, width: 150, height: 24 }, { x: 0, y: 24, width: 700, height: 400 }, { watson: true, partner: true })
  for (const r of [small.watson!, small.partner!]) {
    assert.ok(r.x >= 0 && r.x + r.width <= 700, JSON.stringify(r))
    assert.ok(r.height >= 360)
  }
})

test('links stay in the panel only on the agent’s own sites and sign-in pages', () => {
  const dots = PARTNERS.dots
  assert.ok(staysInPanel(dots, 'https://chatgpt.com/c/123'))
  assert.ok(staysInPanel(dots, 'https://auth.openai.com/log-in'))
  assert.ok(!staysInPanel(dots, 'https://evilchatgpt.com/'))
  assert.ok(!staysInPanel(dots, 'http://chatgpt.com/'))
  assert.ok(!staysInPanel(dots, 'https://news.ycombinator.com/'))
  assert.ok(!staysInPanel(dots, 'not a url'))
})

test('the prompt line names the agent and what it does best; none = nothing', () => {
  assert.equal(partnerLine('none'), '')
  assert.equal(partnerLine(undefined), '')
  assert.match(partnerLine('muse'), /Muse \(Meta/)
  assert.match(partnerLine(['duet', 'grok']), /agents are Claude Duet.*Grok Bot/)
  assert.equal(partnerLine([]), '')
  assert.match(partnerLine('duet'), /email/)
  assert.equal(partnerLine('duet'), partnerLine('duet'))
  assert.equal(partnerOf('grok')?.name, 'Grok Bot')
  assert.equal(partnerOf('nope'), null)
})

test('hand-over text: what was typed, else Watson’s last answer', () => {
  assert.equal(handText('  plan my trip ', 'old'), 'plan my trip')
  assert.equal(handText('', 'Here are three flights'), 'Here are three flights')
  assert.equal(handText(' ', undefined), '')
})

test('every agent has a pitch and a brand tint for the door', () => {
  for (const p of Object.values(PARTNERS)) {
    assert.ok(p.pitch.length > 10 && p.pitch.length < 70, p.id)
    assert.match(p.tint, /^#[0-9A-F]{6}$/i)
  }
})

test('your agents in order (up to eight); the old single setting is read as one', () => {
  assert.deepEqual(chosenPartners({ partnerAgent: 'muse' }), ['muse'])
  assert.deepEqual(chosenPartners({ partnerAgent: 'none' }), [])
  assert.deepEqual(chosenPartners({ partnerAgents: [], partnerAgent: 'muse' }), [])
  // Dots is ChatGPT (the same website).
  assert.deepEqual(chosenPartners({ partnerAgents: ['grok', 'x', 'grok', 'dots', 'duet', 'muse'] }), ['grok', 'chatgpt', 'duet', 'muse'])
  assert.deepEqual(togglePartner(['grok'], 'dots'), ['grok', 'dots'])
  assert.deepEqual(togglePartner(['grok', 'dots'], 'grok'), ['dots'])
  assert.deepEqual(togglePartner(['grok', 'dots', 'duet', 'muse', 'chatgpt', 'claude', 'gemini', 'perplexity'], 'muse').length, 7)
})

test("an agent's news follows the notification rules: off/quiet = dot only, hidden = Mac, busy = held", () => {
  const base = { alerts: 'on' as const, quiet: false, hidden: false, busy: false }
  assert.equal(agentNoteWhere(base), 'island')
  assert.equal(agentNoteWhere({ ...base, alerts: 'off' }), 'dot')
  assert.equal(agentNoteWhere({ ...base, quiet: true, hidden: true }), 'dot')
  assert.equal(agentNoteWhere({ ...base, hidden: true, busy: true }), 'mac')
  assert.equal(agentNoteWhere({ ...base, busy: true }), 'hold')
})

test('"Hey Claude" or "Hey Duet" wakes Claude Duet; other names only their own agent', () => {
  assert.ok(wakeNamesFor(['duet']).includes('claude'))
  assert.ok(wakeNamesFor(['duet']).includes('duet'))
  assert.equal(partnerForWake('Claude', ['grok', 'duet']), 'duet')
  assert.equal(partnerForWake('duet', ['duet']), 'duet')
  assert.equal(partnerForWake('do  it', ['duet']), 'duet')
  assert.equal(partnerForWake('grok', ['duet']), null)
  assert.equal(partnerForWake('', ['duet']), null)
  assert.equal(partnerForWake('watson', ['duet']), null)
})

test("the agent's answer is read after the user's words, without the page's buttons and box", () => {
  const page = ['New chat', 'Earlier question', 'Old answer', '', 'What time does the pharmacy close today?', '', 'The CVS on Main St closes at 9 pm today.', 'It reopens at 8 am tomorrow.', 'Copy', 'Retry', 'Claude can make mistakes. Please double-check responses.', 'Message Claude Duet', 'Send'].join('\n')
  assert.equal(replyAfterPrompt(page, 'what time does the pharmacy close today?'), 'The CVS on Main St closes at 9 pm today.\nIt reopens at 8 am tomorrow.')
  assert.equal(replyAfterPrompt(page, 'something never asked'), '')
  assert.equal(replyAfterPrompt(['Question one', 'Copy'].join('\n'), 'Question one'), '')
  assert.equal(replyGist('**Yes.** It closes at 9 pm and opens again tomorrow morning at eight o’clock sharp, as usual.', 40), 'Yes. It closes at 9 pm and opens again…')
})

test('the agent name said to wake it is never sent to it', () => {
  assert.equal(withoutAgentWake("hey Claude what's on my list"), "What's on my list")
  assert.equal(withoutAgentWake('Hey cloud, book a table'), 'Book a table')
  assert.equal(withoutAgentWake('ok Grok bot tell me a joke'), 'Tell me a joke')
  assert.equal(withoutAgentWake('Hey ChatGPT, plan my week'), 'Plan my week')
  assert.equal(withoutAgentWake('hey Gemini what is a quark'), 'What is a quark')
  assert.equal(withoutAgentWake('Hey Claude'), '')
  assert.equal(withoutAgentWake('Clouds are grey today'), 'Clouds are grey today')
})

test('an answer read off the page drops the site’s own labels and sign-in prompts', () => {
  const page = `What happened in 15th century Europe?\nGemini said\nThe Renaissance spread north.\nSign in to connect to Google apps, create images, and more\nSign in\nAsk Gemini`
  assert.equal(replyAfterPrompt(page, 'What happened in 15th century Europe?'), 'The Renaissance spread north.')
})

test('your agents: one list made from the old two, reordered by dragging; keys follow the order', () => {
  // The ones beside Watson first, then the AIs shown on the AI agents page (a hidden one stays off).
  assert.deepEqual(seedAgents(['duet'], [{ id: 'grok' }, { id: 'chatgpt' }, { id: 'perplexity' }], ['perplexity']), ['duet', 'chatgpt', 'grok'])
  assert.deepEqual(moveAgent(['duet', 'chatgpt', 'grok'], 'grok', 0), ['grok', 'duet', 'chatgpt'])
  assert.equal(agentKeyLabel(0), '⌥2')
})

test('wantsScreen: only words that ask the agent to see the screen', async () => {
  const { wantsScreen } = await import('../src/shared/partner.ts')
  for (const yes of ['Show ChatGPT my screen', 'look at my screen and tell me what is wrong', "what's on my screen?", 'here is a screenshot', 'share this window with Claude', 'can you see my screen'])
    assert.ok(wantsScreen(yes), yes)
  for (const no of ['what is a screen reader', 'plan my week', 'the window seat is booked', 'show me the weather'])
    assert.ok(!wantsScreen(no), no)
})

test('the week is planned by the agent that reaches a calendar, else Claude Duet', async () => {
  const { plannerAgent, PLAN_WEEK, planRequest } = await import('../src/shared/partner.ts')
  assert.equal(plannerAgent([], []), null)
  assert.equal(plannerAgent(['chatgpt', 'duet'], []), 'duet')
  assert.equal(plannerAgent(['duet', 'chatgpt'], [{ agentId: 'chatgpt', service: 'Google Calendar' }]), 'chatgpt')
  assert.equal(plannerAgent(['grok'], []), 'grok')
  for (const yes of ['Plan my week', 'help me plan my study time', 'organize my week please', 'Can you plan next week?']) assert.ok(PLAN_WEEK.test(yes), yes)
  for (const no of ['what is on my calendar this week', 'plan a trip to Paris', 'my weekly plan note']) assert.ok(!PLAN_WEEK.test(no), no)
  assert.match(planRequest('Plan my week'), /^Plan my week\. Look at my calendar for the next 7 days/)
})

test('an agent answer drops search notes, thinking toggles and the related list', () => {
  const page = ['Best pizza near me?', 'Show thinking', 'Searched 12 sites', '8 sources', 'Try Tony’s on 5th: wood-fired, open till 11.', 'Copy', 'Related', 'Cheapest pizza nearby', 'Ask a follow-up'].join('\n')
  assert.equal(replyAfterPrompt(page, 'Best pizza near me?'), 'Try Tony’s on 5th: wood-fired, open till 11.')
})

test('replyAfterPrompt: a Duet page whose side list repeats the words with page furniture after them', () => {
  const prompt = 'Please, help me remember these tomorrow for school.'
  const page = [
    'Today 4:08 PM',
    prompt,
    'New',
    'Happy to, but nothing came through with your message. Can you send the list or a photo of it?',
    'If you meant what’s already due, tomorrow has your HIST 201 student ratings.',
    'Remind me of those',
    prompt,
    'Claude is typing',
    'ChatTasks 3 need inputMake',
    'Press Space to pick up this channel.',
  ].join('\n')
  const got = replyAfterPrompt(page, prompt)
  assert.ok(got.startsWith('Happy to, but nothing came through'), got)
  assert.ok(!/typing|need input|Press Space/.test(got), got)
  // Before the answer: only the furniture after the words = no answer yet (keep waiting), never the furniture.
  assert.equal(replyAfterPrompt([prompt, 'Claude is typing', 'ChatTasks 3 need inputMake', 'Press Space to pick up this channel.'].join('\n'), prompt), '')
})
