import { test } from 'node:test'
import assert from 'node:assert/strict'
import { agentNoteWhere, chosenPartners, togglePartner, handText, hangRects, partnerLine, partnerOf, PARTNERS, staysInPanel } from '../src/shared/partner.ts'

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

test('up to three agents, in order; the old single setting is read as one', () => {
  assert.deepEqual(chosenPartners({ partnerAgent: 'muse' }), ['muse'])
  assert.deepEqual(chosenPartners({ partnerAgent: 'none' }), [])
  assert.deepEqual(chosenPartners({ partnerAgents: [], partnerAgent: 'muse' }), [])
  assert.deepEqual(chosenPartners({ partnerAgents: ['grok', 'x', 'grok', 'dots', 'duet', 'muse'] }), ['grok', 'dots', 'duet'])
  assert.deepEqual(togglePartner(['grok'], 'dots'), ['grok', 'dots'])
  assert.deepEqual(togglePartner(['grok', 'dots'], 'grok'), ['dots'])
  assert.deepEqual(togglePartner(['grok', 'dots', 'duet'], 'muse'), ['grok', 'dots', 'duet'])
})

test("an agent's news follows the notification rules: off/quiet = dot only, hidden = Mac, busy = held", () => {
  const base = { alerts: 'on' as const, quiet: false, hidden: false, busy: false }
  assert.equal(agentNoteWhere(base), 'island')
  assert.equal(agentNoteWhere({ ...base, alerts: 'off' }), 'dot')
  assert.equal(agentNoteWhere({ ...base, quiet: true, hidden: true }), 'dot')
  assert.equal(agentNoteWhere({ ...base, hidden: true, busy: true }), 'mac')
  assert.equal(agentNoteWhere({ ...base, busy: true }), 'hold')
})
