import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addAppAgent, agentName, ASSISTANTS, assistantOf, chooseAssistant, foldAgents, isAiApp, matchAgent, modesOf, reconcileInstalled, withModes, accountAgent, agentForAccount } from '../src/shared/aiApps.ts'
import type { AgentTarget } from '../src/shared/types.ts'

const presets: AgentTarget[] = [
  { id: 'claude', name: 'Claude', kind: 'app', bundleId: 'com.anthropic.claudefordesktop', enabled: true },
  { id: 'grok', name: 'Grok', kind: 'web', url: 'https://grok.com/', enabled: true },
]

test('recognizes AI apps by bundle id or name', () => {
  assert.equal(isAiApp({ name: 'Grok Bot', bundleId: 'com.anysphere.sand' }), true)
  assert.equal(isAiApp({ name: 'Codex', bundleId: 'com.openai.codex' }), true)
  assert.equal(isAiApp({ name: 'Some LM Studio', bundleId: 'x.y' }), true)
  assert.equal(isAiApp({ name: 'Calculator', bundleId: 'com.apple.calculator' }), false)
  assert.equal(agentName({ name: 'Grok Bot', bundleId: 'com.anysphere.sand' }), 'Grok')
  assert.equal(agentName({ name: 'Notion AI Desktop', bundleId: 'x' }), 'Notion AI')
})

test("an assistant's app becomes that assistant's way in: no \"(web)\" twin", () => {
  const out = addAppAgent(presets, { name: 'Grok Bot', bundleId: 'com.anysphere.sand' })
  const grok = out.filter((a) => assistantOf(a)?.id === 'grok')
  assert.equal(grok.length, 1)
  assert.equal(grok[0].id, 'grok')
  assert.equal(grok[0].name, 'Grok')
  assert.equal(grok[0].kind, 'app')
  assert.equal(grok[0].bundleId, 'com.anysphere.sand')
  assert.equal(grok[0].enabled, true)
})

test('other apps still take over a website agent with their name', () => {
  const out = addAppAgent([{ id: 'poe', name: 'Poe', kind: 'web', url: 'https://poe.com/', enabled: true }], { name: 'Poe', bundleId: 'com.quora.poe' })
  assert.deepEqual(out.map((a) => [a.id, a.name, a.enabled]), [['poe-web', 'Poe (web)', false], ['poe', 'Poe', true]])
})

test('old "Claude" + "Claude (web)" fold into one agent, keeping the app, enabled flags and the default', () => {
  const old: AgentTarget[] = [
    { id: 'claude', name: 'Claude', kind: 'app', bundleId: 'com.anthropic.claudefordesktop', enabled: true },
    { id: 'grok', name: 'Grok', kind: 'web', url: 'https://grok.com/', enabled: true },
    { id: 'chatgpt', name: 'ChatGPT', kind: 'app', bundleId: 'com.openai.chat', enabled: false },
    { id: 'claude-web', name: 'Claude (web)', kind: 'web', url: 'https://claude.ai/new', enabled: false },
    { id: 'chatgpt-web', name: 'ChatGPT (web)', kind: 'web', url: 'https://chatgpt.com/', enabled: true },
    { id: 'codex', name: 'Codex', kind: 'app', bundleId: 'com.openai.codex', enabled: true },
    { id: 'notes-web', name: 'Notes AI', kind: 'web', url: 'https://notes.example.com/', enabled: false },
  ]
  const { agents, defaultAgent } = foldAgents(old, 'chatgpt-web')
  // One row per assistant, in the catalog's order, then the user's other agents.
  assert.deepEqual(agents.map((a) => a.id), [...ASSISTANTS.map((x) => x.id), 'codex', 'notes-web'])
  assert.ok(!agents.some((a) => /\(web\)/.test(a.name)))
  const by = Object.fromEntries(agents.map((a) => [a.id, a]))
  assert.equal(by.claude.kind, 'app')
  assert.equal(by.claude.enabled, true)
  assert.deepEqual(by.claude.chatMenu, ['Go', 'Claude'])
  // Only the website was switched on: that one is kept (on).
  assert.equal(by.chatgpt.kind, 'web')
  assert.equal(by.chatgpt.url, 'https://chatgpt.com/')
  assert.equal(by.chatgpt.enabled, true)
  assert.equal(by.grok.enabled, true)
  assert.equal(by.copilot.kind, 'web')
  assert.equal(by.copilot.enabled, false)
  assert.equal(by.codex.enabled, true)
  assert.equal(defaultAgent, 'chatgpt')
  // Folding again changes nothing.
  assert.deepEqual(foldAgents(agents, defaultAgent).agents, agents)
})

test('picking an assistant: its Mac app if installed, else its website', () => {
  const grok: AgentTarget = { id: 'grok', name: 'Grok', kind: 'web', url: 'https://grok.com/', enabled: false }
  const app = chooseAssistant(grok, ['com.anysphere.sand'])
  assert.equal(app.kind, 'app')
  assert.equal(app.bundleId, 'com.anysphere.sand')
  assert.equal(app.enabled, true)
  const claude: AgentTarget = { id: 'claude', name: 'Claude', kind: 'app', bundleId: 'com.anthropic.claudefordesktop', enabled: false }
  const web = chooseAssistant(claude, [])
  assert.equal(web.kind, 'web')
  assert.equal(web.url, 'https://claude.ai/new')
  assert.equal(web.bundleId, undefined)
  // Couldn't check: switched on as it is.
  assert.equal(chooseAssistant(claude, null).kind, 'app')
  // Every assistant has an accurate website.
  assert.deepEqual(
    Object.fromEntries(ASSISTANTS.map((x) => [x.id, new URL(x.url).hostname])),
    { chatgpt: 'chatgpt.com', claude: 'claude.ai', gemini: 'gemini.google.com', grok: 'grok.com', perplexity: 'www.perplexity.ai', copilot: 'copilot.microsoft.com', deepseek: 'chat.deepseek.com', 'meta-ai': 'www.meta.ai', 'le-chat': 'chat.mistral.ai' },
  )
})

