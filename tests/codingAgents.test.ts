import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  applyLine,
  claudeAppLimits,
  claudeUsageLimits,
  describeTool,
  finishedLine,
  isWorking,
  limitsNote,
  newSession,
  requestText,
  STEPS,
  systemNote,
  totalTokens,
  windowLabel,
} from '../src/shared/codingAgents.ts'

const T0 = Date.parse('2026-12-02T10:00:00Z')
const iso = (ms: number) => new Date(T0 + ms).toISOString()

test('Claude Code: a request opens a turn, end_turn closes it; tokens counted once per message', () => {
  const s = newSession('claude-code', 'abc', '/Users/dana/.claude/projects/-Users-dana-Developer-Watson/abc.jsonl')
  assert.equal(s.project, 'Watson')
  const e1 = applyLine(s, { type: 'user', cwd: '/Users/dana/Developer/Watson', timestamp: iso(0), message: { role: 'user', content: 'Fix the failing setup test' } }, T0)
  assert.deepEqual(
    e1.events.map((e) => e.type),
    ['began'],
  )
  assert.equal(s.task, 'Fix the failing setup test')
  // Tool results and sidechains don't open new turns.
  applyLine(s, { type: 'user', timestamp: iso(1000), message: { content: [{ type: 'tool_result', content: 'ok' }] } }, T0)
  applyLine(s, { type: 'user', isSidechain: true, timestamp: iso(2000), message: { content: 'subagent prompt' } }, T0)
  const usage = { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 20 }
  applyLine(s, { type: 'assistant', requestId: 'r1', timestamp: iso(3000), message: { id: 'm1', model: 'claude-opus-5-5', usage, content: [] } }, T0)
  applyLine(s, { type: 'assistant', requestId: 'r1', timestamp: iso(3000), message: { id: 'm1', model: 'claude-opus-5-5', usage, content: [] } }, T0)
  assert.equal(totalTokens(s.tokens), 135)
  assert.ok(isWorking(s, T0 + 4000))
  const e2 = applyLine(s, { type: 'assistant', requestId: 'r2', timestamp: iso(200_000), message: { id: 'm2', stop_reason: 'end_turn', usage: { output_tokens: 1 } } }, T0)
  assert.deepEqual(e2.events, [{ type: 'ended', at: T0 + 200_000, aborted: false }])
  assert.equal(finishedLine(s, e2.events[0], T0, T0 + 201_000), 'Claude Code finished in Watson after 3 minutes.')
  // Too old to be news, or too short:
  assert.equal(finishedLine(s, e2.events[0], T0, T0 + 20 * 60_000), null)
  assert.equal(finishedLine(s, e2.events[0], T0 + 190_000, T0 + 201_000), null)
})

test('Claude Code: an interruption ends the turn without a notice; commands are not requests', () => {
  const s = newSession('claude-code', 'x', '/h/.claude/projects/-a-b/x.jsonl')
  applyLine(s, { type: 'user', timestamp: iso(0), message: { content: '<command-name>/clear</command-name>' } }, T0)
  assert.equal(s.working, false)
  applyLine(s, { type: 'user', timestamp: iso(0), message: { content: 'Refactor it' } }, T0)
  const e = applyLine(s, { type: 'user', timestamp: iso(90_000), message: { content: [{ type: 'text', text: '[Request interrupted by user]' }] } }, T0)
  assert.deepEqual(
    e.events.map((x) => x.type),
    ['ended'],
  )
  assert.equal(finishedLine(s, e.events[0], T0, T0 + 91_000), null)
})

