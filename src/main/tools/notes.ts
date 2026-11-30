// Apple Notes through AppleScript. Watson can list, search, read and create notes,
// never edit or delete them.
import type { NotesData } from '@shared/types'
import { notesError, noteStem } from './appleParse'
import { asString, FS, osascript as run, RS } from './os'

/** Notes hangs (rather than failing) while macOS waits for you to allow Watson to control it. */
const osascript = (script: string, timeoutMs?: number) =>
  run(script, timeoutMs).catch((e: Error) => {
    if (/took too long/.test(e.message)) throw new Error('Apple Notes didn’t answer. If macOS is asking whether Watson may control Notes, click OK, then try again.')
    if (/-1743|not allowed/i.test(e.message)) throw new Error('macOS blocked Watson from reading Notes. Allow it in System Settings → Privacy & Security → Automation → Watson → Notes.')
    throw new Error(notesError(e.message))
  })

type Note = NotesData['notes'][number]

/** Needs `x`, `p` and `fn` (the folder: set by FOLDER, since some notes' container has no name). */
const LIST_FIELDS = `(id of x) & fs & (name of x) & fs & ((modification date of x) as «class isot» as string) & fs & fn & fs & p`
const FOLDER = `
        set fn to ""
        try
          set fn to (name of container of x) as text
        end try`

function listScript(filter: string, limit: number) {
  return `
    set fs to character id 31
    set rs to character id 30
    tell application "Notes"
      set found to ${filter}
      set out to ""
      set n to count of found
      if n > ${limit} then set n to ${limit}
      repeat with i from 1 to n
        set x to item i of found
        set p to plaintext of x
        if length of p > 160 then set p to text 1 thru 160 of p${FOLDER}
        set out to out & ${LIST_FIELDS} & rs
      end repeat
      return out
    end tell`
}

function parse(out: string): Note[] {
  return out
    .split(RS)
    .filter((r) => r.includes(FS))
    .map((r) => {
      const [id, title, modified, folder, snippet] = r.split(FS)
      const body = (snippet ?? '').replace(/\s+/g, ' ').trim()
      // Notes repeats the title as the first line of the text.
      const clean = body.startsWith(title) ? body.slice(title.length).trim() : body
      return { id, title, modified: Date.parse(modified) || 0, folder, snippet: clean }
    })
    .sort((a, b) => b.modified - a.modified)
}

/**
 * The newest notes. Reading every note's text one by one is slow with a big iCloud library
 * (it once took over 20 s), so first get all ids and dates in one request, then read only the newest.
 */
export async function recentNotes(limit = 8): Promise<NotesData> {
  const index = await osascript(
    `
    set fs to character id 31
    set rs to character id 30
    tell application "Notes"
      set ids to id of notes
      set ds to modification date of notes
    end tell
    set out to ""
    repeat with i from 1 to count of ids
      set out to out & (item i of ids) & fs & ((item i of ds) as «class isot» as string) & rs
    end repeat
    return out`,
    20_000,
  )
  const newest = index
    .split(RS)
    .filter((r) => r.includes(FS))
    .map((r) => {
      const [id, modified] = r.split(FS)
      return { id, at: Date.parse(modified) || 0 }
    })
    .sort((a, b) => b.at - a.at)
    .slice(0, limit)
  if (!newest.length) return { notes: [] }
  const list = `{${newest.map((n) => asString(n.id)).join(', ')}}`
  // Only a handful of notes, fetched directly by id.
  const out = await osascript(
      `
      set fs to character id 31
      set rs to character id 30
      set out to ""
      tell application "Notes"
        repeat with nid in ${list}
          set x to note id nid
          set p to plaintext of x
          if length of p > 160 then set p to text 1 thru 160 of p${FOLDER}
          set out to out & ${LIST_FIELDS} & rs
        end repeat
      end tell
      return out`,
    15_000,
  )
  return { notes: parse(out).slice(0, limit) }
}

export async function searchNotes(query: string): Promise<NotesData> {
  const find = async (words: string) => {
    const q = asString(words)
    return parse(await osascript(listScript(`(notes whose name contains ${q} or plaintext contains ${q})`, 12), 20_000))
  }
  let notes = await find(query)
  // "grocery" doesn't contain-match "Groceries": try the word's stem once.
  const stem = noteStem(query)
  if (!notes.length && stem !== query.trim()) notes = await find(stem)
  return { query, notes }
}


export async function readNote(query: string): Promise<NotesData> {
  const q = asString(query)
  const out = await osascript(`
    set fs to character id 31
    tell application "Notes"
      set found to (notes whose name contains ${q})
      if found is {} then set found to (notes whose plaintext contains ${q})
      if found is {} then set found to (notes whose name contains ${asString(noteStem(query))})
      if found is {} then return ""
      set x to item 1 of found
      return (name of x) & fs & ((modification date of x) as «class isot» as string) & fs & (plaintext of x)
    end tell`, 20_000)
  if (!out.includes(FS)) throw new Error(`I couldn't find a note about "${query}".`)
  const [title, modified, body] = out.split(FS)
  const text = body.startsWith(title) ? body.slice(title.length).trim() : body
  return { query, notes: [], open: { title, body: text.slice(0, 6000), modified: Date.parse(modified) || 0 } }
}

const html = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export async function createNote(title: string, body: string): Promise<NotesData> {
  const content = `<div><h1>${html(title)}</h1></div>${body
    .split('\n')
    .map((l) => `<div>${html(l) || '<br>'}</div>`)
    .join('')}`
  await osascript(`tell application "Notes" to make new note with properties {body:${asString(content)}}`, 20_000)
  return { notes: [], open: { title, body, modified: Date.now() } }
}

/** A new note from ready-made Notes HTML (headings, lists): its id, to open it later. */
export async function createNoteHtml(html: string): Promise<string> {
  const id = await osascript(`tell application "Notes" to get id of (make new note with properties {body:${asString(html)}})`, 20_000)
  return String(id).trim()
}

/** Shows a note in Notes (brings Notes forward). */
export async function showNote(id: string): Promise<void> {
  await osascript(`tell application "Notes"\nshow note id ${asString(id)}\nactivate\nend tell`, 10_000)
}

export function notesForModel(n: NotesData) {
  if (n.open) return { title: n.open.title, text: n.open.body.slice(0, 2500), widget: 'shown to the user already' }
  return { count: n.notes.length, notes: n.notes.map((x) => `${x.title} — ${x.snippet.slice(0, 80)}`), widget: 'shown to the user already' }
}
