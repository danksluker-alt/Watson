import assert from 'node:assert/strict'
import { test } from 'node:test'
import { matchRecordCommand, notesHtml, placeFrom, recordingTitle, styleFrom, summaryPrompt, transcriptText, duration, fileTitle } from '../src/shared/recording.ts'

test('spoken record commands', () => {
  assert.deepEqual(matchRecordCommand('Record this lecture'), { action: 'start', kind: 'lecture' })
  assert.deepEqual(matchRecordCommand('Hey Watson, record the Zoom call.'), { action: 'start', kind: 'call' })
  assert.deepEqual(matchRecordCommand('start recording the meeting'), { action: 'start', kind: 'meeting' })
  assert.deepEqual(matchRecordCommand('Start recording'), { action: 'start' })
  assert.deepEqual(matchRecordCommand('Stop recording'), { action: 'stop' })
  assert.deepEqual(matchRecordCommand("I'm done recording"), { action: 'stop' })
  assert.deepEqual(matchRecordCommand('The lecture is over'), { action: 'stop' })
  assert.deepEqual(matchRecordCommand('Stop recording and make the action items in Apple Notes'), { action: 'stop' })
  assert.equal(matchRecordCommand('What did the lecture say about recording studios in the 1970s and why'), null)
  assert.equal(matchRecordCommand('record a reminder to call mom'), null)
  assert.deepEqual(matchRecordCommand('Pause the recording'), { action: 'pause' })
  assert.deepEqual(matchRecordCommand('Resume recording'), { action: 'resume' })
  // Something playing on the Mac: only its sound (headphones would leave the mic hearing nothing).
  assert.deepEqual(matchRecordCommand("record the lecture i'm watching now"), { action: 'start', kind: 'lecture', source: 'mac' })
  assert.deepEqual(matchRecordCommand("Can you record this lecture I'm watching?"), { action: 'start', kind: 'lecture', source: 'mac' })
  assert.deepEqual(matchRecordCommand("I'm watching a lecture, record it"), { action: 'start', kind: 'lecture', source: 'mac' })
  assert.deepEqual(matchRecordCommand('record this YouTube video'), { action: 'start', kind: 'lecture', source: 'mac' })
  assert.deepEqual(matchRecordCommand('please record my class'), { action: 'start', kind: 'lecture' })
  assert.deepEqual(matchRecordCommand('record it'), { action: 'start' })
  assert.equal(matchRecordCommand('summarize my last recording'), null)
  assert.equal(matchRecordCommand('what did I record yesterday'), null)
  assert.equal(matchRecordCommand('play my favorite record'), null)
})

test('summary style and place from words', () => {
  assert.equal(styleFrom('make me a study guide'), 'study')
  assert.equal(styleFrom('just the key points'), 'key')
  assert.equal(styleFrom('the action items please'), 'actions')
  assert.equal(styleFrom('detailed notes'), 'notes')
  assert.equal(placeFrom('save it in Apple Notes'), 'notes')
  assert.equal(placeFrom('as a markdown file'), 'file')
  assert.equal(styleFrom('hello'), null)
})

test('the title comes from the event going on now', () => {
  const at = Date.parse('2026-11-30T16:05:00Z')
  const ev = { title: 'MATH 112 Section 002', start: Date.parse('2026-11-30T16:00:00Z'), end: Date.parse('2026-11-30T16:50:00Z') }
  assert.equal(recordingTitle('lecture', at, ev), 'MATH 112 Section 002')
  assert.equal(recordingTitle('lecture', at + 3600_000, ev), 'Lecture')
  assert.equal(recordingTitle('call', at, null), 'Call')
})

test('a call transcript says whose side each stretch is', () => {
  const t = transcriptText(
    [
      { src: 'call', text: 'Can you send the deck?', at: 1 },
      { src: 'mic', text: 'Sure, by Friday.', at: 3 },
      { src: 'call', text: 'Great.', at: 5 },
      { src: 'call', text: 'Thanks.', at: 6 },
    ],
    'call',
  )
  assert.equal(t, 'Others: Can you send the deck?\n\nMe: Sure, by Friday.\n\nOthers: Great. Thanks.')
  // A lecture (or a call heard only one way) has no labels.
  assert.equal(transcriptText([{ src: 'mic', text: 'Demand slopes down.', at: 1 }], 'lecture'), 'Demand slopes down.')
})