test('Codex: tasks, tokens and plan limits from token_count', () => {
  const s = newSession('codex', 'r', '/h/.codex/sessions/2026/12/02/rollout-r.jsonl')
  applyLine(s, { type: 'session_meta', payload: { id: 'r', cwd: '/Users/dana/site' } }, T0)
  assert.equal(s.project, 'site')
  applyLine(s, { type: 'event_msg', timestamp: iso(0), payload: { type: 'user_message', message: 'Add dark mode' } }, T0)
  applyLine(s, { type: 'event_msg', timestamp: iso(0), payload: { type: 'task_started' } }, T0)
  assert.ok(s.working && s.task === 'Add dark mode')
  const r = applyLine(
    s,
    {
      type: 'event_msg',
      timestamp: iso(5000),
      payload: {
        type: 'token_count',
        info: { total_token_usage: { input_tokens: 1000, cached_input_tokens: 400, output_tokens: 50, reasoning_output_tokens: 10 } },
        rate_limits: { primary: { used_percent: 91, window_minutes: 300, resets_at: (T0 + 3600_000) / 1000 }, secondary: { used_percent: 40, window_minutes: 10080 } },
      },
    },
    T0,
  )
  assert.deepEqual(s.tokens, { input: 600, output: 60, cacheRead: 400, cacheWrite: 0 })
  assert.deepEqual(r.limits, [
    { label: '5-hour', usedPercent: 91, resetsAt: T0 + 3600_000, windowMinutes: 300 },
    { label: 'Weekly', usedPercent: 40, windowMinutes: 10080 },
  ])
  const end = applyLine(s, { type: 'event_msg', timestamp: iso(120_000), payload: { type: 'task_complete' } }, T0)
  assert.equal(end.events[0].type, 'ended')
})

test('Cursor and Copilot turns', () => {
  const c = newSession('cursor', 'k', '/h/.cursor/projects/Users-dana-app/agent-transcripts/k.jsonl')
  assert.equal(c.project, 'app')
  applyLine(c, { role: 'user', message: { content: [{ type: 'text', text: 'Write tests' }] } }, T0)
  assert.ok(c.working)
  applyLine(c, { type: 'turn_ended', status: 'completed' }, T0 + 1000)
  assert.ok(!c.working)
  const p = newSession('copilot', 'z', '/h/.copilot/session-state/z/events.jsonl')
  applyLine(p, { type: 'session.start', data: { cwd: '/w/api' } }, T0)
  applyLine(p, { type: 'user.message', data: { content: 'Bump deps' } }, T0)
  assert.ok(p.working && p.project === 'api')
  applyLine(p, { type: 'abort' }, T0)
  assert.ok(!p.working)
})

test('a turn silent for 10 minutes no longer counts as working', () => {
  const s = newSession('codex', 'r', 'x')
  applyLine(s, { type: 'event_msg', timestamp: iso(0), payload: { type: 'task_started' } }, T0)
  assert.ok(isWorking(s, T0 + 60_000))
  assert.ok(!isWorking(s, T0 + 11 * 60_000))
})

test('plan limits from Claude: the app’s history file and Claude Code’s usage answer', () => {
  assert.deepEqual(
    claudeAppLimits(
      JSON.stringify({
        samples: [
          { t: 1, u: { fh: 0.2, sd: 0.1 } },
          { t: 2, u: { fh: 0.93, sd: 0.5 } },
        ],
      }),
      3,
    ),
    [
      { label: '5-hour', usedPercent: 93, windowMinutes: 300 },
      { label: 'Weekly', usedPercent: 50, windowMinutes: 10080 },
    ],
  )
  assert.deepEqual(claudeAppLimits('nope'), [])
  // Too old: the five-hour window has reset since; the weekly one still counts.
  const T = Date.parse('2026-12-02T12:00:00Z')
  assert.deepEqual(
    claudeAppLimits(JSON.stringify({ samples: [{ t: T - 6 * 3600_000, u: { fh: 0.95, sd: 0.4 } }] }), T).map((l) => l.label),
    ['Weekly'],
  )
  const u = claudeUsageLimits({ rate_limits: { five_hour: { utilization: 88, resets_at: '2026-12-02T12:00:00Z' }, seven_day: { utilization: 0.3 }, seven_day_opus: null } }, T0)
  assert.deepEqual(u, [
    { label: '5-hour', usedPercent: 88, windowMinutes: 300, resetsAt: Date.parse('2026-12-02T12:00:00Z') },
    { label: 'Weekly', usedPercent: 30, windowMinutes: 10080 },
  ])
  assert.equal(windowLabel(1440, 'x'), '1-day')
})

