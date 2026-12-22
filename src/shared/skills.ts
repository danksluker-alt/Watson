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

// ── Organizing and applying skills ─────────────────────────────────────────────────────────────────────

export type SkillTopic = 'code' | 'writing' | 'design' | 'documents' | 'research' | 'marketing' | 'data' | 'work' | 'other'

export const TOPIC_LABEL: Record<SkillTopic, string> = {
  code: 'Code',
  writing: 'Writing',
  design: 'Design',
  documents: 'Documents',
  research: 'Research',
  marketing: 'Marketing',
  data: 'Data',
  work: 'Work',
  other: 'Other',
}

/** First match wins, name before description (so "pdf" is Documents even if it mentions forms). */
const TOPIC_WORDS: [SkillTopic, RegExp][] = [
  ['documents', /\b(pdfs?|docx?|word documents?|pptx|slides?|decks?|presentations?|xlsx|spreadsheets?|excel|documents?|forms?)\b/],
  ['code', /\b(code|coding|bugs?|debug\w*|tests?|refactor\w*|api|apps?|website|react|typescript|python|deploy\w*|git|pull requests?|audit\w*|repos?|repositor\w*|programm\w*|software|css|html|frontend|backend)\b/],
  ['design', /\b(design\w*|ui|ux|layouts?|colou?rs?|typograph\w*|fonts?|logos?|brand\w*|icons?|figma|landing pages?|visual\w*|mockups?|images?|photos?)\b/],
  ['marketing', /\b(marketing|seo|ads?|campaigns?|social|posts?|newsletters?|audience|growth|sales|leads?|copywrit\w*)\b/],
  ['data', /\b(data|charts?|graphs?|analy\w*|metrics?|dashboards?|sql|statistic\w*|numbers?|csv)\b/],
  ['research', /\b(research\w*|sources?|citations?|summar\w*|papers?|study|studies|learn\w*|homework|lessons?|explain\w*)\b/],
  ['writing', /\b(writ\w*|emails?|essays?|blog\w*|articles?|edit\w*|tone|voice|stor(y|ies)|letters?|reports?|grammar|proofread\w*)\b/],
  ['work', /\b(meetings?|notes?|tasks?|plans?|planning|projects?|clients?|invoices?|calendar|schedul\w*|tutor\w*|teach\w*|onboard\w*)\b/],
]

/** A skill's topic, from its name and description (no model call). */
export function skillTopic(s: { name: string; description: string }): SkillTopic {
  const name = s.name.toLowerCase().replace(/[-_]/g, ' ')
  const desc = s.description.toLowerCase()
  for (const [t, re] of TOPIC_WORDS) if (re.test(name)) return t
  for (const [t, re] of TOPIC_WORDS) if (re.test(desc)) return t
  return 'other'
}

/** Which agents always get a skill: skill id → agent ids ('*' = every agent). Kept in settings. */
export type SkillLinks = Record<string, string[]>

export const linkedAgents = (links: SkillLinks | undefined, skillId: string): string[] => links?.[skillId] ?? []

/** Skill ids that always go with an agent's hand-offs. */
export function linkedFor(agentId: string, links: SkillLinks | undefined): string[] {
  if (!links) return []
  return Object.entries(links)
    .filter(([, agents]) => agents.includes(agentId) || agents.includes('*'))
    .map(([id]) => id)
}

export function toggleLink(links: SkillLinks | undefined, skillId: string, agentId: string, on: boolean): SkillLinks {
  const next: SkillLinks = { ...(links ?? {}) }
  const cur = new Set(next[skillId] ?? [])
  if (on) cur.add(agentId)
  else cur.delete(agentId)
  // "Every AI" replaces the single ones.
  if (agentId === '*' && on) {
    cur.clear()
    cur.add('*')
  }
  if (cur.size) next[skillId] = [...cur]
  else delete next[skillId]
  return next
}

/** A skill renamed (edited): its links follow it. Links to skills that are gone are dropped. */
export function tidyLinks(links: SkillLinks | undefined, ids: string[], renamed?: { from: string; to: string }): SkillLinks {
  const out: SkillLinks = {}
  for (const [id, agents] of Object.entries(links ?? {})) {
    const key = renamed && id === renamed.from ? renamed.to : id
    if (ids.includes(key) && agents.length) out[key] = [...new Set([...(out[key] ?? []), ...agents])]
  }
  return out
}

export type SkillFilter = {
  query?: string
  topic?: SkillTopic | 'all'
  source?: SkillSource | 'all'
  /** mine = everything the user has outside apps' own built-ins. */
  owner?: 'mine' | 'built' | 'all'
  /** Only skills that always go with this agent. */
  agent?: string
  links?: SkillLinks
}

/** The skills page's list: every word of the search in the name or description, then the chips. */
export function filterSkills(list: Skill[], f: SkillFilter): Skill[] {
  const terms = (f.query ?? '')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
  return list.filter((s) => {
    if (f.owner === 'mine' && s.builtIn) return false
    if (f.owner === 'built' && !s.builtIn) return false
    if (f.source && f.source !== 'all' && !s.sources.includes(f.source)) return false
    if (f.topic && f.topic !== 'all' && skillTopic(s) !== f.topic) return false
    if (f.agent && !linkedFor(f.agent, f.links).includes(s.id)) return false
    if (!terms.length) return true
    const hay = `${s.name.replace(/[-_]/g, ' ')} ${s.name} ${s.description}`.toLowerCase()
    return terms.every((t) => hay.includes(t))
  })
}

