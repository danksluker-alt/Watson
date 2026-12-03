#!/usr/bin/env node
// A stand-in for Claude Code (`claude`) in e2e runs (WATSON_CLAUDE_BIN): answers `auth status`, and for
// `-p` runs prints stream-json like the real one. It calls Watson's tools straight over Watson's plan
// socket (the address and token the MCP config carries), as the real one would through planTools.js.
import fs from 'node:fs'
import net from 'node:net'

const args = process.argv.slice(2)
const log = process.env.WATSON_FAKE_CLAUDE_LOG
if (args[0] === 'auth') {
  if (args[1] === 'status') console.log(JSON.stringify({ loggedIn: true, authMethod: 'claude.ai' }))
  process.exit(0)
}
const arg = (name) => args[args.indexOf(name) + 1]
const mcp = JSON.parse(arg('--mcp-config') || '{"mcpServers":{}}')
const w = mcp.mcpServers?.watson?.env ?? {}
let prompt = ''
const bornAt = Date.now()
let promptAt = 0
process.stdin.setEncoding('utf8')
process.stdin.on('data', (d) => (prompt += d))
process.stdin.on('end', () => {
  promptAt = Date.now()
  void run()
})

function call(op, tool, toolArgs) {
  return new Promise((resolve, reject) => {
    const c = net.createConnection(w.WATSON_PLAN_SOCK)
    let buf = ''
    c.setEncoding('utf8')
    c.on('connect', () => c.write(`${JSON.stringify({ token: w.WATSON_PLAN_TOKEN, id: 1, op, tool, args: toolArgs })}\n`))
    c.on('data', (d) => {
      buf += d
      if (buf.includes('\n')) {
        c.end()
        resolve(JSON.parse(buf))
      }
    })
    c.on('error', reject)
  })
}

const out = (o) => process.stdout.write(`${JSON.stringify(o)}\n`)
const say = (text) => {
  out({ type: 'stream_event', event: { type: 'message_start' } })
  for (const piece of text.match(/.{1,12}/g) ?? []) out({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: piece } } })
  out({ type: 'assistant', message: { content: [{ type: 'text', text }] } })
}

async function run() {
  if (log) fs.appendFileSync(log, `${JSON.stringify({ model: arg('--model'), tools: Boolean(w.WATSON_PLAN_TOKEN), prompt: prompt.slice(-300), system: (arg('--system-prompt') || '').slice(0, 40), waitedMs: promptAt - bornAt })}\n`)
  const user = prompt.split('</earlier_conversation>').pop().toLowerCase()
  let answer = 'Here is an answer from your Claude plan.'
  if (w.WATSON_PLAN_TOKEN && user.includes('remind me')) {
    const list = await call('list')
    if (!list.tools.some((t) => t.name === 'add_reminder')) answer = 'No reminder tool.'
    else {
      out({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'mcp__watson__add_reminder', input: { title: 'Call Grandma' } }] } })
      const r = await call('call', 'add_reminder', { title: 'Call Grandma' })
      answer = r.ok ? 'Done, I added Call Grandma to your reminders.' : `It failed: ${r.error}`
    }
  } else if (/you sort a person|output json/i.test(arg('--system-prompt') || '')) {
    answer = '{"items":[]}'
  }
  say(answer)
  out({ type: 'result', subtype: 'success', is_error: false, result: answer })
}
