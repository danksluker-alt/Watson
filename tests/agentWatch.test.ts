import assert from 'node:assert/strict'
import { test } from 'node:test'
import { appWatchers, controls, privateWhileWatched, usesMac, watchLine, type AgentWindow } from '../src/shared/agentWatch.ts'

const win = (o: Partial<AgentWindow>): AgentWindow => ({ bundleId: 'com.openai.chat', layer: 0, w: 800, h: 600, screenW: 1512, screenH: 982, ...o })

test('a normal chat window is not control; a floating overlay over the screen is', () => {
  assert.equal(controls(win({})), false)
  // ChatGPT's small floating chat bar: floating, but tiny.
  assert.equal(controls(win({ layer: 3, w: 680, h: 60 })), false)
  assert.equal(controls(win({ layer: 25, w: 1512, h: 982 })), true)
  // A title that says it, at any level.
  assert.equal(controls(win({ title: 'Skydive' })), true)
  assert.equal(controls(win({ title: 'Claude is using your computer' })), true)
  assert.equal(controls(win({ title: 'Computer use' })), true)
})

test('ChatGPT in control reads Skydive; others keep their names; unknown apps never count', () => {
  const list = appWatchers(
    [
      win({ layer: 25, w: 1512, h: 982 }),
      win({ bundleId: 'com.openai.codex', layer: 20, w: 1500, h: 950 }),
      win({ bundleId: 'com.example.zoom', layer: 25, w: 1512, h: 982 }),
    ],
    () => 5,
  )
  assert.deepEqual(
    list.map((w) => [w.id, w.name, w.mark, w.since]),
    [
      ['app:com.openai.chat', 'Skydive', 'ChatGPT', 5],
      ['app:com.openai.codex', 'Codex', 'ChatGPT', 5],
    ],
  )
  assert.equal(watchLine(list), '2 agents are controlling your Mac')
  assert.equal(watchLine(list.slice(0, 1)), 'Skydive is controlling your Mac')
})

test('computer-use tools of coding agents', () => {
  assert.ok(usesMac('computer'))
  assert.ok(usesMac('mcp__computer-use__left_click'))
  assert.ok(!usesMac('Bash'))
  assert.ok(!usesMac('mcp__github__create_issue'))
  // Only real control: never the agent's own browser pane, Chrome's extension, or a step that only looks.
  assert.ok(!usesMac('mcp__Claude_Browser__computer', { action: 'left_click' }))
  assert.ok(!usesMac('mcp__claude-in-chrome__computer', { action: 'left_click' }))
  assert.ok(!usesMac('mcp__computer-use__screenshot'))
  assert.ok(!usesMac('mcp__computer-use__request_access'))
  assert.ok(!usesMac('mcp__computer-use__app_screenshot'))
  assert.ok(!usesMac('computer', { action: 'screenshot' }))
  assert.ok(usesMac('computer', { action: 'left_click' }))
  assert.ok(usesMac('mcp__computer-use__app_click'))
  assert.ok(!usesMac('mcp__computer-use__computer_batch', { actions: [{ action: 'screenshot' }] }))
  assert.ok(usesMac('mcp__computer-use__computer_batch', { actions: [{ action: 'left_click' }, { action: 'screenshot' }] }))
})

test('a private app in front while an agent watches is a warning; with nobody watching it is not', () => {
  const w = appWatchers([win({ layer: 25, w: 1512, h: 982 })], () => 0)
  assert.equal(privateWhileWatched({ bundleId: 'com.1password.1password', app: '1Password' }, w), '1Password')
  assert.equal(privateWhileWatched({ bundleId: 'com.google.Chrome', app: 'Google Chrome', title: 'Chase Bank - Accounts' }, w), 'Google Chrome')
  assert.equal(privateWhileWatched({ bundleId: 'com.apple.TextEdit', app: 'TextEdit' }, w), undefined)
  assert.equal(privateWhileWatched({ bundleId: 'com.1password.1password', app: '1Password' }, []), undefined)
})

test('"stop Skydive" and friends pick who to stop; a bare stop or a timer never does', async () => {
  const { matchStopWatch } = await import('../src/shared/agentWatch.ts')
  const sky = { id: 'app:com.openai.chat', name: 'Skydive', mark: 'ChatGPT', source: 'app' as const, bundleId: 'com.openai.chat', since: 0 }
  const claude = { id: 'app:com.anthropic.claudefordesktop', name: 'Claude', mark: 'Claude', source: 'app' as const, bundleId: 'com.anthropic.claudefordesktop', since: 0 }
  assert.equal(matchStopWatch('Stop Skydive', [sky])?.id, sky.id)
  assert.equal(matchStopWatch('stop chatgpt please', [sky, claude])?.id, sky.id)
  assert.equal(matchStopWatch('Hey Watson, stop Claude.', [sky, claude])?.id, claude.id)
  assert.equal(matchStopWatch('stop the agent', [sky])?.id, sky.id)
  assert.equal(matchStopWatch('take back control', [sky])?.id, sky.id)
  assert.equal(matchStopWatch('stop it', [sky])?.id, sky.id)
  assert.equal(matchStopWatch('stop it', [sky, claude]), null)
  assert.equal(matchStopWatch('stop', [sky]), null)
  assert.equal(matchStopWatch('stop the timer', [sky]), null)
  assert.equal(matchStopWatch('stop Skydive', []), null)
})

test('a normal chat titled like control never lights the watch; the same words on a floating window do', () => {
  assert.equal(controls(win({ title: 'Agent mode setup' })), false)
  assert.equal(controls(win({ title: 'Staying in control of stress' })), false)
  assert.equal(controls(win({ title: 'Agent mode', layer: 3 })), true)
  assert.equal(controls(win({ title: 'Skydive · booking a table' })), true)
})
