import { test } from 'node:test'
import assert from 'node:assert/strict'
import { captureQuestion, capturePrompt, captureSuggestion, clock12, defaultInstruction, parseCapture, REPORT, reportTitle } from '../src/shared/capture.ts'

const at = (y: number, mo: number, d: number, h: number, mi: number) => new Date(y, mo, d, h, mi).getTime()

test('report-like requests and their titles', () => {
  assert.ok(REPORT.test('write my shift report from these notes'))
  assert.ok(REPORT.test('can you make a tutoring report for today'))
  assert.ok(REPORT.test('a report for my shift please'))
  assert.ok(!REPORT.test('what is the weather report'))
  assert.equal(reportTitle('write my shift report'), 'Shift report')
  assert.equal(reportTitle('make a tutoring report'), 'Tutoring report')
  assert.equal(reportTitle('a summary of my day'), 'Day summary')
})

test('offered after two different days, at the usual time, once', () => {
  const turns = [
    { you: 'write my shift report', at: at(2026, 11, 1, 15, 28) },
    { you: 'hi', at: at(2026, 11, 2, 9, 0) },
    { you: 'shift report please, I tutored three people', at: at(2026, 11, 3, 15, 41) },
  ]
  const now = at(2026, 11, 3, 15, 45)
  assert.deepEqual(captureSuggestion(turns, now, [], []), { title: 'Shift report', time: '15:40', repeat: 'weekdays', days: 2 })
  assert.equal(captureSuggestion(turns.slice(0, 1), now, [], []), null)
  assert.equal(captureSuggestion(turns, now, ['shift report'], []), null)
  assert.equal(captureSuggestion(turns, now, [], ['Shift report']), null)
})

test('the spec, the question and what the AI is asked', () => {
  const spec = parseCapture(JSON.stringify({ title: 'Shift report', question: 'Shift report today, sir?', agent: 'chatgpt-work', chat: 'format tutoring report', instruction: defaultInstruction('Shift report') }))!
  assert.equal(spec.agent, 'chatgpt-work')
  assert.equal(parseCapture('not json'), null)
  assert.equal(captureQuestion('Shift report', 'sir'), 'Shift report today, sir?')
  assert.equal(captureQuestion('Shift report', 'name', 'Daniel Araujo'), 'Shift report today, Daniel?')
  const p = capturePrompt(spec, '  I helped two elders with grammar ')
  assert.ok(p.includes('bullet points') && p.includes('I helped two elders with grammar') && p.endsWith('nothing before or after it.'))
  assert.equal(clock12('15:40'), '3:40 pm')
  assert.equal(clock12('09:05'), '9:05 am')
})
