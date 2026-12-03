import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  advance,
  BASE_WPM,
  clampPos,
  clampSpeed,
  endPos,
  jumpSection,
  lineSeconds,
  parseScript,
  posAt,
  readingTime,
  restPos,
  sectionAt,
  speedLabel,
  stepSpeed,
  stripMarkdown,
  timeAt,
  timeline,
  wrapText,
} from '../src/shared/prompter.ts'
import { matchPrompter } from '../src/shared/quick.ts'

test('markdown marks come off: emphasis, code, links, lists, quotes, tags', () => {
  assert.equal(stripMarkdown('**Thank you** for _coming_ today'), 'Thank you for coming today')
  assert.equal(stripMarkdown('- Read the [report](https://x.com/r) first'), 'Read the report first')
  assert.equal(stripMarkdown('1. Run `npm test`'), 'Run npm test')
  assert.equal(stripMarkdown('> A quote, *softly*'), 'A quote, softly')
  assert.equal(stripMarkdown('- [x] done <b>now</b>'), 'done now')
  assert.equal(stripMarkdown('snake_case_name stays'), 'snake_case_name stays')
  assert.equal(stripMarkdown('2 * 3 * 4'), '2 * 3 * 4')
})

test('wrapping never breaks a word; a long word gets a line of its own', () => {
  assert.deepEqual(wrapText('one two three four five', 9), ['one two', 'three', 'four five'])
  assert.deepEqual(wrapText('a supercalifragilistic b', 6), ['a', 'supercalifragilistic', 'b'])
  for (const l of wrapText('The quick brown fox jumps over the lazy dog again and again', 14)) assert.ok(l.length <= 14, l)
  // A pixel measure works the same way.
  assert.deepEqual(wrapText('aa bb cc', 50, (s) => s.length * 10), ['aa bb', 'cc'])
  assert.deepEqual(wrapText('   ', 10), [])
})

test('headings make sections (not read); text before the first is the Opening', () => {
  const s = parseScript('Hello all.\n\n# Intro\nWelcome to the **talk**.\n\n## Main part\n- First point\n- Second point\n\n# Empty\n', 40)
  assert.deepEqual(s.sections.map((x) => x.title), ['Opening', 'Intro', 'Main part'])
  assert.deepEqual(s.lines.map((l) => l.text), ['Hello all.', 'Welcome to the talk.', 'First point', 'Second point'])
  assert.deepEqual(s.sections.map((x) => [x.start, x.end]), [[0, 1], [1, 2], [2, 4]])
  assert.deepEqual(s.lines.map((l) => l.section), [0, 1, 2, 2])
  assert.equal(s.lines[1].words, 4)
})

test('no headings: blank-line paragraphs are the sections; one paragraph is one Script', () => {
  const s = parseScript('First paragraph here.\nStill the first.\n\nSecond one.\n\n---\n\nThird.', 80)
  assert.deepEqual(s.sections.map((x) => x.title), ['Part 1', 'Part 2', 'Part 3'])
  assert.equal(s.lines.length, 4)
  assert.deepEqual(parseScript('Just one.', 80).sections.map((x) => x.title), ['Script'])
  assert.deepEqual(parseScript('', 80), { sections: [], lines: [] })
  // "#hashtag" isn't a heading.
  assert.deepEqual(parseScript('#hashtag talk\n\nmore', 80).sections.map((x) => x.title), ['Part 1', 'Part 2'])
})

test('position ↔ time at a reading speed', () => {
  const lines = [{ words: 7 }, { words: 14 }, { words: 0 }]
  const cum = timeline(lines, BASE_WPM)
  assert.equal(cum.length, 4)
  assert.equal(cum[1], 3) // 7 words at 140 wpm
  assert.equal(cum[2], 9)
  assert.equal(cum[3], 9.5) // an empty line still stays half a second
  assert.equal(lineSeconds(14, 280), 3)
  assert.equal(timeAt(1.5, cum), 6)
  assert.equal(posAt(6, cum), 1.5)
  for (const p of [0, 0.25, 1, 1.75, 2.5, 3]) assert.ok(Math.abs(posAt(timeAt(p, cum), cum) - p) < 1e-9, String(p))
  assert.equal(posAt(-1, cum), 0)
  assert.equal(posAt(100, cum), 3)
  assert.ok(Math.abs(advance(0.5, 1.5, cum) - 1) < 1e-9)
  // Twice the speed = half the time.
  assert.equal(timeline(lines, BASE_WPM * 2)[2], 4.5)
  assert.equal(readingTime(lines, 1), '10 s')
  assert.equal(readingTime(Array.from({ length: 60 }, () => ({ words: 7 })), 1), 'about 3 min')
})

test('rest positions, clamping and section jumps', () => {
  const s = parseScript('# A\none\ntwo\n# B\nthree\n# C\nfour', 80)
  assert.equal(restPos(0), 0.5)
  assert.equal(endPos(4), 3.5)
  assert.equal(clampPos(-3, 4), 0.5)
  assert.equal(clampPos(9, 4), 3.5)
  assert.equal(sectionAt(s.sections, 0), 0)
  assert.equal(sectionAt(s.sections, 2), 1)
  assert.equal(jumpSection(s.sections, 0.5, 1), restPos(2))
  assert.equal(jumpSection(s.sections, 1.9, 1), restPos(2))
  assert.equal(jumpSection(s.sections, 2.5, -1), restPos(0))
  assert.equal(jumpSection(s.sections, 3.5, 1), restPos(3)) // the last section stays
  assert.equal(jumpSection(s.sections, 0.5, -1), restPos(0))
  assert.equal(jumpSection([], 2, 1), 2)
})

test('speed: tenths from 0.5× to 3×', () => {
  assert.equal(stepSpeed(1, 1), 1.1)
  assert.equal(stepSpeed(1, -1), 0.9)
  assert.equal(stepSpeed(0.5, -1), 0.5)
  assert.equal(stepSpeed(3, 1), 3)
  assert.equal(stepSpeed(0.7, 1), 0.8) // no 0.7999…
  assert.equal(clampSpeed(NaN), 1)
  assert.equal(clampSpeed(1.234), 1.2)
  assert.equal(speedLabel(1), '1.0×')
  assert.equal(speedLabel(2.5), '2.5×')
})

test('quick path: open, a note by name, close; written scripts go to the model', () => {
  assert.deepEqual(matchPrompter('Open the teleprompter'), { action: 'open' })
  assert.deepEqual(matchPrompter('teleprompter'), { action: 'open' })
  assert.deepEqual(matchPrompter('show the teleprompter again please'), { action: 'open' })
  assert.deepEqual(matchPrompter('Teleprompter with my keynote note'), { action: 'open', note: 'keynote' })
  assert.deepEqual(matchPrompter('open the teleprompter with my Sunday talk notes'), { action: 'open', note: 'sunday talk' })
  assert.deepEqual(matchPrompter('Put my speech note on the teleprompter.'), { action: 'open', note: 'speech' })
  assert.deepEqual(matchPrompter('close the teleprompter'), { action: 'close' })
  assert.deepEqual(matchPrompter('hide teleprompter'), { action: 'close' })
  assert.equal(matchPrompter('write me a 1-minute intro and put it on the teleprompter'), null)
  assert.equal(matchPrompter('put this note on the teleprompter'), null)
  assert.equal(matchPrompter('what is a teleprompter'), null)
  assert.equal(matchPrompter('open my notes'), null)
})
