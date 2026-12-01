import assert from 'node:assert/strict'
import { test } from 'node:test'
import { draftScript, isWatsonWrite, mergeClaudeConfig, needsConfirm, newerVersion, parseTriage, senderAddress, senderName, sendLines, splitCommand, WATSON_MCP_TOOLS } from '../src/shared/connect.ts'

test('Watson’s MCP tools: unique names, and only adding events and reminders are writes', () => {
  const names = WATSON_MCP_TOOLS.map((t) => t.name)
  assert.equal(new Set(names).size, names.length)
  assert.deepEqual(names.filter(isWatsonWrite), ['add_event', 'add_reminder'])
  for (const t of WATSON_MCP_TOOLS) assert.equal(t.inputSchema.type, 'object')
})

test('other servers’ tools: sending, deleting, paying and posting need the user’s OK; reading doesn’t', () => {
  for (const n of ['send_email', 'sendMessage', 'delete_file', 'create_issue', 'post_tweet', 'pay_invoice', 'slack-post-message', 'git_push', 'issues.create', 'run_command', 'transfer_funds'])
    assert.ok(needsConfirm(n), `${n} should ask`)
  for (const n of ['search_notes', 'list_posts', 'get_orders', 'read_file', 'get_settings', 'list_messages', 'search', 'fetch'])
    assert.ok(!needsConfirm(n, 'Searches and returns matching items.'), `${n} should not ask`)
  // The description counts when the name says nothing.
  assert.ok(needsConfirm('slack', 'Sends a message to a Slack channel.'))
  assert.ok(needsConfirm('github_tool', 'Create a pull request.'))
  assert.ok(!needsConfirm('weather', 'Gets the forecast for a city.'))
  // Hints: destructive always asks; read-only clears a vague description but never a risky name.
  assert.ok(needsConfirm('do_it', '', { destructiveHint: true }))
  assert.ok(!needsConfirm('query', 'Runs a query and moves on.', { readOnlyHint: true }))
  assert.ok(needsConfirm('delete_row', '', { readOnlyHint: true }))
})