/** Finds a skill by id, name or folder name. */
export function findSkill(list: Skill[], name: string): Skill | undefined {
  const n = name.trim().toLowerCase()
  if (!n) return undefined
  return list.find((s) => s.id === n || s.id === skillFolder(n) || skillFolder(s.name) === skillFolder(n))
}

export type SkillPlan = {
  /** "Use my bug-audit skill." for an AI that has the skill itself. */
  hint: string
  /** Skills whose instructions go along in the message (the AI can't read them itself). */
  inline: Skill[]
  /** Every skill that goes along, for the reply ("It uses your bug-audit skill."). */
  used: Skill[]
}

/**
 * Which skills go with a hand-off, and how:
 * - named (the user or the model picked them) and linked (always used with this agent) go in any case: by name to an
 *   AI that has the skill (Claude has its own and Claude Code's), else their instructions are pasted along (≤2);
 * - a skill that merely fits the words is only named to an AI that already has it (no cost, no surprise text).
 */
export function planSkills(agentId: string, request: string, list: Skill[], opts: { named?: string[]; links?: SkillLinks } = {}): SkillPlan {
  const reads = READS_SKILLS[agentId] ?? []
  const has = (s: Skill) => s.sources.some((src) => reads.includes(src))
  const chosen: Skill[] = []
  const add = (s: Skill | undefined) => s && !chosen.some((c) => c.id === s.id) && chosen.push(s)
  for (const n of opts.named ?? []) add(findSkill(list, n))
  for (const id of linkedFor(agentId, opts.links)) add(list.find((s) => s.id === id))
  const fits = matchSkills(
    request,
    list.filter((s) => !s.builtIn && has(s)),
    2,
  )
  const byName = [...chosen.filter(has), ...fits.filter((s) => !chosen.some((c) => c.id === s.id))]
  const inline = chosen.filter((s) => !has(s)).slice(0, 2)
  const names = byName.map((s) => s.name)
  const hint = !names.length ? '' : names.length === 1 ? `Use my ${names[0]} skill.` : `Use my ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} skills.`
  return { hint, inline, used: [...byName, ...inline] }
}

/**
 * The turn's note when the user's own skills fit what they asked: names and what each is for, so Watson passes them in
 * delegate's `skills` or offers them. Nothing for short requests or when none fits (no tokens spent).
 */
export function skillsNote(request: string, list: Skill[], max = 3): string {
  if (request.trim().split(/\s+/).length < 4) return ''
  const fits = matchSkills(request, list.filter((s) => !s.builtIn), max)
  if (!fits.length) return ''
  const clip = (d: string) => (d.length > 90 ? `${d.slice(0, 90).replace(/\s+\S*$/, '')}…` : d)
  return `The user's skills that may fit this (pass their names in delegate/ask_several "skills" when handing it to an AI): ${fits.map((s) => `${s.name} (${clip(s.description)})`).join('; ')}.`
}

/** A short name for a new skill from its first words ("How I write tutoring reports" → "tutoring-reports"). */
export function suggestName(text: string): string {
  const w = words(text).filter((x) => !/^(how|always|skill|rules?|steps?|want|like)$/.test(x))
  return skillFolder(w.slice(0, 3).join(' ')) || 'my-skill'
}

/**
 * One skill worth suggesting for something you just asked a coding agent or an AI (Claude Code, Codex, your agents),
 * or null. Stricter than matchSkills: a skill named in the request is already in use (nothing to suggest); otherwise the
 * request must share a word with the skill’s name and one with its description, or three with its description.
 * Skills already suggested for this conversation (`skip`) never come twice.
 */
export function suggestSkill(request: string, list: Skill[], skip: string[] = []): Skill | null {
  const text = request.replace(/<[^>]+>/g, ' ')
  if (text.trim().split(/\s+/).length < 5) return null
  const lower = text.toLowerCase()
  // Already using one ("/bug-audit", "use the ux-audit skill"): it knows what it's doing.
  if (/^\s*[/$]\S/.test(text) || list.some((s) => s.name.length > 3 && lower.includes(s.name.toLowerCase()))) return null
  const asked = new Set(words(text).map(stem))
  let best: { s: Skill; score: number } | null = null
  for (const s of list) {
    if (skip.includes(s.id)) continue
    const nameHits = new Set(words(s.name.replace(/[-_:]/g, ' ')).map(stem).filter((w) => asked.has(w))).size
    const descHits = new Set(words(s.description).map(stem).filter((w) => asked.has(w))).size
    const ok = (nameHits >= 1 && descHits >= 1) || descHits >= 3
    if (!ok) continue
    const score = nameHits * 4 + descHits + (s.builtIn ? 0 : 1)
    if (!best || score > best.score) best = { s, score }
  }
  return best?.s ?? null
}

/**
 * How to ask for a skill where you're working: Claude Code runs a skill as a slash command (a plugin's as
 * /plugin:skill), Codex mentions one with $, anything else gets plain words.
 */
export function skillCall(skill: Skill, where: 'claude-code' | 'codex' | 'other'): string {
  if (where === 'codex') return `$${skill.name}`
  if (where === 'claude-code') {
    const p = skill.paths['claude-code'] ?? ''
    // A plugin's skill lives in <plugin>/skills/<skill>/SKILL.md under ~/.claude/plugins.
    const plugin = p.includes('/.claude/plugins/') ? /\/([^/]+)\/(?:\d[^/]*\/|[0-9a-f]{7,}\/)?skills\/[^/]+\/SKILL\.md$/.exec(p)?.[1] : undefined
    return plugin && plugin !== skill.name ? `/${plugin}:${skill.name}` : `/${skill.name}`
  }
  return `Use the ${skill.name} skill.`
}
