// Skills library: the user's skills from every app on this Mac (Claude, Claude Code, Codex) and the ones
// Watson made with them, in one place. Pure rules only (no files, no Electron): parsing a SKILL.md, merging
// the same skill seen in several apps, matching skills to a request, and choosing how much AI a prompt
// deserves (none, Haiku, or Sonnet for big builds).

export type SkillSource = 'claude' | 'claude-code' | 'codex' | 'watson'

export const SOURCE_LABEL: Record<SkillSource, string> = {
  claude: 'Claude',
  'claude-code': 'Claude Code',
  codex: 'Codex',
  watson: 'Watson',
}

/** Where a skill can be shared to: apps that read SKILL.md folders. */
export const SHARE_TARGETS = ['claude-code', 'codex'] as const
export type ShareTarget = (typeof SHARE_TARGETS)[number]

export type Skill = {
  /** Lower-case name, the merge key. */
  id: string
  name: string
  description: string
  /** Apps that have it, in the order found. */
  sources: SkillSource[]
  /** The SKILL.md each source has (the first is read for the body). */
  paths: Partial<Record<SkillSource, string>>
  /** Body length in characters (the body itself is read only when it's used). */
  size: number
  /** Built into an app (Anthropic's own pdf/docx…), not made by the user. */
  builtIn?: boolean
}

/** A SKILL.md's frontmatter (name, description) and body. Null when it isn't a skill file. */
export function parseSkillMd(text: string): { name: string; description: string; body: string } | null {
  const m = /^﻿?---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text)
  if (!m) return null
  const field = (key: string) => {
    const line = new RegExp(`^${key}:[ \\t]*(.*)$`, 'm').exec(m[1])
    if (!line) return ''
    let v = line[1].trim()
    // A folded/literal block (description: >- …): the indented lines after it.
    if (/^[>|][-+]?$/.test(v)) {
      const after = m[1].slice((line.index ?? 0) + line[0].length).split(/\r?\n/)
      const lines: string[] = []
      for (const l of after) {
        if (l && !/^\s/.test(l)) break
        lines.push(l.trim())
      }
      v = lines.join(' ').trim()
    }
    return v.replace(/^(['"])([\s\S]*)\1$/, '$2').trim()
  }
  const name = field('name')
  if (!name) return null
  return { name: name.slice(0, 80), description: field('description').slice(0, 600), body: m[2].trim() }
}

/** The same skill found in several apps becomes one entry with every source. */
export function mergeSkills(found: { source: SkillSource; path: string; name: string; description: string; size: number; builtIn?: boolean }[]): Skill[] {
  const out = new Map<string, Skill>()
  for (const f of found) {
    const id = f.name.trim().toLowerCase()
    const cur = out.get(id)
    if (!cur) {
      out.set(id, { id, name: f.name.trim(), description: f.description, sources: [f.source], paths: { [f.source]: f.path }, size: f.size, ...(f.builtIn ? { builtIn: true } : {}) })
      continue
    }
    if (!cur.sources.includes(f.source)) cur.sources.push(f.source)
    if (!cur.paths[f.source]) cur.paths[f.source] = f.path
    if (!cur.description && f.description) cur.description = f.description
    // Anything the user has outside an app's own built-ins makes it theirs.
    if (!f.builtIn) delete cur.builtIn
  }
  // The user's own first, then by name.
  return [...out.values()].sort((a, b) => Number(Boolean(a.builtIn)) - Number(Boolean(b.builtIn)) || a.name.localeCompare(b.name))
}

const STOP = new Set(
  'a an the and or but for to of in on at by with from into about this that these those it its my me i you your we our is are be do does make makes create build write use using when whenever any all can could should would will please want need just also than then so as if not no yes'.split(' '),
)

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter((w) => w.length > 2 && !STOP.has(w))

/** A rough stem so "pages"/"page" and "audit"/"auditing" meet. */
const stem = (w: string) => w.replace(/(ing|ed|es|s)$/, '')

/** Skills that fit a request, best first: a named skill wins outright, then shared words in name/description. */
export function matchSkills(request: string, skills: Skill[], max = 3): Skill[] {
  const lower = request.toLowerCase()
  const asked = new Set(words(request).map(stem))
  const scored = skills
    .map((s) => {
      const named = lower.includes(s.name.toLowerCase()) || lower.includes(s.name.toLowerCase().replace(/-/g, ' '))
      const nameHits = words(s.name.replace(/-/g, ' ')).filter((w) => asked.has(stem(w))).length
      const descHits = new Set(words(s.description).map(stem).filter((w) => asked.has(w))).size
      const score = (named ? 100 : 0) + nameHits * 4 + descHits
      return { s, score }
    })
    // One shared word in a long description is chance, not a match.
    .filter((x) => x.score >= 100 || x.score >= 3)
    .sort((a, b) => b.score - a.score || Number(Boolean(a.s.builtIn)) - Number(Boolean(b.s.builtIn)))
  return scored.slice(0, max).map((x) => x.s)
}

export type PromptTier = 'plain' | 'haiku' | 'sonnet'

const BIG_BUILD = /\b(build|create|make|design|develop|code|write|set ?up)\b[^.?!]{0,40}\b(app|application|website|web ?site|landing ?page|site|saas|game|dashboard|extension|plugin|api|backend|platform|store|portfolio|tool|bot|system)\b/i
const PROMPT_ASK = /\b(prompt|brief|spec(ification)?|instructions?)\b/i

/**
 * How much AI building a hand-off deserves:
 * - plain: send the words as they are (a quick question, a fix): no model call, at most a skill named.
 * - haiku: "build/write me a prompt for …": a short, cheap rewrite with the matching skills.
 * - sonnet: a whole app, site or landing page: one better prompt is worth the stronger model.
 */
export function promptTier(request: string): PromptTier {
  if (BIG_BUILD.test(request)) return 'sonnet'
  if (PROMPT_ASK.test(request)) return 'haiku'
  return 'plain'
}

/** A skill's instructions for an AI that can't read skill files (ChatGPT, Gemini): clipped, labelled. */
export function inlineSkill(name: string, body: string, max = 2500): string {
  const clean = body.replace(/\n{3,}/g, '\n\n').trim()
  const clipped = clean.length > max ? `${clean.slice(0, max).replace(/\s+\S*$/, '')}\n[…]` : clean
  return `<skill name="${name.replace(/"/g, '')}">\n${clipped}\n</skill>`
}

/** Agents that read skill folders themselves: naming the skill is enough there. */
export const READS_SKILLS: Record<string, SkillSource[]> = {
  claude: ['claude', 'claude-code'],
  'claude-duet': ['claude', 'claude-code'],
}

/** "Use my bug-audit skill." when the target app already has it; else nothing (no cost either way). */
export function skillHint(agentId: string, skills: Skill[]): string {
  const reads = READS_SKILLS[agentId]
  if (!reads) return ''
  const theirs = skills.filter((s) => s.sources.some((src) => reads.includes(src)))
  if (!theirs.length) return ''
  return theirs.length === 1 ? `Use my ${theirs[0].name} skill.` : `Use my ${theirs.map((s) => s.name).join(' and ')} skills.`
}

/** A safe folder name for a skill written to disk. */
export function skillFolder(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'skill'
  )
}

/** A SKILL.md for a skill Watson made with the user (learned or saved). */
export function skillMd(name: string, description: string, body: string): string {
  const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim()
  return `---\nname: ${skillFolder(name)}\ndescription: ${JSON.stringify(oneLine(description))}\n---\n\n${body.trim()}\n`
}
