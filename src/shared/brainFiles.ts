// Watson's Brain as plain notes (pure, tested in tests/brainFiles.test.ts). The brain lives in brain.json; this turns it
// into a folder of Markdown files you can open in Finder or as an Obsidian vault ("Watson Brain": one note per area,
// Preferences, and "About me" linking them), reads your edits to those notes back (each line carries its item's id as an
// Obsidian block id, "^f1ab2"), and builds the short block Watson keeps in other AI tools' own memory files
// (~/.claude/CLAUDE.md, ~/.codex/AGENTS.md, ~/.gemini/GEMINI.md) between two markers, never touching the rest of the file.
import { PREFS_AREA, promptLines, type BrainArea, type BrainItem, type BrainProfile, type ItemKind } from './profile.ts'

export const BRAIN_FOLDER = 'Watson Brain'
export const INDEX_NOTE = 'About me'

/** Sections of a note, in order; their headings say what kind each line is. */
const SECTIONS: { kind: ItemKind; title: string }[] = [
  { kind: 'fact', title: 'Facts' },
  { kind: 'goal', title: 'Goals and projects' },
  { kind: 'task', title: 'Routines' },
  { kind: 'pref', title: 'How I like it' },
  { kind: 'person', title: 'People' },
]
const KIND_OF_TITLE = new Map(SECTIONS.map((s) => [s.title.toLowerCase(), s.kind]))

/** A note's file name for an area ("School" → "School.md"); characters Finder or Obsidian dislike become spaces. */
export function noteName(area: string): string {
  const n = area
    .replace(/[\\/:*?"<>|#^[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
  return n && n.toLowerCase() !== INDEX_NOTE.toLowerCase() ? n : 'Notes'
}

const line = (i: BrainItem) => `- ${i.text.replace(/\s*\^[\w-]+\s*$/, '').replace(/\n+/g, ' ')} ^${i.id}`

/** One area's note. */
export function areaNote(a: { name: string; icon?: string; items: BrainItem[] }): string {
  const out = [`# ${a.icon ? `${a.icon} ` : ''}${a.name}`, '']
  for (const s of SECTIONS) {
    const items = a.items.filter((i) => i.kind === s.kind)
    if (!items.length) continue
    out.push(`## ${s.title}`, ...items.map(line), '')
  }
  if (out.length === 2) out.push('## Facts', '')
  return `${out.join('\n').trimEnd()}\n`
}

/** An area the digest named "Preferences" is the same place as the global preferences (one note, like the page's one tile). */
export const isPrefsArea = (a: { name: string }) => a.name.trim().toLowerCase().replace(/s$/, '') === 'preference'
/** Everything in the Preferences note: the global preferences and any "Preferences" area's items. */
export const prefItems = (p: BrainProfile): BrainItem[] => [...p.prefs, ...p.areas.filter(isPrefsArea).flatMap((a) => a.items)]

/** The Preferences note (how you like things done, the tools you use). */
export const prefsNote = (p: BrainProfile) => areaNote({ name: PREFS_AREA, icon: '⚙️', items: prefItems(p).map((i) => ({ ...i, kind: 'pref' as const })) })

/** "About me": what the folder is and a link to every note. */
export function indexNote(p: BrainProfile): string {
  const links = [...p.areas.filter((a) => !isPrefsArea(a)).map((a) => `- [[${noteName(a.name)}]]${a.items.length ? ` · ${a.items.length}` : ''}`), `- [[${PREFS_AREA}]]${prefItems(p).length ? ` · ${prefItems(p).length}` : ''}`]
  return [
    `# ${INDEX_NOTE}`,
    '',
    'What Watson knows about me, learned from my chats with Watson and my AI agents. Watson shares a short version with my AI tools so none of them starts from zero.',
    '',
    'Edit any note: add a line, change one or delete it, and Watson picks it up. Lines I add here count as mine (Watson never changes them).',
    '',
    ...links,
    '',
  ].join('\n')
}

/** Every note Watson writes: file name → content. */
export function brainNotes(p: BrainProfile): Map<string, string> {
  const notes = new Map<string, string>()
  notes.set(`${INDEX_NOTE}.md`, indexNote(p))
  notes.set(`${PREFS_AREA}.md`, prefsNote(p))
  for (const a of p.areas) {
    if (isPrefsArea(a)) continue
    let n = noteName(a.name)
    while (notes.has(`${n}.md`)) n = `${n} 2`
    notes.set(`${n}.md`, areaNote(a))
  }
  return notes
}

export type NoteLine = { id?: string; text: string; kind: ItemKind }

/** The lines of a note you edited: each list item, the section it's under, and its id when it still has one. */
export function readNote(md: string): NoteLine[] {
  const out: NoteLine[] = []
  let kind: ItemKind = 'fact'
  for (const raw of md.split('\n')) {
    const h = /^#{2,6}\s+(.+?)\s*$/.exec(raw)
    if (h) {
      kind = KIND_OF_TITLE.get(h[1].toLowerCase()) ?? kind
      continue
    }
    const m = /^\s*[-*+]\s+(?:\[[ xX]\]\s+)?(.*)$/.exec(raw)
    if (!m) continue
    const idm = /\s+\^([a-z0-9-]+)\s*$/i.exec(m[1])
    const text = (idm ? m[1].slice(0, idm.index) : m[1]).replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_x, a, b) => b ?? a).trim()
    if (!text) continue
    out.push({ ...(idm ? { id: idm[1] } : {}), text, kind })
  }
  return out
}

