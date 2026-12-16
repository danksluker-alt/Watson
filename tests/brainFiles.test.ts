import assert from 'node:assert/strict'
import { test } from 'node:test'
import { webBlock, WEB_END, WEB_START, withMarked, agentBlock, areaNote, areaOfNote, BLOCK_END, BLOCK_START, brainNotes, noteChanges, noteName, readNote, withBlock } from '../src/shared/brainFiles.ts'
import { addItem, emptyProfile } from '../src/shared/profile.ts'

const sample = () => {
  const p = emptyProfile()
  addItem(p, 'School', 'fact', 'Student at BYU', 'learned', 1)
  addItem(p, 'School', 'goal', 'Pass Econ 110', 'you', 2)
  addItem(p, undefined, 'pref', 'Short answers', 'you', 3)
  return p
}

test('the brain becomes one note per area, Preferences and About me, each line with its id', () => {
  const p = sample()
  const notes = brainNotes(p)
  assert.deepEqual([...notes.keys()].sort(), ['About me.md', 'Preferences.md', 'School.md'])
  const school = notes.get('School.md')!
  assert.match(school, /^# .*School\n/)
  assert.match(school, /## Facts\n- Student at BYU \^f\w+/)
  assert.match(school, /## Goals and projects\n- Pass Econ 110 \^f\w+/)
  assert.match(notes.get('About me.md')!, /\[\[School\]\] · 2/)
  assert.equal(noteName('Work/Side: "Bloom"'), 'Work Side Bloom')
  assert.equal(noteName('About me'), 'Notes')
  // An area the digest called "Preferences" joins the Preferences note (never a second one).
  addItem(p, 'Preferences', 'fact', 'Dark mode everywhere', 'learned', 4)
  const again = brainNotes(p)
  assert.ok(!again.has('Preferences 2.md') && again.get('Preferences.md')!.includes('Dark mode everywhere'))
})

test('your edits to a note come back as changes: changed, deleted and new lines', () => {
  const p = sample()
  const area = p.areas[0]
  const [fact, goal] = area.items
  const edited = areaNote(area).replace('Student at BYU', 'Student at BYU, junior').replace(/- Pass Econ 110 .*\n/, '') + '\n## People\n- Professor Hale\n'
  const changes = noteChanges(area.items, readNote(edited))
  assert.deepEqual(changes, [
    { type: 'update', id: fact.id, text: 'Student at BYU, junior' },
    { type: 'add', kind: 'person', text: 'Professor Hale' },
    { type: 'remove', id: goal.id },
  ])
  assert.equal(areaOfNote(p, 'School.md'), area)
  assert.equal(areaOfNote(p, 'Preferences.md'), 'prefs')
  // Obsidian links and checkboxes read as plain words.
  assert.deepEqual(readNote('- [ ] Call [[Mom|my mom]]'), [{ text: 'Call my mom', kind: 'fact' }])
})

test('the block in an AI tool’s memory file: added, replaced, taken out; the rest of the file stays', () => {
  const p = sample()
  const block = agentBlock(p)
  assert.ok(block.startsWith(BLOCK_START) && block.endsWith(BLOCK_END))
  assert.match(block, /School:.*Student at BYU/)
  assert.equal(agentBlock(emptyProfile()), '')
  const mine = '# My rules\n\nUse pnpm.\n'
  const once = withBlock(mine, block)
  assert.equal(once, `# My rules\n\nUse pnpm.\n\n${block}\n`)
  const changed = withBlock(once + '\nMore of mine.\n', block.replace('Student at BYU', 'Student at Harvard'))
  assert.match(changed, /Student at Harvard/)
  assert.doesNotMatch(changed, /Student at BYU/)
  assert.match(changed, /More of mine\./)
  assert.equal(withBlock(withBlock(mine, block), ''), mine)
  assert.equal(withBlock('', block), `${block}\n`)
})

test('the part in a website’s personal instructions: plain text, fits the box, your own words kept', () => {
  const p = sample()
  const w = webBlock(p, 400)
  assert.ok(w.startsWith(WEB_START) && w.endsWith(WEB_END) && w.length <= 400 && !w.includes('<!--'))
  assert.equal(webBlock(p, 60), '')
  const mine = 'Answer in English.'
  const next = withMarked(mine, w, WEB_START, WEB_END)
  assert.equal(next, `${mine}\n\n${w}\n`)
  assert.equal(withMarked(next, '', WEB_START, WEB_END), `${mine}\n`)
})
