import assert from 'node:assert/strict'
import { test } from 'node:test'
import { filterSkills, findSkill, linkedFor, planSkills, skillTopic, skillsNote, suggestName, tidyLinks, toggleLink, type Skill } from '../src/shared/skills.ts'

const sk = (name: string, description: string, sources: Skill['sources'], builtIn = false): Skill => ({ id: name.toLowerCase(), name, description, sources, paths: {}, size: 10, ...(builtIn ? { builtIn: true } : {}) })
const list = [
  sk('bug-audit', 'Runs a full bug and UX audit on an app and fixes bugs.', ['claude-code']),
  sk('landing-pages', 'My rules for landing pages: Tailwind, one hero, short copy.', ['watson']),
  sk('tutoring-reports', 'How I write tutoring reports for parents after each session.', ['watson']),
  sk('pdf', 'Read, fill and make PDF files.', ['claude', 'codex'], true),
]

test('skillTopic sorts skills by what they are for', () => {
  assert.equal(skillTopic(list[0]), 'code')
  assert.equal(skillTopic(list[1]), 'design')
  assert.equal(skillTopic(list[2]), 'writing')
  assert.equal(skillTopic(list[3]), 'documents')
  assert.equal(skillTopic({ name: 'zzz', description: 'nothing known' }), 'other')
})

test('filterSkills: words, owner, app, topic and agent', () => {
  assert.deepEqual(filterSkills(list, { query: 'tutoring report' }).map((s) => s.name), ['tutoring-reports'])
  assert.deepEqual(filterSkills(list, { owner: 'built' }).map((s) => s.name), ['pdf'])
  assert.equal(filterSkills(list, { owner: 'mine' }).length, 3)
  assert.deepEqual(filterSkills(list, { source: 'watson' }).map((s) => s.name), ['landing-pages', 'tutoring-reports'])
  assert.deepEqual(filterSkills(list, { topic: 'code' }).map((s) => s.name), ['bug-audit'])
  assert.deepEqual(filterSkills(list, { agent: 'grok', links: { 'landing-pages': ['grok'] } }).map((s) => s.name), ['landing-pages'])
})

test('links: toggle, every AI, follow a rename, drop the gone', () => {
  let links = toggleLink({}, 'pdf', 'grok', true)
  links = toggleLink(links, 'pdf', 'claude', true)
  assert.deepEqual(linkedFor('grok', links), ['pdf'])
  links = toggleLink(links, 'pdf', '*', true)
  assert.deepEqual(links.pdf, ['*'])
  assert.deepEqual(linkedFor('gemini', links), ['pdf'])
  assert.deepEqual(toggleLink(links, 'pdf', '*', false), {})
  assert.deepEqual(tidyLinks({ old: ['grok'], gone: ['claude'] }, ['new'], { from: 'old', to: 'new' }), { new: ['grok'] })
})

test('planSkills: named and linked go to any AI, matching ones only by name to an AI that has them', () => {
  // Claude reads Claude Code's skills: named, nothing pasted.
  const c = planSkills('claude', 'run a bug audit on Watson', list)
  assert.equal(c.hint, 'Use my bug-audit skill.')
  assert.equal(c.inline.length, 0)
  // Grok can't read skills: a fitting skill alone isn't pasted along.
  assert.equal(planSkills('grok', 'run a bug audit on Watson', list).used.length, 0)
  // Named for Grok: its instructions go along.
  const g = planSkills('grok', 'write the report', list, { named: ['Tutoring Reports'] })
  assert.deepEqual(g.inline.map((s) => s.name), ['tutoring-reports'])
  // Linked to Grok: always.
  assert.deepEqual(planSkills('grok', 'anything', list, { links: { 'landing-pages': ['grok'] } }).inline.map((s) => s.name), ['landing-pages'])
  // Claude with a linked skill it doesn't have (Watson's own): pasted.
  const both = planSkills('claude', 'bug audit please', list, { links: { 'landing-pages': ['claude'] } })
  assert.equal(both.hint, 'Use my bug-audit skill.')
  assert.deepEqual(both.inline.map((s) => s.name), ['landing-pages'])
})

test('skillsNote only when the user’s own skills fit a real request', () => {
  assert.equal(skillsNote('hi there', list), '')
  assert.match(skillsNote('Ask Grok to write the tutoring report for Sam', list), /tutoring-reports \(How I write/)
  assert.equal(skillsNote('What is the weather tomorrow in Provo', list), '')
})

test('findSkill and suggestName', () => {
  assert.equal(findSkill(list, 'Landing Pages')?.name, 'landing-pages')
  assert.equal(findSkill(list, ''), undefined)
  assert.equal(suggestName('How I always write tutoring reports'), 'tutoring-reports')
})