test('adding the same app twice changes nothing; known apps get their chat menu', () => {
  const once = addAppAgent([], { name: 'Claude', bundleId: 'com.anthropic.claudefordesktop' })
  assert.deepEqual(once[0].chatMenu, ['Go', 'Claude'])
  assert.equal(addAppAgent(once, { name: 'Claude', bundleId: 'com.anthropic.claudefordesktop' }).length, 1)
})

test('Claude Duet: a mode of the Claude app is an agent of its own, by its name or what people say', () => {
  const claudeApp: AgentTarget = { id: 'claude', name: 'Claude', kind: 'app', bundleId: 'com.anthropic.claudefordesktop', chatMenu: ['Go', 'Claude'], enabled: true }
  const grok: AgentTarget = { id: 'grok', name: 'Grok', kind: 'web', url: 'https://grok.com/', enabled: true }
  const all = withModes([claudeApp, grok])
  const duet = all.find((a) => a.id === 'claude-duet')
  assert.ok(duet, 'no Claude Duet')
  assert.deepEqual(duet.mode, { view: 'Claude', place: 'Claude Duet' })
  assert.equal(duet.bundleId, 'com.anthropic.claudefordesktop')
  assert.equal(duet.modeOf, 'claude')
  assert.equal(matchAgent(all, 'Claude Do It')?.id, 'claude-duet')
  assert.equal(matchAgent(all, 'claude duet')?.id, 'claude-duet')
  assert.equal(matchAgent(all, 'agent mode')?.id, 'claude-duet')
  assert.equal(matchAgent(all, 'claude-duet')?.id, 'claude-duet')
  assert.equal(matchAgent(all, 'Claude')?.id, 'claude')
  assert.equal(matchAgent(all, 'grok')?.id, 'grok')
  // A plain Claude hand-off knows which places to stay out of; Duet itself has none.
  assert.deepEqual(modesOf(claudeApp).map((m) => m.place), ['Claude Duet'])
  assert.deepEqual(modesOf(duet), [])
  // Claude's website, or Claude switched off: no Duet.
  assert.ok(!withModes([{ ...claudeApp, kind: 'web', bundleId: undefined }]).some((a) => a.id === 'claude-duet'))
  assert.ok(!withModes([{ ...claudeApp, enabled: false }]).some((a) => a.id === 'claude-duet'))
})

test('an AI whose Mac app is missing goes to its other app or its website; chosen websites stay', () => {
  const agents = [
    { id: 'chatgpt', name: 'ChatGPT', kind: 'app' as const, bundleId: 'com.openai.chat', enabled: true },
    { id: 'grok', name: 'Grok', kind: 'app' as const, bundleId: 'ai.x.grok', enabled: false },
    { id: 'claude', name: 'Claude', kind: 'app' as const, bundleId: 'com.anthropic.claudefordesktop', enabled: true },
    { id: 'gemini', name: 'Gemini', kind: 'web' as const, url: 'https://gemini.google.com/app', enabled: true },
  ]
  const next = reconcileInstalled(agents, ['com.anthropic.claudefordesktop', 'com.anysphere.sand'])!
  assert.equal(next[0].kind, 'web')
  assert.equal(next[0].enabled, true)
  assert.ok(next[0].url?.includes('chatgpt'))
  assert.equal(next[1].bundleId, 'com.anysphere.sand')
  assert.equal(next[1].enabled, false)
  assert.equal(next[2], agents[2])
  assert.equal(next[3], agents[3])
  assert.equal(reconcileInstalled(agents.slice(2), ['com.anthropic.claudefordesktop']), null)
  assert.equal(reconcileInstalled(agents, null), null)
})

test('a second account is its own agent, never folded into the main one', () => {
  const r = accountAgent(ASSISTANTS.map((x) => ({ id: x.id, name: x.name, kind: 'web' as const, url: x.url, enabled: x.id === 'chatgpt' })), 'ChatGPT', 'work', 'train.missionary.org')!
  assert.equal(r.agent.id, 'chatgpt-work')
  assert.equal(r.agent.name, 'ChatGPT (work)')
  assert.equal(r.agent.account, 'train.missionary.org')
  const folded = foldAgents(r.agents, 'claude').agents
  assert.ok(folded.find((a) => a.id === 'chatgpt-work'), 'folded away')
  assert.ok(folded.find((a) => a.id === 'chatgpt' && !a.account))
  assert.equal(matchAgent(folded, 'my work ChatGPT')?.id, 'chatgpt-work')
  assert.equal(agentForAccount(folded, 'use my google calendar through train.missionary.org')?.id, 'chatgpt-work')
  assert.equal(agentForAccount(folded, 'what is the weather'), undefined)
  assert.equal(reconcileInstalled(folded, []), null)
})
