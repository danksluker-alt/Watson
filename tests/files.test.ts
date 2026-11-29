import assert from 'node:assert/strict'
import { test } from 'node:test'
import { attachProblem, kindOf, pickerFilters, queryWords, resolveFile, sizeLabel, suggestCategory, type Candidate } from '../src/shared/files.ts'

const now = Date.UTC(2026, 10, 29)
const day = 86_400_000
const lib = (name: string, category: string, ageDays = 10, path = `/Users/test/Documents/${name}`): Candidate => ({ name, path, category, modified: now - ageDays * day, source: 'library' })
const sp = (name: string, ageDays = 10, path = `/Users/test/Documents/${name}`): Candidate => ({ name, path, modified: now - ageDays * day, source: 'spotlight' })

test('category from the name first, then the folder', () => {
  assert.equal(suggestCategory('Alex_Doe_Resume.pdf', '/Users/test/Downloads/Alex_Doe_Resume.pdf'), 'Resume & CV')
  assert.equal(suggestCategory('CV 2026.docx', '/Users/test/Desktop/CV 2026.docx'), 'Resume & CV')
  assert.equal(suggestCategory('Resume.pdf', '/Users/test/Documents/School/Resume.pdf'), 'Resume & CV')
  assert.equal(suggestCategory('Essay draft.pages', '/Users/test/Documents/Essay draft.pages'), 'School')
  assert.equal(suggestCategory('notes.txt', '/Users/test/Documents/Bloom/notes.txt'), 'Bloom app')
  assert.equal(suggestCategory('Invoice 0042.pdf', '/Users/test/Downloads/Invoice 0042.pdf'), 'Work')
  assert.equal(suggestCategory('Bloom roadmap.md', '/Users/test/Documents/Bloom roadmap.md'), 'Bloom app')
  assert.equal(suggestCategory('IMG_0042.heic', '/Users/test/Downloads/IMG_0042.heic'), '')
  assert.equal(suggestCategory('Recipe.pdf', '/Users/test/Documents/Cooking/Recipe.pdf', ['Cooking', 'Work']), 'Cooking')
})

test('request words', () => {
  assert.deepEqual(queryWords('my latest resume'), ['resume'])
  assert.deepEqual(queryWords("my school's essay file"), ['school', 'essay'])
})

test('the library wins over Spotlight for "my resume"', () => {
  const r = resolveFile('my resume', [lib('Alex Doe Resume.pdf', 'Resume & CV'), lib('Bio essay.pdf', 'School')], [sp('resume-old.pdf', 400)], now)
  assert.equal(r.why, 'library')
  assert.equal(r.pick?.name, 'Alex Doe Resume.pdf')
})

test('a file in the resume category counts even without the word in its name', () => {
  const r = resolveFile('my CV', [lib('Alex Doe 2026.pdf', 'Resume & CV')], [], now)
  assert.equal(r.pick?.name, 'Alex Doe 2026.pdf')
})

test('two resumes from this year: ambiguous, so the picker opens', () => {
  const r = resolveFile('my resume', [], [sp('Resume 2026.pdf', 20), sp('Resume (design).pdf', 60)], now)
  assert.equal(r.why, 'ambiguous')
  assert.equal(r.pick, null)
  assert.equal(r.options.length, 2)
})

test('a clearly better Spotlight match is picked; nothing that fits is none', () => {
  const r = resolveFile('my resume', [], [sp('Alex Doe Resume.pdf', 5), sp('Groceries.txt', 1)], now)
  assert.equal(r.why, 'spotlight')
  assert.equal(r.pick?.name, 'Alex Doe Resume.pdf')
  assert.equal(resolveFile('my resume', [], [sp('Groceries.txt', 1)], now).why, 'none')
  assert.equal(resolveFile('the file', [lib('a.pdf', 'Work')], [], now).why, 'none')
})

test('kinds, sizes, filters and problems', () => {
  assert.equal(kindOf('Resume.PDF'), 'pdf')
  assert.equal(kindOf('Budget.numbers'), 'sheet')
  assert.equal(kindOf('README'), 'other')
  assert.equal(sizeLabel(512), '512 B')
  assert.equal(sizeLabel(2048), '2 KB')
  assert.equal(sizeLabel(3.4 * 1024 * 1024), '3.4 MB')
  assert.deepEqual(pickerFilters('my resume')[0].extensions.slice(0, 3), ['pdf', 'doc', 'docx'])
  assert.deepEqual(pickerFilters('that thing'), [])
  assert.match(attachProblem({ name: 'Watson.app', size: 1 })!, /folder or an app/)
  assert.equal(attachProblem({ name: 'Resume.pdf', size: 1 }), null)
})
