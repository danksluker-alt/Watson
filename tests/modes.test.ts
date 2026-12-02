import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BUILTIN_MODES, customMode, exportMode, importMode, matchModeCommand, MAX_PROMPT_WORDS, modePromptLine } from '../src/shared/modes.ts'

const words = (s: string) => s.split(/\s+/).filter(Boolean).length

test('the built-in starters are all there, each short enough for the prompt', () => {
  const names = BUILTIN_MODES.map((m) => m.name)
  for (const n of ['Study Buddy', 'Language Tutor', 'Pitch Practice', 'Hard Conversation', 'Quiz Night', 'On the Move', 'Inbox Zero', 'Life Admin']) assert.ok(names.includes(n), n)
  for (const m of BUILTIN_MODES) {
    assert.ok(words(m.prompt) <= MAX_PROMPT_WORDS, `${m.name}: ${words(m.prompt)} words`)
    assert.ok(m.opener && m.description && m.shape && /^#[0-9a-f]{6}$/i.test(m.color), m.name)
  }
  assert.equal(new Set(BUILTIN_MODES.map((m) => m.shape)).size, BUILTIN_MODES.length, 'each mode has its own shape')
})

test('the prompt line is stable for a mode and empty with none', () => {
  const m = BUILTIN_MODES.find((x) => x.id === 'inbox-zero')!
  const line = modePromptLine(m)
  assert.equal(line, modePromptLine({ ...m }))
  assert.match(line, /^Mode: Inbox Zero\. /)
  assert.match(line, /Lean on these tools: mail, add_reminder\./)
  assert.equal(modePromptLine(null), '')
})

test('a long description of your own is clipped to the word limit', () => {
  const long = Array.from({ length: 300 }, (_, i) => `word${i}`).join(' ')
  const m = customMode('Chef', long)
  assert.ok(words(m.prompt) <= MAX_PROMPT_WORDS + 1)
  assert.ok(words(modePromptLine(m)) < MAX_PROMPT_WORDS + 25)
  assert.ok(m.custom && m.id === 'my-chef')
  assert.equal(customMode('Chef', 'x', ['my-chef']).id, 'my-chef-2')
  assert.throws(() => customMode('Empty', '  '))
})

test('export then import gives the same mode back, as your own', () => {
  const src = BUILTIN_MODES.find((x) => x.id === 'quiz-night')!
  const back = importMode(exportMode(src))
  for (const k of ['name', 'prompt', 'opener', 'shape', 'color', 'followUp', 'live'] as const) assert.deepEqual(back[k], src[k], k)
  assert.ok(back.custom && back.id.startsWith('my-'))
})

test('an imported file is checked: bad fields are dropped, not trusted', () => {
  assert.throws(() => importMode('not json'))
  assert.throws(() => importMode(JSON.stringify({ kind: 'other', mode: {} })))
  const m = importMode(JSON.stringify({ kind: 'watson-mode', version: 1, mode: { name: 'X'.repeat(200), prompt: 'Be a pirate.', shape: 'banana', color: 'red', pace: 9, tools: ['mail', 'rm -rf /', 3] } }))
  assert.equal(m.name.length, 40)
  assert.equal(m.shape, 'sphere')
  assert.match(m.color, /^#[0-9a-f]{6}$/i)
  assert.equal(m.pace, 1.25)
  assert.deepEqual(m.tools, ['mail'])
})

test('switching by voice is matched here, without the model', () => {
  const all = BUILTIN_MODES
  assert.equal((matchModeCommand('Start Study Buddy', all) as { mode: { id: string } }).mode.id, 'study-buddy')
  assert.equal((matchModeCommand('switch to quiz night mode.', all) as { mode: { id: string } }).mode.id, 'quiz-night')
  assert.equal((matchModeCommand("Let's do pitch practice", all) as { mode: { id: string } }).mode.id, 'pitch-practice')
  assert.deepEqual(matchModeCommand('Stop the mode', all), { action: 'stop' })
  assert.deepEqual(matchModeCommand('stop study buddy', all), { action: 'stop' })
  assert.deepEqual(matchModeCommand('exit quiz night mode', all), { action: 'stop' })
  assert.equal(matchModeCommand('start a timer for 10 minutes', all), null)
  assert.equal((matchModeCommand('Study buddy mode', all) as { mode: { id: string } }).mode.id, 'study-buddy')
  assert.equal((matchModeCommand('Hey Watson, put me in quiz night mode please', all) as { mode: { id: string } }).mode.id, 'quiz-night')
  assert.equal(matchModeCommand('dark mode', all), null)
  assert.equal(matchModeCommand('stop the music', all), null)
})