test('the model hears about limits only when one is nearly used up', () => {
  const fmt = () => '3:40 PM'
  assert.equal(limitsNote({ claude: [{ label: '5-hour', usedPercent: 40 }] }, T0, fmt), '')
  assert.match(
    limitsNote({ claude: [{ label: '5-hour', usedPercent: 93, resetsAt: T0 + 1000 }] }, T0, fmt),
    /^Claude's plan is at 93% of its 5-hour limit, resetting at 3:40 PM\. For a hand-off, prefer another AI/,
  )
  // A window that already reset doesn't count.
  assert.equal(limitsNote({ codex: [{ label: '5-hour', usedPercent: 99, resetsAt: T0 - 1 }] }, T0, fmt), '')
})

test('Claude Code: app notes read as plain words, and the turn keeps its request', () => {
  assert.equal(
    systemNote('<task-notification><task-id>b1</task-id><status>completed</status><summary>Background command "npm test" completed (exit code 0)</summary></task-notification>'),
    'Background task finished: "npm test" completed (exit code 0)',
  )
  assert.equal(systemNote('<task-notification><status>failed</status></task-notification>'), 'Background task failed')
  assert.equal(systemNote('<system-reminder>be brief</system-reminder>'), '')
  assert.equal(systemNote('<system-reminder>x</system-reminder> Fix the pill'), null)
  assert.equal(systemNote('Fix the pill'), null)
  assert.equal(requestText('<system-reminder>x</system-reminder> Fix the pill'), 'Fix the pill')

  const s = newSession('claude-code', 'n', '/h/.claude/projects/-a-Watson/n.jsonl')
  applyLine(s, { type: 'user', timestamp: iso(0), message: { content: 'Polish the agents room' } }, T0)
  applyLine(s, { type: 'assistant', requestId: 'r', timestamp: iso(1000), message: { id: 'a', stop_reason: 'end_turn', content: [{ type: 'text', text: 'Done.' }] } }, T0)
  const e = applyLine(
    s,
    { type: 'user', timestamp: iso(2000), message: { content: '<task-notification><status>completed</status><summary>Background command "e2e" completed</summary></task-notification>' } },
    T0,
  )
  assert.deepEqual(
    e.events.map((x) => x.type),
    ['began'],
  )
  assert.equal(s.task, 'Polish the agents room')
  assert.ok(!s.task?.includes('<'))
  assert.equal(s.steps?.at(-1)?.text, 'Background task finished: "e2e" completed')
  // A session that only ever got a notification still reads as words.
  const t = newSession('claude-code', 'm', 'x')
  applyLine(t, { type: 'user', timestamp: iso(0), message: { content: '<task-notification><status>completed</status></task-notification>' } }, T0)
  assert.equal(t.task, 'Background task finished')
})

test('the activity feed: tools as short lines, thinking, the last words, a new request starts fresh', () => {
  assert.equal(describeTool('Edit', { file_path: '/a/src/main/brain.ts' }), 'Editing brain.ts')
  assert.equal(describeTool('Bash', { command: 'cd /a && npm test' }), 'Running npm test')
  assert.equal(describeTool('Bash', { command: 'x', description: 'Run the unit tests' }), 'Run the unit tests')
  assert.equal(describeTool('Grep', { pattern: 'pickModel' }), 'Searching for pickModel')
  assert.equal(describeTool('mcp__github__list_prs', {}), 'Using github')
  assert.equal(describeTool('shell', { command: ['bash', '-lc', 'cargo build'] }), 'Running cargo build')

  const s = newSession('claude-code', 'f', 'x')
  applyLine(s, { type: 'user', timestamp: iso(0), message: { content: 'Fix it' } }, T0)
  applyLine(s, { type: 'assistant', requestId: 'r1', timestamp: iso(1), message: { id: 'a1', content: [{ type: 'thinking', thinking: '…' }] } }, T0)
  applyLine(s, { type: 'assistant', requestId: 'r1', timestamp: iso(2), message: { id: 'a1', content: [{ type: 'text', text: 'Looking at the pill first.' }] } }, T0)
  applyLine(s, { type: 'assistant', requestId: 'r1', timestamp: iso(3), message: { id: 'a1', content: [{ type: 'tool_use', name: 'Read', input: { file_path: '/a/pill.tsx' } }] } }, T0)
  applyLine(s, { type: 'assistant', requestId: 'r1', timestamp: iso(4), message: { id: 'a1', content: [{ type: 'tool_use', name: 'Read', input: { file_path: '/a/pill.tsx' } }] } }, T0)
  assert.deepEqual(
    s.steps?.map((x) => x.text),
    ['Thinking', 'Reading pill.tsx'],
  )
  assert.equal(s.said, 'Looking at the pill first.')
  for (let i = 0; i < 10; i++)
    applyLine(s, { type: 'assistant', requestId: `q${i}`, timestamp: iso(10 + i), message: { id: `b${i}`, content: [{ type: 'tool_use', name: 'Read', input: { file_path: `/f${i}.ts` } }] } }, T0)
  assert.equal(s.steps?.length, STEPS)
  applyLine(s, { type: 'user', timestamp: iso(100), message: { content: 'Now the dashboard' } }, T0)
  assert.deepEqual(s.steps, [])
  assert.equal(s.said, undefined)

  const c = newSession('codex', 'c', 'x')
  applyLine(c, { type: 'event_msg', timestamp: iso(0), payload: { type: 'user_message', message: 'Add tests' } }, T0)
  applyLine(c, { type: 'response_item', timestamp: iso(1), payload: { type: 'function_call', name: 'shell', arguments: JSON.stringify({ command: ['bash', '-lc', 'npm test'] }) } }, T0)
  applyLine(c, { type: 'event_msg', timestamp: iso(2), payload: { type: 'agent_message', message: 'All green.' } }, T0)
  assert.deepEqual(
    c.steps?.map((x) => x.text),
    ['Running npm test'],
  )
  assert.equal(c.said, 'All green.')
})

