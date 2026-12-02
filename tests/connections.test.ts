import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  accountFrom,
  checkServerUrl,
  elicitContent,
  elicitFields,
  filterTools,
  isWhoAmI,
  learnLink,
  linksFor,
  linksLine,
  parseCodexToml,
  parseMcpConfig,
  plainName,
  serversMentioned,
  signature,
  toolCallView,
  toolDigest,
  type AgentLink,
} from '../src/shared/connections.ts'

test('server addresses: https anywhere, http only on this Mac, no passwords in the address', () => {
  assert.equal(checkServerUrl(' https://mcp.linear.app/mcp '), 'https://mcp.linear.app/mcp')
  assert.equal(checkServerUrl('http://127.0.0.1:3845/mcp'), 'http://127.0.0.1:3845/mcp')
  assert.throws(() => checkServerUrl('http://example.com/mcp'), /https/)
  assert.throws(() => checkServerUrl('https://me:pw@example.com/mcp'), /sign-in/)
  assert.throws(() => checkServerUrl('linear'), /web address/)
})

test('importing from Claude desktop, Cursor and VS Code configs; Watson itself left out', () => {
  const claude = JSON.stringify({
    mcpServers: {
      watson: { command: '/x', args: [] },
      github: { command: 'npx', args: ['-y', 'gh-mcp'], env: { GITHUB_TOKEN: 'ghp_abc', LOG: 'info' } },
      linear: { url: 'https://mcp.linear.app/mcp', headers: { Authorization: 'Bearer x' } },
      off: { command: 'x', disabled: true },
      broken: { args: [] },
    },
  })
  const got = parseMcpConfig(claude)
  assert.deepEqual(
    got.map((s) => s.name),
    ['github', 'linear'],
  )
  assert.deepEqual(got[0].env, { GITHUB_TOKEN: 'ghp_abc', LOG: 'info' })
  assert.equal(got[1].url, 'https://mcp.linear.app/mcp')
  assert.deepEqual(
    parseMcpConfig(JSON.stringify({ servers: { a: { command: 'a' } } })).map((s) => s.name),
    ['a'],
  )
  assert.deepEqual(parseMcpConfig('not json'), [])
})

test('Codex config.toml tables', () => {
  const toml = `model = "o3"\n[mcp_servers.docs]\ncommand = "npx"\nargs = ["-y", "docs-mcp"]\nenv = { DOCS_KEY = "k-1" }\n\n[mcp_servers.notes]\ncommand = 'uvx'\n[mcp_servers.notes.env]\nNOTES_TOKEN = "nt"\n[other]\ncommand = "no"`
  const got = parseCodexToml(toml)
  assert.deepEqual(
    got.map((s) => [s.name, s.command, s.args, s.env]),
    [
      ['docs', 'npx', ['-y', 'docs-mcp'], { DOCS_KEY: 'k-1' }],
      ['notes', 'uvx', [], { NOTES_TOKEN: 'nt' }],
    ],
  )
})

test('an AI’s connections: learned from hand-offs, the user’s own word wins, config servers listed too', () => {
  const at = 1
  let saved: AgentLink[] = []
  saved = learnLink(saved, { agentId: 'claude', service: 'gmail', name: 'Gmail', account: 'dana@gmail.com', connected: true, at })
  saved = learnLink(saved, { agentId: 'claude', service: 'google_calendar', name: 'Google Calendar', connected: true, at })
  assert.equal(saved.length, 2)
  // Not connected any more: forgotten.
  saved = learnLink(saved, { agentId: 'claude', service: 'google_calendar', name: 'Google Calendar', connected: false, at })
  assert.deepEqual(
    saved.map((l) => l.service),
    ['gmail'],
  )
  // Seen again without an account: the account is kept.
  saved = learnLink(saved, { agentId: 'claude', service: 'gmail', name: 'Gmail', connected: true, at: 2 })
  assert.equal(saved[0].account, 'dana@gmail.com')
  // One the user added themselves stays even when a hand-off says not connected.
  const mine: AgentLink[] = [{ agentId: 'chatgpt', service: 'slack', name: 'Slack', kind: 'connector', source: 'you', at }]
  assert.equal(learnLink(mine, { agentId: 'chatgpt', service: 'slack', name: 'Slack', connected: false, at }).length, 1)
  const config: AgentLink[] = [{ agentId: 'claude', service: 'local:github', name: 'github', kind: 'local', source: 'config', at: 0 }]
  assert.deepEqual(
    linksFor('claude', saved, config).map((l) => `${l.kind}:${l.name}`),
    ['connector:Gmail', 'local:github'],
  )
  assert.equal(linksLine([...saved, ...mine], { claude: 'Claude', chatgpt: 'ChatGPT' }), 'ChatGPT: Slack; Claude: Gmail (dana@gmail.com)')
})

