// The Files library: files the user keeps at hand in categories (the dashboard's Files tab), so
// "send my resume to Claude" knows which file is meant. Only references are kept (path, name, size,
// date) in files.json; a file is never copied, moved or deleted. A file that is no longer at its
// path is marked missing, and Spotlight looks for it by name and size to offer a re-link.
// Also the file picker (with a test seam) and opening / revealing files.
import { app, dialog, nativeImage, shell } from 'electron'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import { DEFAULT_CATEGORIES, kindOf, OTHER, suggestCategory, type AttachedFile, type Candidate, type FilesView, type LibraryFile } from '@shared/files'
import type { CategoryEdit } from '@shared/types'
import { findFiles } from './tools/files'

const MAX_FILES = 400
let seq = 0
const newId = () => `f${Date.now().toString(36)}${(++seq).toString(36)}`

type Data = { categories: string[]; files: LibraryFile[] }

export type PickOptions = { title: string; defaultPath?: string; filters?: { name: string; extensions: string[] }[]; multiple?: boolean }

/** Test seam (WATSON_FAKE_OS): picks come from a queue the test fills; every call is recorded. */
type PickSeam = { __watsonPickQueue?: (string[] | null)[]; __watsonPicks?: PickOptions[]; __watsonFileActions?: { action: string; path: string }[] }
const seam = globalThis as PickSeam

/**
 * The macOS file picker, in front of everything (Watson has no Dock icon, so it's brought forward
 * first). Resolves with the chosen paths; [] when cancelled.
 */
export async function pickFiles(opts: PickOptions): Promise<string[]> {
  if (process.env.WATSON_FAKE_OS) {
    ;(seam.__watsonPicks ??= []).push(opts)
    const next = (seam.__watsonPickQueue ??= []).shift()
    return next ?? []
  }
  // Its own window, not a sheet on Watson's see-through overlay.
  app.focus({ steal: true })
  const props: ('openFile' | 'multiSelections')[] = opts.multiple ? ['openFile', 'multiSelections'] : ['openFile']
  const r = await dialog.showOpenDialog({ title: opts.title, message: opts.title, defaultPath: opts.defaultPath, buttonLabel: 'Choose', properties: props, filters: opts.filters?.length ? [...opts.filters, { name: 'All files', extensions: ['*'] }] : undefined })
  return r.canceled ? [] : r.filePaths
}

export function openFile(p: string) {
  if (process.env.WATSON_FAKE_OS) return void (seam.__watsonFileActions ??= []).push({ action: 'open', path: p })
  void shell.openPath(p)
}

export function revealFile(p: string) {
  if (process.env.WATSON_FAKE_OS) return void (seam.__watsonFileActions ??= []).push({ action: 'reveal', path: p })
  shell.showItemInFolder(p)
}

/** A file as it goes along with a hand-off (null: not a file, or not there). */
export function attachedFile(p: string): (AttachedFile & { isDir: boolean }) | null {
  try {
    const st = fs.statSync(p)
    const name = path.basename(p)
    return { name, path: p, size: st.size, kind: kindOf(name), isDir: st.isDirectory() || p.endsWith('.app') }
  } catch {
    return null
  }
}

export class FileLibrary extends EventEmitter {
  private data: Data = { categories: [...DEFAULT_CATEGORIES], files: [] }
  private thumbs = new Map<string, string | null>()
  private looking = new Set<string>()
  /** When Spotlight last looked for each missing file: not again for a while if it found nothing. */
  private lookedAt = new Map<string, number>()

  constructor(private file = () => path.join(app.getPath('userData'), 'files.json')) {
    super()
  }