test('the prompt says what was recorded and asks for the chosen style', () => {
  const p = summaryPrompt('study', 'lecture', 'ECON 110', Date.parse('2026-11-30T16:00:00Z'), 50 * 60_000)
  assert.match(p, /transcript of a lecture \("ECON 110"/)
  assert.match(p, /50:00 long/)
  assert.match(p, /practice questions/)
})

test('Markdown becomes a tidy Apple Note', () => {
  const html = notesHtml('ECON 110 — Nov 30', '## Supply\n- **Demand** slopes down\n- Supply slopes up\n\n1. First\n2. Second\nThe exam is <Tuesday>.')
  assert.equal(
    html,
    '<div><h1>ECON 110 — Nov 30</h1></div><div><h3>Supply</h3></div><ul><li><b>Demand</b> slopes down</li><li>Supply slopes up</li></ul><div><br></div><ol><li>First</li><li>Second</li></ol><div>The exam is &lt;Tuesday&gt;.</div>',
  )
})

test('durations and file names', () => {
  assert.equal(duration(65_000), '1:05')
  assert.equal(duration(3_725_000), '1:02:05')
  assert.ok(!/[/:]/.test(fileTitle('A/B: notes', Date.parse('2026-11-30T16:00:00Z'))))
})

test('call echo: the other side heard through the speakers is dropped from my words', async () => {
  const { withoutEcho, transcriptText } = await import('../src/shared/recording.ts')
  const t0 = 1_000_000
  const segs = [
    { src: 'call' as const, text: 'Can we move the launch to Friday next week?', at: t0 },
    { src: 'mic' as const, text: 'can we move the launch to Friday next week', at: t0 + 400 },
    { src: 'mic' as const, text: 'Yes, Friday works for me.', at: t0 + 5000 },
    { src: 'call' as const, text: 'Great, I will tell the team.', at: t0 + 9000 },
    { src: 'mic' as const, text: 'I will tell the team about the budget too.', at: t0 + 30_000 },
  ]
  const kept = withoutEcho(segs).filter((s) => s.src === 'mic').map((s) => s.text)
  assert.deepEqual(kept, ['Yes, Friday works for me.', 'I will tell the team about the budget too.'])
  assert.ok(!/Me: can we move/i.test(transcriptText(segs, 'call')))
})

test('a call names its sides: you by name, the other side by name only when one person was invited', async () => {
  const { sideLabels, transcriptText, summaryPrompt } = await import('../src/shared/recording.ts')
  assert.deepEqual(sideLabels(), { mic: 'Me', call: 'Others' })
  assert.deepEqual(sideLabels({ me: 'Dan', others: ['Ana Ruiz'] }), { mic: 'Dan (me)', call: 'Ana Ruiz' })
  assert.deepEqual(sideLabels({ me: 'Dan', others: ['Ana', 'Sam'] }), { mic: 'Dan (me)', call: 'Others' })
  const segs = [
    { src: 'call', text: 'Can you send the deck?', at: 1 },
    { src: 'mic', text: 'Yes, by Friday.', at: 3 },
  ]
  assert.equal(transcriptText(segs, 'call', { me: 'Dan', others: ['Ana'] }), 'Ana: Can you send the deck?\n\nDan (me): Yes, by Friday.')
  const p = summaryPrompt('actions', 'call', 'Sync', 0, 60_000, { me: 'Dan', others: ['Ana', 'Sam'] })
  assert.match(p, /Invited: Ana, Sam/)
  assert.match(p, /only when the transcript makes it clear/)
  assert.doesNotMatch(summaryPrompt('key', 'lecture', 'ECON', 0, 1000, { others: ['Prof'] }), /Invited/)
})