export type NoteChange = { type: 'update'; id: string; text: string } | { type: 'remove'; id: string } | { type: 'add'; kind: ItemKind; text: string }

/** What your edit of a note changed, against the items Watson wrote there. Unknown ids count as new lines. */
export function noteChanges(items: BrainItem[], lines: NoteLine[]): NoteChange[] {
  const byId = new Map(items.map((i) => [i.id, i]))
  const seen = new Set<string>()
  const out: NoteChange[] = []
  for (const l of lines) {
    const it = l.id ? byId.get(l.id) : undefined
    if (it && !seen.has(it.id)) {
      seen.add(it.id)
      if (it.text !== l.text) out.push({ type: 'update', id: it.id, text: l.text })
    } else out.push({ type: 'add', kind: l.kind, text: l.text })
  }
  for (const i of items) if (!seen.has(i.id)) out.push({ type: 'remove', id: i.id })
  return out
}

/** Which area a note belongs to (by its file name). */
export function areaOfNote(p: BrainProfile, file: string): BrainArea | 'prefs' | null {
  const base = file.replace(/\.md$/i, '')
  if (base.toLowerCase() === PREFS_AREA.toLowerCase()) return 'prefs'
  return p.areas.find((a) => noteName(a.name) === base) ?? null
}

// ---- The block in other AI tools' memory files ----

export const BLOCK_START = '<!-- watson-brain:start -->'
export const BLOCK_END = '<!-- watson-brain:end -->'

/** The block for an AI tool's memory file ('' when Watson knows nothing yet). */
export function agentBlock(p: BrainProfile): string {
  const body = promptLines(p)
  if (!body) return ''
  // Written as the user's own note ("How I like things"), not Watson's notes about them.
  const lines = body.split('\n').slice(1).map((l) => l.replace(/^- How they like things:/, '- How I like things:'))
  return [
    BLOCK_START,
    '## About me (kept up to date by Watson)',
    '',
    'Background about me from Watson, my Mac assistant, learned from my chats. Use it when it helps; don’t recite it. My full notes are in ~/Watson Brain.',
    '',
    ...lines,
    BLOCK_END,
  ].join('\n')
}

/** A memory file with Watson's block put in (replacing the old one) or taken out (block ''); the rest stays as it was. */
export const withBlock = (file: string, block: string) => withMarked(file, block, BLOCK_START, BLOCK_END)

/** Text with the part between two markers replaced (or added at the end, or taken out with block ''). */
export function withMarked(file: string, block: string, start: string, end: string): string {
  const a = file.indexOf(start)
  const b = file.indexOf(end, a)
  if (a >= 0 && b > a) {
    const before = file.slice(0, a).replace(/\n+$/, '')
    const after = file.slice(b + end.length).replace(/^\n+/, '')
    if (!block) return [before, after].filter(Boolean).join('\n\n') + (before || after ? '\n' : '')
    return [before, block, after].filter(Boolean).join('\n\n') + '\n'
  }
  if (!block) return file
  const base = file.replace(/\n+$/, '')
  return base ? `${base}\n\n${block}\n` : `${block}\n`
}

// ---- The part in your AI websites' personal instructions (Claude, ChatGPT) ----

export const WEB_START = '[About me, kept up to date by Watson]'
export const WEB_END = '[End of Watson’s notes]'

/** Plain text (no Markdown comments: the sites show the box as typed), at most `max` characters with the markers. */
export function webBlock(p: BrainProfile, max: number): string {
  const body = promptLines(p)
  if (!body) return ''
  const room = max - WEB_START.length - WEB_END.length - 2
  const out: string[] = []
  let used = 0
  for (const l of body.split('\n').slice(1).map((x) => x.replace(/^- How they like things:/, '- How I like things:'))) {
    if (used + l.length + 1 > room) break
    out.push(l)
    used += l.length + 1
  }
  return out.length ? [WEB_START, ...out, WEB_END].join('\n') : ''
}