  restore() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file(), 'utf8')) as Partial<Data>
      this.data = {
        categories: Array.isArray(raw.categories) ? raw.categories.filter((c) => typeof c === 'string' && c.trim()) : [...DEFAULT_CATEGORIES],
        files: Array.isArray(raw.files) ? raw.files.filter((f) => f && typeof f.path === 'string' && typeof f.id === 'string') : [],
      }
    } catch {
      /* first run: the default categories */
    }
  }

  private save() {
    try {
      fs.mkdirSync(path.dirname(this.file()), { recursive: true })
      fs.writeFileSync(this.file(), JSON.stringify(this.data, null, 1))
    } catch (e) {
      console.error('[watson] the files library could not be saved:', e instanceof Error ? e.message : e)
    }
    this.emit('change')
  }

  /** The library with each file checked on disk (missing ones are looked for in the background). */
  view(): FilesView {
    let changed = false
    for (const f of this.data.files) {
      let st: fs.Stats | null = null
      try {
        st = fs.statSync(f.path)
      } catch {
        st = null
      }
      const missing = !st || st.isDirectory()
      if (missing !== Boolean(f.missing)) {
        f.missing = missing || undefined
        if (!missing) f.movedTo = undefined
        changed = true
      }
      if (st && !missing && (st.size !== f.size || Math.round(st.mtimeMs) !== f.modified)) {
        f.size = st.size
        f.modified = Math.round(st.mtimeMs)
        changed = true
      }
      if (missing && !f.movedTo) void this.lookFor(f)
    }
    if (changed) this.save()
    return { categories: [...this.data.categories], files: this.data.files.map((f) => ({ ...f })) }
  }

  /** Spotlight, for a missing file: the same name (and size, when there are several). */
  private async lookFor(f: LibraryFile) {
    if (this.looking.has(f.id) || Date.now() - (this.lookedAt.get(f.id) ?? 0) < 10 * 60_000) return
    this.looking.add(f.id)
    this.lookedAt.set(f.id, Date.now())
    try {
      const found = (await findFiles(f.name.replace(/\.[^.]+$/, ''), 12).catch(() => [])).filter((x) => x.name === f.name && x.path !== f.path)
      const best = found.find((x) => {
        try {
          return fs.statSync(x.path).size === f.size
        } catch {
          return false
        }
      }) ?? (found.length === 1 ? found[0] : undefined)
      const cur = this.data.files.find((x) => x.id === f.id)
      if (best && cur?.missing && !cur.movedTo) {
        cur.movedTo = best.path
        this.save()
      }
    } finally {
      this.looking.delete(f.id)
    }
  }

  get categories(): string[] {
    return [...this.data.categories]
  }

  /** Library files as candidates for "my resume" (present ones only). */
  candidates(): Candidate[] {
    return this.view().files.filter((f) => !f.missing).map((f) => ({ name: f.name, path: f.path, modified: f.modified, size: f.size, category: f.category, source: 'library' as const }))
  }

  /** Adds files by path. A file already in the library just moves to the category given. */
  add(paths: string[], category?: string): { added: LibraryFile[]; skipped: string[] } {
    const added: LibraryFile[] = []
    const skipped: string[] = []
    for (const p of paths) {
      const a = attachedFile(p)
      if (!a || a.isDir) {
        skipped.push(path.basename(p))
        continue
      }
      const cat = category && this.data.categories.includes(category) ? category : category === OTHER ? OTHER : suggestCategory(a.name, p, this.data.categories) || OTHER
      const existing = this.data.files.find((f) => f.path === p)
      if (existing) {
        if (category) existing.category = cat
        added.push(existing)
        continue
      }
      let modified = Date.now()
      try {
        modified = Math.round(fs.statSync(p).mtimeMs)
      } catch {
        /* checked above */
      }
      const f: LibraryFile = { id: newId(), path: p, name: a.name, category: cat, addedAt: Date.now(), size: a.size, modified }
      this.data.files.push(f)
      added.push(f)
    }
    if (this.data.files.length > MAX_FILES) this.data.files = this.data.files.slice(-MAX_FILES)
    if (added.length) {
      this.save()
      console.log(`[watson] files library: ${added.length} added`)
    }
    return { added, skipped }
  }

  /** Out of the library. The file itself is not touched. */
  remove(id: string): boolean {
    const before = this.data.files.length
    this.data.files = this.data.files.filter((f) => f.id !== id)
    this.thumbs.delete(id)
    if (this.data.files.length === before) return false
    this.save()
    return true
  }

  setCategory(id: string, category: string) {
    const f = this.data.files.find((x) => x.id === id)
    if (!f || !(this.data.categories.includes(category) || category === OTHER)) return
    f.category = category
    this.save()
  }

  editCategories(e: CategoryEdit) {
    const clean = (n: unknown) => String(n ?? '').replace(/\s+/g, ' ').trim().slice(0, 40)
    const cats = this.data.categories
    if (e.type === 'add') {
      const n = clean(e.name)
      if (n && n !== OTHER && !cats.some((c) => c.toLowerCase() === n.toLowerCase())) cats.push(n)
    } else if (e.type === 'rename') {
      const to = clean(e.to)
      const i = cats.indexOf(e.from)
      if (i < 0 || !to || to === OTHER || cats.some((c) => c !== e.from && c.toLowerCase() === to.toLowerCase())) return
      cats[i] = to
      for (const f of this.data.files) if (f.category === e.from) f.category = to
    } else {
      const i = cats.indexOf(e.name)
      if (i < 0) return
      cats.splice(i, 1)
      // Its files stay in the library, under Other.
      for (const f of this.data.files) if (f.category === e.name) f.category = OTHER
    }
    this.save()
  }

  /** Points a missing file at its new place. */
  relink(id: string, newPath: string): boolean {
    const f = this.data.files.find((x) => x.id === id)
    const a = attachedFile(newPath)
    if (!f || !a || a.isDir) return false
    f.path = newPath
    f.name = a.name
    f.size = a.size
    f.missing = undefined
    f.movedTo = undefined
    try {
      f.modified = Math.round(fs.statSync(newPath).mtimeMs)
    } catch {
      /* checked above */
    }
    this.thumbs.delete(id)
    this.save()
    return true
  }

  get(id: string): LibraryFile | undefined {
    return this.data.files.find((f) => f.id === id)
  }

  /** A Quick Look preview, small (null: an icon is shown instead). Cached per file. */
  async thumb(id: string): Promise<string | null> {
    const f = this.get(id)
    if (!f || f.missing) return null
    const key = `${id}:${f.modified}`
    if (this.thumbs.has(key)) return this.thumbs.get(key) ?? null
    let url: string | null = null
    try {
      if (process.platform === 'darwin' && !process.env.WATSON_FAKE_OS) {
        const img = await nativeImage.createThumbnailFromPath(f.path, { width: 240, height: 240 })
        url = img.isEmpty() ? null : img.toDataURL()
      }
    } catch {
      url = null
    }
    this.thumbs.set(key, url)
    return url
  }
}
