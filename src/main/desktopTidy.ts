// "Organize my desktop": files on the Desktop (top level only) go into folders by kind, on the
// Desktop itself. Folders, aliases, links and hidden files stay where they are. Nothing is ever
// deleted: files are moved (renamed "name 2.ext" on a clash) and every move is logged so one Undo
// puts them all back. No Electron here, so it can be tested on temp folders.
import fs from 'node:fs'
import path from 'node:path'
import type { TidyGroup } from '../shared/types'

export type DeskEntry = { name: string; isDir: boolean; isLink: boolean; isAlias: boolean; mtimeMs: number }
export type TidyPlan = { moves: { name: string; folder: string }[]; left: number }
export type UndoLog = { id: string; at: number; dir: string; moves: { from: string; to: string }[]; created: string[] }

export const FOLDERS = ['Screenshots', 'Images', 'PDFs', 'Documents', 'Videos', 'Audio', 'Archives', 'Code', 'Apps & Installers', 'Other', 'Archive'] as const

const EXT: Record<string, string> = {}
const add = (folder: string, list: string) => list.split(' ').forEach((e) => (EXT[e] = folder))
add('Images', 'png jpg jpeg gif heic heif webp tif tiff bmp svg raw cr2 cr3 nef arw dng psd ai avif ico')
add('PDFs', 'pdf')
add('Documents', 'doc docx pages txt rtf rtfd md odt ods odp xls xlsx numbers csv tsv key ppt pptx epub')
add('Videos', 'mov mp4 m4v avi mkv webm wmv')
add('Audio', 'mp3 m4a wav aif aiff flac aac ogg opus')
add('Archives', 'zip tar gz tgz bz2 xz 7z rar')
add('Code', 'js mjs cjs ts tsx jsx py rb go rs swift java kt c cc cpp h hpp cs php html css scss json yml yaml toml sh zsh ipynb sql xml')
add('Apps & Installers', 'dmg pkg mpkg app')

