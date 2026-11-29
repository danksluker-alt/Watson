// The Files library (the dashboard's Files tab) and how "my resume" becomes one file: categories,
// a suggested category from a file's name and folder, file kinds, and ranking candidates from the
// library and Spotlight. When two are about as likely (or none is), the caller opens the file
// picker instead of guessing. Pure, so it can be unit-tested.

export type FileKind = 'pdf' | 'doc' | 'sheet' | 'slides' | 'image' | 'text' | 'code' | 'archive' | 'audio' | 'video' | 'other'

/** A file kept in the library: a reference (path), never a copy. Removing it never deletes the file. */
export type LibraryFile = {
  id: string
  path: string
  name: string
  category: string
  addedAt: number
  size: number
  modified: number
  /** Set when the file is no longer at its path (moved, renamed or deleted). */
  missing?: boolean
  /** Where it seems to be now (same name and size, found by Spotlight): offered as a re-link. */
  movedTo?: string
}

export type FilesView = { categories: string[]; files: LibraryFile[] }

/** A file going along with a hand-off (on the card, the confirmation and the job). */
export type AttachedFile = { name: string; path: string; size: number; kind: FileKind; attached?: boolean }

export const DEFAULT_CATEGORIES = ['Resume & CV', 'School', 'Work', 'Personal', 'Bloom app']
export const OTHER = 'Other'

/** Above this an AI app may refuse the upload: the card says so. */
export const SIZE_WARN = 25 * 1024 * 1024

const EXT: Record<string, FileKind> = {
  pdf: 'pdf',
  doc: 'doc', docx: 'doc', pages: 'doc', rtf: 'doc', odt: 'doc',
  xls: 'sheet', xlsx: 'sheet', numbers: 'sheet', csv: 'sheet', tsv: 'sheet',
  ppt: 'slides', pptx: 'slides', key: 'slides',
  png: 'image', jpg: 'image', jpeg: 'image', heic: 'image', gif: 'image', webp: 'image', tiff: 'image', svg: 'image',
  txt: 'text', md: 'text', markdown: 'text',
  js: 'code', ts: 'code', tsx: 'code', py: 'code', swift: 'code', json: 'code', html: 'code', css: 'code', java: 'code', c: 'code', cpp: 'code', rb: 'code', go: 'code', rs: 'code',
  zip: 'archive', gz: 'archive', tar: 'archive', rar: 'archive', '7z': 'archive', dmg: 'archive',
  mp3: 'audio', m4a: 'audio', wav: 'audio', aiff: 'audio',
  mp4: 'video', mov: 'video', m4v: 'video', webm: 'video',
}

export const extOf = (name: string) => (/\.([a-z0-9]{1,8})$/i.exec(name)?.[1] ?? '').toLowerCase()
export const kindOf = (name: string): FileKind => EXT[extOf(name)] ?? 'other'

