import assert from 'node:assert/strict'
import { test } from 'node:test'
import { skillCall, suggestSkill, type Skill } from '../src/shared/skills.ts'

const sk = (name: string, description: string, extra: Partial<Skill> = {}): Skill => ({ id: name.toLowerCase(), name, description, sources: ['claude-code'], paths: { 'claude-code': `/u/.claude/skills/${name}/SKILL.md` }, size: 100, ...extra })
const list = [
  sk('bug-audit', 'Runs a full bug and UX audit on the current app and fixes what it finds: functional bugs, visual bugs, dead code.'),
  sk('frontend-design', 'Guidance for distinctive, intentional visual design when building new UI or reshaping an existing one.', { builtIn: true, paths: { 'claude-code': '/u/.claude/plugins/cache/claude-plugins/frontend-design/1.0/skills/frontend-design/SKILL.md' } }),
  sk('pdf', 'Read, merge and fill PDF files.'),
]

test('a skill is suggested only when the request really fits it', () => {
  assert.equal(suggestSkill('please find and fix the bugs in my app before I ship it', list)?.name, 'bug-audit')
  assert.equal(suggestSkill('make the landing page design more distinctive with a new UI', list)?.name, 'frontend-design')
  assert.equal(suggestSkill('what time is it in Tokyo right now please', list), null)
  assert.equal(suggestSkill('fix bugs', list), null) // too short to tell
  assert.equal(suggestSkill('/bug-audit the whole app now please', list), null) // already using one
  assert.equal(suggestSkill('run the bug-audit skill on the app now please', list), null)
  assert.equal(suggestSkill('please find and fix the bugs in my app before I ship it', list, ['bug-audit']), null)
})

test('how to ask for it where you work', () => {
  assert.equal(skillCall(list[0], 'claude-code'), '/bug-audit')
  assert.equal(skillCall(list[1], 'claude-code'), '/frontend-design')
  const plug = { ...list[0], paths: { 'claude-code': '/u/.claude/plugins/marketplaces/m/plugins/qa-kit/skills/bug-audit/SKILL.md' } }
  assert.equal(skillCall(plug, 'claude-code'), '/qa-kit:bug-audit')
  assert.equal(skillCall(list[0], 'codex'), '$bug-audit')
  assert.equal(skillCall(list[0], 'other'), 'Use the bug-audit skill.')
})