const SCREENSHOT = /^(screenshot|screen shot|cleanshot|capture d[’']écran|bildschirmfoto|schermata)\b/i
/** Packages (folders that macOS shows as one file). */
const PACKAGE = /\.(app|pages|numbers|key|rtfd|bundle)$/i

/** Where one Desktop item goes, or null to leave it. */
export function folderFor(e: Pick<DeskEntry, 'name' | 'isDir' | 'isLink' | 'isAlias'>): string | null {
  if (e.name.startsWith('.') || e.name === 'Icon\r' || e.isLink || e.isAlias) return null
  if (e.isDir && !PACKAGE.test(e.name)) return null
  const ext = path.extname(e.name).slice(1).toLowerCase()
  const kind = EXT[ext]
  if (SCREENSHOT.test(e.name) && (kind === 'Images' || kind === 'Videos')) return kind === 'Images' ? 'Screenshots' : 'Videos'
  return kind ?? 'Other'
}

const month = (ms: number) => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

/** The plan: which file goes into which folder ("Screenshots/2026-11" when sorted by month). */
export function planTidy(entries: DeskEntry[], opts: { archiveDays?: number; screenshotsByMonth?: boolean; now?: number } = {}): TidyPlan {
  const now = opts.now ?? Date.now()
  const moves: TidyPlan['moves'] = []
  let left = 0
  for (const e of entries) {
    let folder = folderFor(e)
    if (!folder) {
      if (!e.name.startsWith('.')) left++
      continue
    }
    if (opts.archiveDays && now - e.mtimeMs > opts.archiveDays * 86_400_000) folder = 'Archive'
    else if (folder === 'Screenshots' && opts.screenshotsByMonth) folder = `Screenshots/${month(e.mtimeMs)}`
    moves.push({ name: e.name, folder })
  }
  return { moves, left }
}

/** Folder → count and a few names, for the preview card (biggest first). */
export function groupsOf(plan: TidyPlan): TidyGroup[] {
  const map = new Map<string, string[]>()
  for (const m of plan.moves) {
    const top = m.folder.split('/')[0]
    map.set(top, [...(map.get(top) ?? []), m.name])
  }
  return [...map.entries()].map(([folder, names]) => ({ folder, count: names.length, names: names.slice(0, 3) })).sort((a, b) => b.count - a.count)
}

/** Finder's way with clashes: "photo.png" → "photo 2.png" → "photo 3.png". */
export function uniqueName(taken: (name: string) => boolean, name: string): string {
  if (!taken(name)) return name
  const ext = path.extname(name)
  const stem = ext && !name.startsWith('.') ? name.slice(0, -ext.length) : name
  const e = stem === name ? '' : ext
  for (let i = 2; i < 10_000; i++) {
    const n = `${stem} ${i}${e}`
    if (!taken(n)) return n
  }
  return `${stem} ${Date.now()}${e}`
}

/** A Finder alias starts with "book" … "mark". */
function isAlias(file: string): boolean {
  try {
    const fd = fs.openSync(file, 'r')
    const buf = Buffer.alloc(16)
    fs.readSync(fd, buf, 0, 16, 0)
    fs.closeSync(fd)
    return buf.toString('latin1', 0, 4) === 'book' && buf.toString('latin1', 8, 12) === 'mark'
  } catch {
    return false
  }
}

/** The Desktop's top level (hidden files left out). */
export function scanDesktop(dir: string): DeskEntry[] {
  const out: DeskEntry[] = []
  for (const name of fs.readdirSync(dir)) {
    if (name.startsWith('.')) continue
    const full = path.join(dir, name)
    try {
      const l = fs.lstatSync(full)
      out.push({ name, isDir: l.isDirectory(), isLink: l.isSymbolicLink(), isAlias: l.isFile() && l.size < 1_000_000 && isAlias(full), mtimeMs: l.mtimeMs })
    } catch {
      /* gone meanwhile */
    }
  }
  return out
}

/** Does the plan: moves (never copies or deletes), returns the undo log (also saved to `logFile`). */
export function applyTidy(dir: string, plan: TidyPlan, logFile: string, id: string): UndoLog {
  const log: UndoLog = { id, at: Date.now(), dir, moves: [], created: [] }
  try {
    moveAll(dir, plan, log)
  } finally {
    // Whatever moved before a failure can still be undone.
    fs.mkdirSync(path.dirname(logFile), { recursive: true })
    fs.writeFileSync(logFile, JSON.stringify(log))
  }
  return log
}

function moveAll(dir: string, plan: TidyPlan, log: UndoLog) {
  for (const m of plan.moves) {
    const from = path.join(dir, m.name)
    if (!fs.existsSync(from)) continue
    const destDir = path.join(dir, m.folder)
    // Each level that didn't exist is remembered, so undo can take away the empty folders it made.
    const parts = m.folder.split('/')
    for (let i = 1; i <= parts.length; i++) {
      const d = path.join(dir, ...parts.slice(0, i))
      if (!fs.existsSync(d)) {
        fs.mkdirSync(d)
        log.created.push(d)
      }
    }
    const to = path.join(destDir, uniqueName((n) => fs.existsSync(path.join(destDir, n)), m.name))
    try {
      fs.renameSync(from, to)
      log.moves.push({ from, to })
    } catch {
      /* in use or not allowed: it stays */
    }
  }
}

export function readUndo(logFile: string): UndoLog | null {
  try {
    const l = JSON.parse(fs.readFileSync(logFile, 'utf8')) as UndoLog
    return Array.isArray(l.moves) ? l : null
  } catch {
    return null
  }
}

/** Puts every moved file back under its old name (or "name 2" if a new file took it), then removes the empty folders it made. */
export function undoTidy(logFile: string): { restored: number; renamed: number; missing: number } | null {
  const log = readUndo(logFile)
  if (!log) return null
  let restored = 0
  let renamed = 0
  let missing = 0
  for (const m of [...log.moves].reverse()) {
    if (!fs.existsSync(m.to)) {
      missing++
      continue
    }
    let back = m.from
    if (fs.existsSync(back)) {
      back = path.join(path.dirname(m.from), uniqueName((n) => fs.existsSync(path.join(path.dirname(m.from), n)), path.basename(m.from)))
      renamed++
    }
    try {
      fs.renameSync(m.to, back)
      restored++
    } catch {
      missing++
    }
  }
  for (const d of [...log.created].reverse()) {
    try {
      const left = fs.readdirSync(d).filter((n) => n !== '.DS_Store')
      if (!left.length) fs.rmSync(d, { recursive: true, force: true })
    } catch {
      /* already gone */
    }
  }
  fs.rmSync(logFile, { force: true })
  return { restored, renamed, missing }
}