export function sizeLabel(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`
}

/** Words that point at a category, for its name and for requests ("my resume", "my school essay"). */
const CATEGORY_WORDS: [RegExp, RegExp][] = [
  [/resume|cv\b|curriculum/i, /\b(r[eé]sum[eé]s?|cvs?|curriculum vitae|cover letter)\b/i],
  [/school/i, /\b(school|homework|assignment|essay|class|course|syllabus|lecture|transcript|university|college|exam|study|thesis|lab report|semester)\b/i],
  [/work/i, /\b(work|invoice|report|meeting|contract|proposal|client|budget|offer letter|timesheet|roadmap|deck)\b/i],
  [/personal/i, /\b(passport|tax(es)?|insurance|medical|bank|lease|personal|family|license|birth certificate|w-?2|1099)\b/i],
  [/bloom/i, /\bbloom\b/i],
]

/** The words of a category's own name ("Bloom app" → bloom, app). */
const nameWords = (c: string) => c.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !['and', 'the', 'app', 'files'].includes(w))

/** Whether a text (a file name, a folder, a request) points at this category. */
export function matchesCategory(category: string, text: string): boolean {
  const t = text.toLowerCase()
  for (const [cat, words] of CATEGORY_WORDS) if (cat.test(category) && words.test(t)) return true
  return nameWords(category).some((w) => new RegExp(`\\b${w}`, 'i').test(t))
}

/** A category for a new file from its name and folder ('' when nothing fits: the user picks). */
export function suggestCategory(name: string, filePath: string, categories: string[] = DEFAULT_CATEGORIES): string {
  const stem = name.replace(/\.[^.]+$/, '').replace(/[_\-.]+/g, ' ')
  // The name says more than the folder ("Resume.pdf" in ~/Documents/School is still a resume), and a
  // category's own name in it more than a related word ("Bloom roadmap" is Bloom, not Work).
  for (const c of categories) if (nameWords(c).some((w) => new RegExp(`\\b${w}`, 'i').test(stem))) return c
  for (const c of categories) if (matchesCategory(c, stem)) return c
  const folders = filePath.split('/').slice(-4, -1).join(' ').replace(/[_\-.]+/g, ' ')
  for (const c of categories) if (matchesCategory(c, folders)) return c
  return ''
}

const FILLER = new Set(['my', 'the', 'a', 'an', 'file', 'files', 'document', 'doc', 'latest', 'newest', 'recent', 'current', 'last', 'this', 'that', 'of', 'for', 'from', 'with', 'in', 'on', 'to', 'and', 'me', 'please'])

/** The words that matter in "my latest resume", for names and Spotlight. */
export function queryWords(query: string): string[] {
  return query
    .toLowerCase()
    .replace(/[’']s\b/g, '')
    .split(/[^a-z0-9é]+/)
    .filter((w) => w.length > 1 && !FILLER.has(w))
}

export type Candidate = { name: string; path: string; modified: number; size?: number; category?: string; source: 'library' | 'spotlight' }

/** How well a file fits a request: words in its name, its category, then recency (up to 1 point). */
export function scoreFile(query: string, f: Candidate, now = Date.now()): number {
  const words = queryWords(query)
  const stem = f.name.toLowerCase().replace(/\.[^.]+$/, '').replace(/[_\-.]+/g, ' ')
  const folder = f.path.toLowerCase()
  let s = 0
  for (const w of words) {
    const syn = CATEGORY_WORDS.find(([, re]) => re.test(w))?.[1]
    if (new RegExp(`\\b${w}`).test(stem) || (syn && syn.test(stem))) s += 2
    else if (folder.includes(w)) s += 0.5
  }
  if (f.category && words.length && words.some((w) => matchesCategory(f.category!, w))) s += 2
  if (f.source === 'library') s += 0.5
  const ageDays = Math.max(0, (now - f.modified) / 86_400_000)
  return s + Math.max(0, 1 - ageDays / 365)
}

export type Resolution = { pick: Candidate | null; options: Candidate[]; why: 'library' | 'spotlight' | 'ambiguous' | 'none' }

/**
 * The file a request means. A clear best match is picked; two about as likely (within half a point:
 * recency alone doesn't decide between two resumes from this year) or nothing that fits → no pick,
 * and the caller opens the picker with the options' folder.
 */
export function resolveFile(query: string, library: Candidate[], found: Candidate[], now = Date.now()): Resolution {
  const words = queryWords(query)
  const rank = (list: Candidate[]) =>
    list
      .map((c) => ({ c, s: scoreFile(query, c, now) }))
      .filter((x) => x.s >= 2) // a word of the request is in its name or category
      .sort((a, b) => b.s - a.s)
  if (!words.length) return { pick: null, options: [], why: 'none' }
  const lib = rank(library)
  if (lib.length) {
    if (lib.length === 1 || lib[0].s - lib[1].s >= 0.5) return { pick: lib[0].c, options: lib.map((x) => x.c), why: 'library' }
    return { pick: null, options: lib.slice(0, 6).map((x) => x.c), why: 'ambiguous' }
  }
  const seen = new Set(library.map((c) => c.path))
  const sp = rank(found.filter((c) => !seen.has(c.path)))
  if (!sp.length) return { pick: null, options: [], why: 'none' }
  if (sp.length === 1 || sp[0].s - sp[1].s >= 0.5) return { pick: sp[0].c, options: sp.map((x) => x.c), why: 'spotlight' }
  return { pick: null, options: sp.slice(0, 6).map((x) => x.c), why: 'ambiguous' }
}

/** Picker filters for a request: documents for a resume or an essay, pictures for a photo. */
export function pickerFilters(query: string): { name: string; extensions: string[] }[] {
  const q = query.toLowerCase()
  if (/\b(photo|picture|image|screenshot|headshot)s?\b/.test(q)) return [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'heic', 'gif', 'webp'] }]
  if (/\b(r[eé]sum[eé]|cv|cover letter|essay|letter|document|report|paper|contract|transcript)s?\b/.test(q)) return [{ name: 'Documents', extensions: ['pdf', 'doc', 'docx', 'pages', 'rtf', 'txt', 'md', 'odt'] }]
  return []
}

/** Files that can't go to an AI app (folders and apps) and ones worth a warning (large). */
export function attachProblem(f: { name: string; size: number; isDir?: boolean }): string | null {
  if (f.isDir || /\.app$/i.test(f.name)) return `${f.name} is a folder or an app, not a file.`
  return null
}