test('a Claude Code question waits for you until its log moves on, and says where it runs', () => {
  const s = newSession('claude-code', 'x1', '/tmp/x1.jsonl')
  const t = '2026-12-11T20:00:00.000Z'
  applyLine(s, { type: 'user', entrypoint: 'claude-desktop', cwd: '/Users/me/Watson', timestamp: t, message: { role: 'user', content: 'fix the notch' } }, 0)
  applyLine(s, { type: 'assistant', timestamp: t, message: { id: 'm1', content: [{ type: 'tool_use', name: 'AskUserQuestion', input: { questions: [{ question: 'May I restart Watson?', options: [{ label: 'Yes, restart it' }, { label: 'Not now' }] }] } }] } }, 0)
  assert.equal(s.app, 'claude-desktop')
  assert.equal(s.waiting?.question, 'May I restart Watson?')
  assert.deepEqual(s.waiting?.options, ['Yes, restart it', 'Not now'])
  // The answer comes back as the tool's result: no longer waiting.
  applyLine(s, { type: 'user', timestamp: t, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'u1', content: 'Yes' }] } }, 0)
  assert.equal(s.waiting, undefined)
  // A plan to approve waits too; other tools don't.
  applyLine(s, { type: 'assistant', timestamp: t, message: { id: 'm2', content: [{ type: 'tool_use', name: 'Bash', input: { command: 'ls' } }] } }, 0)
  assert.equal(s.waiting, undefined)
  applyLine(s, { type: 'assistant', timestamp: t, message: { id: 'm3', content: [{ type: 'tool_use', name: 'ExitPlanMode', input: {} }] } }, 0)
  assert.match(s.waiting?.question ?? '', /plan/)
})

test('Claude Code: the chat title (yours wins over Claude’s own) names the finished work', () => {
  const s = newSession('claude-code', 't', '/h/.claude/projects/-a-Watson/t.jsonl')
  applyLine(s, { type: 'user', cwd: '/a/Watson', timestamp: iso(0), message: { content: 'Fix it' } }, T0)
  applyLine(s, { type: 'ai-title', aiTitle: 'Fix the notch fold' }, T0)
  assert.equal(s.title, 'Fix the notch fold')
  applyLine(s, { type: 'custom-title', customTitle: 'Watson setup' }, T0)
  applyLine(s, { type: 'ai-title', aiTitle: 'Something else' }, T0)
  assert.equal(s.title, 'Watson setup')
  const e = applyLine(s, { type: 'assistant', requestId: 'r', timestamp: iso(200_000), message: { id: 'm', stop_reason: 'end_turn' } }, T0)
  assert.equal(finishedLine(s, e.events[0], T0, T0 + 201_000), 'Claude Code finished “Watson setup” after 3 minutes.')
})