const tools = [
  {
    name: 'search_issues',
    description: 'Searches issues. Returns up to 50.',
    inputSchema: { type: 'object', properties: { query: { type: 'string' }, limit: { type: 'integer' } }, required: ['query'] },
    risky: false,
  },
  {
    name: 'create_issue',
    description: 'Creates an issue in a team.',
    inputSchema: {
      type: 'object',
      properties: { title: { type: 'string' }, team: { type: 'string' }, priority: { enum: [1, 2, 3] }, labels: { type: 'array', items: { type: 'string' } } },
      required: ['title', 'team'],
    },
    risky: true,
  },
]

test('the model sees one line per tool, not JSON schemas', () => {
  assert.equal(signature('create_issue', tools[1].inputSchema), 'create_issue(title: string, team: string, priority?: 1|2|3, labels?: string[])')
  const d = toolDigest(tools)
  assert.equal(d.split('\n').length, 2)
  assert.match(d, /search_issues\(query: string, limit\?: number\) — Searches issues\./)
  assert.match(d, /\[asks the user\]$/)
  assert.ok(d.length < JSON.stringify(tools).length / 2)
  assert.match(toolDigest(tools, 100), /and 1 more/)
  assert.deepEqual(
    filterTools(tools, 'create').map((t) => t.name),
    ['create_issue'],
  )
})

test('servers a request names', () => {
  const servers = [
    { id: 'linear', name: 'Linear', preset: 'linear' },
    { id: 'atl', name: 'Work Jira', preset: 'atlassian' },
    { id: 'n', name: 'Notion' },
  ]
  assert.deepEqual(
    serversMentioned('add a bug to Linear for the login page', servers).map((s) => s.id),
    ['linear'],
  )
  assert.deepEqual(
    serversMentioned('what’s new in jira?', servers).map((s) => s.id),
    ['atl'],
  )
  assert.deepEqual(serversMentioned('linearly scale this', servers), [])
})

test('cards: plain words for tools and arguments', () => {
  assert.equal(plainName('create_issue'), 'Create issue')
  assert.equal(plainName('sendMessage'), 'Send message')
  const v = toolCallView('Linear', 'create_issue', { title: 'Login broken', team: 'WEB', empty: '', labels: ['bug'] }, { account: 'dana' })
  assert.deepEqual(
    v.fields.map((f) => f.label),
    ['Title', 'Team', 'Labels'],
  )
  assert.equal(v.action, 'Create issue')
  assert.equal(v.account, 'dana')
})

test('who is signed in', () => {
  assert.equal(accountFrom('{"login":"dana-s","id":3}'), 'dana-s')
  assert.equal(accountFrom('Signed in as Dana <Dana@Work.com>'), 'dana@work.com')
  assert.ok(isWhoAmI({ name: 'get_me', inputSchema: { type: 'object', properties: {} }, risky: false }))
  assert.ok(!isWhoAmI({ name: 'get_me', inputSchema: { type: 'object', required: ['x'] }, risky: false }))
})

test('form requests from a server: fields, typed answers, never passwords', () => {
  const f = elicitFields({
    type: 'object',
    properties: { team: { type: 'string', enum: ['web', 'ios'], enumNames: ['Web', 'iOS'] }, urgent: { type: 'boolean' }, estimate: { type: 'integer', title: 'Points' }, note: { type: 'string' } },
    required: ['team'],
  })!
  assert.deepEqual(
    f.map((x) => `${x.key}:${x.type}`),
    ['team:choice', 'urgent:bool', 'estimate:number', 'note:text'],
  )
  assert.equal(f[0].options?.[1].label, 'iOS')
  assert.equal(f[2].label, 'Points')
  assert.deepEqual(elicitContent(f, { team: 'ios', estimate: '3' }), { content: { team: 'ios', urgent: false, estimate: 3 } })
  assert.deepEqual(elicitContent(f, {}), { error: 'Team is needed.' })
  assert.deepEqual(elicitContent(f, { team: 'android' }), { error: 'Pick one for Team.' })
  assert.equal(elicitFields({ properties: { password: { type: 'string' } } }), null)
  assert.equal(elicitFields({ properties: { x: { type: 'string', format: 'password' } } }), null)
})
