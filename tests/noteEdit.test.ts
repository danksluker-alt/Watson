import { test } from 'node:test'
import assert from 'node:assert/strict'
import { noteHtml, plainNote, titleIsHeading } from '../src/shared/noteEdit.ts'

test('only plain notes are edited in place', () => {
  assert.equal(plainNote('<div><h1>Groceries</h1></div><div>Eggs</div><div><br></div>'), true)
  assert.equal(plainNote('<div>Ideas</div><ul class="checklist"><li>One</li></ul>'), false)
  assert.equal(plainNote('<div>Trip</div><div><img src="x"></div>'), false)
  assert.equal(plainNote('<div>Read <a href="https://x.org">this</a></div>'), false)
  assert.equal(plainNote('<div><b>Bold</b> words</div>'), false)
  assert.equal(plainNote('<div><span style="font-weight: bold">x</span></div>'), false)
})

test('text back to a note: the title stays a heading, lines stay lines, nothing is injected', () => {
  assert.equal(noteHtml('Groceries\nEggs\n\nMilk & <bread>', true), '<div><h1>Groceries</h1></div><div>Eggs</div><div><br></div><div>Milk &amp; &lt;bread&gt;</div>')
  assert.equal(noteHtml('Plain title\nline', false), '<div>Plain title</div><div>line</div>')
  assert.equal(titleIsHeading('<html><body><div><h1>T</h1></div>'), true)
  assert.equal(titleIsHeading('<div>T</div><h1>later</h1>'), false)
})