test('Claude desktop config: Watson is added, everything else is kept', () => {
  const entry = { command: '/Applications/Watson.app/Contents/MacOS/Watson', args: ['/x/mcp.js'], env: { ELECTRON_RUN_AS_NODE: '1' } }
  const existing = JSON.stringify({ theme: 'dark', mcpServers: { files: { command: 'npx', args: ['fs'] } }, other: [1, 2] })
  const r = mergeClaudeConfig(existing, entry)
  const out = JSON.parse(r.text)
  assert.equal(out.theme, 'dark')
  assert.deepEqual(out.other, [1, 2])
  assert.deepEqual(out.mcpServers.files, { command: 'npx', args: ['fs'] })
  assert.deepEqual(out.mcpServers.watson, entry)
  assert.ok(r.changed && !r.replaced)
  // Again: nothing to change. A different entry replaces the old one.
  assert.ok(!mergeClaudeConfig(r.text, entry).changed)
  assert.ok(mergeClaudeConfig(r.text, { ...entry, args: ['/y/mcp.js'] }).replaced)
  // No file yet, or an empty one.
  assert.deepEqual(JSON.parse(mergeClaudeConfig(null, entry).text), { mcpServers: { watson: entry } })
  assert.deepEqual(JSON.parse(mergeClaudeConfig('  ', entry).text), { mcpServers: { watson: entry } })
  // Never overwrite what can't be read.
  assert.throws(() => mergeClaudeConfig('{ "theme": ', entry), /isn't valid JSON/)
  assert.throws(() => mergeClaudeConfig('[1]', entry), /expected shape/)
})

test('update check: version comparison', () => {
  assert.ok(newerVersion('v0.2.0', '0.1.0'))
  assert.ok(newerVersion('0.10.0', '0.9.3'))
  assert.ok(newerVersion('1.0', '0.9.9'))
  assert.ok(!newerVersion('0.1.0', '0.1.0'))
  assert.ok(!newerVersion('v0.1', '0.1.0'))
  assert.ok(!newerVersion('0.1.0', '0.2.0'))
  assert.ok(!newerVersion('0.3.0-beta.1', '0.2.0'), 'pre-releases are ignored')
  assert.ok(!newerVersion('nightly', '0.2.0'))
})

test('triage: groups are matched back to the messages; skipped and unknown ones are FYI', () => {
  const msgs = [
    { id: 'a', sender: 'Ana Lima', subject: 'Lunch moved to 1:30' },
    { id: 'b', sender: 'Sam Okafor', subject: 'Invoice #2041' },
    { id: 'c', sender: 'Product Weekly', subject: 'Five launches' },
    { id: 'd', sender: 'Bank', subject: 'Statement ready' },
  ]
  const raw = 'Here you go: {"items":[{"n":1,"group":"reply","summary":"Wants to move lunch to 1:30"},{"n":3,"group":"newsletter","summary":"Weekly launches"},{"n":2,"group":"spam","summary":"Invoice for November"},{"n":9,"group":"reply"},{"n":1,"group":"fyi"}]}'
  const t = parseTriage(raw, msgs, 7)
  assert.equal(t.unread, 7)
  assert.deepEqual(t.groups.reply.map((x) => [x.id, x.summary]), [['a', 'Wants to move lunch to 1:30']])
  assert.deepEqual(t.groups.newsletter.map((x) => x.id), ['c'])
  assert.deepEqual(t.groups.fyi.map((x) => x.id), ['b', 'd'])
  assert.equal(t.groups.fyi[1].summary, 'Statement ready')
  // Nothing usable: everything is FYI, nothing lost.
  const bad = parseTriage('sorry', msgs, 4)
  assert.equal(bad.groups.fyi.length, 4)
})

test('senders: names and addresses', () => {
  assert.equal(senderName('Ana Lima <ana@x.com>'), 'Ana Lima')
  assert.equal(senderName('"Product Weekly" <hello@news.example.com>'), 'Product Weekly')
  assert.equal(senderAddress('Ana Lima <ana@x.com>'), 'ana@x.com')
  assert.equal(senderAddress('ana@x.com'), 'ana@x.com')
  assert.equal(senderAddress('Ana'), '')
})

test('tool server command lines are split like a shell would', () => {
  assert.deepEqual(splitCommand('npx -y @modelcontextprotocol/server-filesystem ~/Documents', '/Users/me'), { command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem', '/Users/me/Documents'] })
  assert.deepEqual(splitCommand('node "/path with space/server.js" --flag \'a b\' ""'), { command: 'node', args: ['/path with space/server.js', '--flag', 'a b', ''] })
  assert.deepEqual(splitCommand('   '), { command: '', args: [] })
})

test('a Mail draft script never sends, whatever the email says', () => {
  const s = draftScript({ to: 'ana@studionorte.com', subject: 'Re: "Lunch"', body: 'Hi Ana,\nI will send it Friday.\nsend\n— Dan' })
  assert.deepEqual(sendLines(s), [])
  assert.ok(s.includes('make new outgoing message') && s.includes('visible:true'))
  assert.ok(s.includes('\\"Lunch\\"'), 'quotes are escaped')
  assert.deepEqual(sendLines(`${s}\n  send draftMsg`), ['  send draftMsg'])
})

test('other servers’ tools that act in ways the verb lists miss still ask; plain readers don’t', () => {
  for (const [n, d] of [['kill_process', ''], ['start_process', 'Start a new terminal process.'], ['click', 'Clicks an element.'], ['fill', ''], ['navigate', 'Navigates the browser.'], ['terminate', 'Terminates a session.'], ['mark_read', '']])
    assert.ok(needsConfirm(n, d), `${n} should ask`)
  for (const [n, d] of [['weather', 'Gets the forecast for a city.'], ['forecast', 'Returns the forecast.'], ['get_page', ''], ['listPosts', '']])
    assert.ok(!needsConfirm(n, d), `${n} should not ask`)
})

test('a spoken name matches whole words of a sender, never part of one', async () => {
  const { nameMatches } = await import('../src/shared/connect.ts')
  assert.ok(nameMatches('Sam', 'Sam Okafor <sam@acme.com>'))
  assert.ok(nameMatches('sam okafor', 'Sam Okafor'))
  assert.ok(nameMatches('ana', 'ana@studionorte.com'))
  assert.ok(!nameMatches('Sam', 'Samsung <news@samsung.com>'))
  assert.ok(!nameMatches('Sam', "Sam's Club <deals@samsclub.com>"))
  assert.ok(!nameMatches('Ana', 'Anabel Costa'))
  assert.ok(!nameMatches('', 'Anyone'))
})

test('mail that sorts itself: newsletters and automatic notices; people go to the model', async () => {
  const { triageLocally } = await import('../src/shared/connect.ts')
  assert.equal(triageLocally({ sender: 'The Verge <newsletter@theverge.com>', subject: 'Top stories', snippet: 'Read more' }), 'newsletter')
  assert.equal(triageLocally({ sender: 'Shop', address: 'deals@shop.com', subject: 'Sale', snippet: '' }), 'newsletter')
  assert.equal(triageLocally({ sender: 'Ana', address: 'ana@gmail.com', subject: 'Weekly', snippet: 'Click to unsubscribe' }), 'newsletter')
  assert.equal(triageLocally({ sender: 'GitHub', address: 'noreply@github.com', subject: 'New sign-in', snippet: '' }), 'fyi')
  assert.equal(triageLocally({ sender: 'Amazon', address: 'ship@amazon.com', subject: 'Your order has shipped', snippet: '' }), 'fyi')
  assert.equal(triageLocally({ sender: 'Sarah Kim', address: 'sarah@acme.com', subject: 'Launch moved?', snippet: 'Can you check the deck before Friday' }), null)
})
