// The skills library: SKILL.md folders found on this Mac (Claude's app, Claude Code, Codex) plus skills
// Watson made with the user (userData/skills). References only: nothing is copied in, and a skill's body
// is read only when it's used. Sharing copies a skill folder into another app's skills folder, and only
// after the user said yes (the caller's confirm card). No model calls here.
import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import { mergeSkills, parseSkillMd, skillFolder, skillMd, type ShareTarget, type Skill, type SkillSource } from '@shared/skills'
import { homeDir } from './tuneup'

type Found = { source: SkillSource; path: string; name: string; description: string; size: number; builtIn?: boolean }

const MAX_FILES = 400
const MAX_BYTES = 200_000

/** Folders an app keeps skills in, each folder holding <skill>/SKILL.md. */
function roots(): { source: SkillSource; dir: string; depth: number; builtIn?: (p: string) => boolean }[] {
  const home = homeDir()
  return [
    { source: 'watson', dir: ownDir(), depth: 1 },
    { source: 'claude-code', dir: path.join(home, '.claude', 'skills'), depth: 1 },
    // Plugins' skills (installed, not written by the user).
    { source: 'claude-code', dir: path.join(home, '.claude', 'plugins'), depth: 6, builtIn: () => true },
    // Claude's desktop app keeps a copy of the skills it offers per session: Anthropic's own and the user's.
    { source: 'claude', dir: path.join(home, 'Library', 'Application Support', 'Claude', 'local-agent-mode-sessions', 'skills-plugin'), depth: 5, builtIn: () => true },
    { source: 'codex', dir: path.join(home, '.codex', 'skills'), depth: 2, builtIn: (p) => p.includes(`${path.sep}.system${path.sep}`) },
  ]
}

/** Where Watson keeps the skills it made with the user. */
export function ownDir(): string {
  return path.join(app.getPath('userData'), 'skills')
}

/** Where sharing puts a skill for each app that reads SKILL.md folders. */
export function shareDir(target: ShareTarget): string {
  return target === 'codex' ? path.join(homeDir(), '.codex', 'skills') : path.join(homeDir(), '.claude', 'skills')
}

function findSkillFiles(dir: string, depth: number, out: string[]) {
  if (out.length >= MAX_FILES || depth < 0) return
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of entries) {
    if (e.name === 'node_modules') continue
    const p = path.join(dir, e.name)
    if (e.isFile() && e.name === 'SKILL.md') out.push(p)
    else if (e.isDirectory() && !e.isSymbolicLink()) findSkillFiles(p, depth - 1, out)
  }
}

function readSkill(p: string): ReturnType<typeof parseSkillMd> {
  try {
    const st = fs.statSync(p)
    if (st.size > MAX_BYTES) return null
    return parseSkillMd(fs.readFileSync(p, 'utf8'))
  } catch {
    return null
  }
}

export class Skills {
  private cache: { at: number; list: Skill[] } | null = null

  /** Every skill on this Mac, merged by name (cached for a minute: folders change rarely). */
  list(fresh = false): Skill[] {
    if (!fresh && this.cache && Date.now() - this.cache.at < 60_000) return this.cache.list
    const found: Found[] = []
    for (const r of roots()) {
      const files: string[] = []
      // The skill file itself is one level below each folder listed.
      findSkillFiles(r.dir, r.depth + 1, files)
      for (const f of files) {
        const s = readSkill(f)
        if (!s) continue
        found.push({ source: r.source, path: f, name: s.name, description: s.description, size: s.body.length, ...(r.builtIn?.(f) ? { builtIn: true } : {}) })
      }
    }
    const list = mergeSkills(found)
    this.cache = { at: Date.now(), list }
    return list
  }

  get(idOrName: string): Skill | undefined {
    const id = idOrName.trim().toLowerCase()
    return this.list().find((s) => s.id === id || s.id === skillFolder(idOrName))
  }

  /** A skill's instructions (its SKILL.md body), read when it's used. */
  body(skill: Skill): string {
    for (const src of skill.sources) {
      const p = skill.paths[src]
      const s = p ? readSkill(p) : null
      if (s) return s.body
    }
    return ''
  }

  /** Copies a skill's folder into another app's skills folder. The caller has the user's yes. */
  share(skill: Skill, target: ShareTarget): string {
    if (skill.sources.includes(target)) throw new Error(`${skill.name} is already there.`)
    const from = skill.paths[skill.sources[0]]
    if (!from) throw new Error('That skill has no file.')
    const dest = path.join(shareDir(target), skillFolder(skill.name))
    if (fs.existsSync(dest)) throw new Error(`There's already a ${skillFolder(skill.name)} folder there, so nothing was changed.`)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.cpSync(path.dirname(from), dest, { recursive: true, errorOnExist: true, force: false, dereference: false })
    this.cache = null
    return dest
  }

  /** Saves a skill Watson made with the user (never over another one). */
  save(name: string, description: string, body: string): Skill {
    const dir = path.join(ownDir(), skillFolder(name))
    if (this.get(name)) throw new Error(`A skill called ${skillFolder(name)} already exists.`)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'SKILL.md'), skillMd(name, description, body))
    this.cache = null
    const made = this.get(name)
    if (!made) throw new Error('The skill was written but could not be read back.')
    return made
  }

  /**
   * Changes one of Watson's own skills (name, when to use it, instructions). A new name moves its folder; never onto
   * another skill. Other apps' skills are never written: the page offers "Make my own copy" for those.
   */
  update(skill: Skill, name: string, description: string, body: string): Skill {
    const p = skill.paths.watson
    if (!p) throw new Error(`${skill.name} belongs to another app; make your own copy to change it.`)
    const dir = path.dirname(p)
    if (path.dirname(dir) !== ownDir()) throw new Error('That skill isn’t in Watson’s own skills folder.')
    const folder = skillFolder(name)
    let target = dir
    if (folder !== path.basename(dir)) {
      if (this.get(name)) throw new Error(`A skill called ${folder} already exists.`)
      target = path.join(ownDir(), folder)
      fs.renameSync(dir, target)
    }
    fs.writeFileSync(path.join(target, 'SKILL.md'), skillMd(name, description, body))
    this.cache = null
    const made = this.get(name)
    if (!made) throw new Error('The skill was written but could not be read back.')
    return made
  }

  /** Removes one of Watson's own skills (never another app's). */
  remove(skill: Skill): void {
    const p = skill.paths.watson
    if (!p) throw new Error(`${skill.name} belongs to ${skill.sources.join(', ')}; Watson only removes its own skills.`)
    const dir = path.dirname(p)
    // Only ever one skill folder directly inside Watson's own skills folder.
    if (path.dirname(dir) !== ownDir() || !fs.existsSync(path.join(dir, 'SKILL.md'))) throw new Error('That skill isn’t in Watson’s own skills folder.')
    fs.rmSync(dir, { recursive: true, force: true })
    this.cache = null
  }
}
