import assert from 'node:assert/strict'
import { test } from 'node:test'
import { inlineSkill, matchSkills, mergeSkills, parseSkillMd, promptTier, skillFolder, skillHint, skillMd } from '../src/shared/skills.ts'

test('parseSkillMd reads name, description and body', () => {
  const s = parseSkillMd('---\nname: bug-audit\ndescription: Runs a full bug and UX audit.\n---\n\n# Bug Audit\nSteps.')
  assert.deepEqual(s, { name: 'bug-audit', description: 'Runs a full bug and UX audit.', body: '# Bug Audit\nSteps.' })
})

test('parseSkillMd handles quotes, folded descriptions and non-skills', () => {
  assert.equal(parseSkillMd('---\nname: "pdf"\ndescription: \'Read PDFs\'\n---\nx')?.description, 'Read PDFs')
  assert.equal(parseSkillMd('---\nname: deck\ndescription: >-\n  Makes slide\n  decks.\nlicense: MIT\n---\nx')?.description, 'Makes slide decks.')
  assert.equal(parseSkillMd('# Just a readme'), null)
  assert.equal(parseSkillMd('---\ndescription: no name\n---\nx'), null)
})

test('mergeSkills joins the same skill from several apps, the user’s own first', () => {
  const skills = mergeSkills([
    { source: 'claude', path: '/a/pdf/SKILL.md', name: 'pdf', description: 'PDFs', size: 10, builtIn: true },
    { source: 'codex', path: '/c/pdf/SKILL.md', name: 'PDF', description: '', size: 10, builtIn: true },
    { source: 'claude-code', path: '/b/bug-audit/SKILL.md', name: 'bug-audit', description: 'Audit', size: 20 },
    { source: 'claude', path: '/a2/pdf/SKILL.md', name: 'pdf', description: 'PDFs', size: 10, builtIn: true },
  ])
  assert.deepEqual(
    skills.map((s) => [s.name, s.sources]),
    [
      ['bug-audit', ['claude-code']],
      ['pdf', ['claude', 'codex']],
    ],
  )
  assert.equal(skills[1].paths.claude, '/a/pdf/SKILL.md')
})

const lib = mergeSkills([
  { source: 'claude-code', path: '/1', name: 'bug-audit', description: 'Runs a full bug and UX audit on an app and fixes functional bugs, visual bugs and dead code.', size: 1 },
  { source: 'claude', path: '/2', name: 'pptx', description: 'Create and edit PowerPoint slide decks and presentations.', size: 1, builtIn: true },
  { source: 'watson', path: '/3', name: 'landing-pages', description: 'How I like landing pages: Tailwind, one hero, short copy, a clear call to action.', size: 1 },
])

test('matchSkills finds skills by name or by words in their description', () => {
  assert.deepEqual(matchSkills('run my bug-audit on Watson', lib).map((s) => s.name), ['bug-audit'])
  assert.deepEqual(matchSkills('make a landing page for my bakery', lib).map((s) => s.name), ['landing-pages'])
  assert.deepEqual(matchSkills('a slide deck presentation for class', lib).map((s) => s.name), ['pptx'])
  assert.deepEqual(matchSkills('what time is it in Tokyo', lib), [])
})

test('promptTier: plain for quick hand-offs, Haiku for a prompt, Sonnet for a whole build', () => {
  assert.equal(promptTier('ask Claude why my build fails'), 'plain')
  assert.equal(promptTier('write me a prompt for a cover letter'), 'haiku')
  assert.equal(promptTier('create a landing page for my bakery'), 'sonnet')
  assert.equal(promptTier('build an app that tracks my workouts'), 'sonnet')
})

test('skillHint names skills only for apps that read them', () => {
  const mine = lib.filter((s) => s.name === 'bug-audit')
  assert.equal(skillHint('claude', mine), 'Use my bug-audit skill.')
  assert.equal(skillHint('chatgpt', mine), '')
  assert.equal(skillHint('claude', lib.filter((s) => s.name === 'landing-pages')), '')
})

test('inlineSkill clips long bodies; skillMd writes a readable SKILL.md', () => {
  const inlined = inlineSkill('long', 'word '.repeat(2000), 100)
  assert.ok(inlined.startsWith('<skill name="long">') && inlined.includes('[…]') && inlined.length < 160)
  assert.equal(skillFolder('My Landing Pages!'), 'my-landing-pages')
  const md = skillMd('My Landing Pages', 'How I like\nlanding pages', 'Use Tailwind.')
  assert.deepEqual(parseSkillMd(md), { name: 'my-landing-pages', description: 'How I like landing pages', body: 'Use Tailwind.' })
})
