import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pickFiller, stepKind } from '../src/shared/fillers.ts'

test('fillers fit what Watson is doing', () => {
  assert.match(pickFiller('check', { step: 'Checking your calendar', rand: () => 0 }), /calendar/)
  assert.match(pickFiller('check', { step: 'Checking the weather in Lisbon', rand: () => 0 }), /weather|forecast/)
  assert.equal(stepKind('Adding milk to Groceries'), 'act')
  assert.equal(stepKind('Checking off “milk”'), 'act')
  assert.equal(stepKind('Looking up AAPL'), 'check')
  assert.ok(['Good question.', 'Hmm, let me think.', "That's a good one. One moment.", 'Let me think about that.'].includes(pickFiller('think', { question: 'why is the sky blue', rand: () => 0.5 })))
})

test('no line repeats while another one fits', () => {
  const said: string[] = []
  for (let i = 0; i < 12; i++) {
    const line = pickFiller('think', { recent: said, rand: () => 0 })
    assert.ok(!said.slice(-4).includes(line), `repeated ${line}`)
    said.push(line)
  }
  assert.ok(!said.includes('One sec.'))
})
