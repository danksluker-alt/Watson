// Apple Notes through AppleScript. Watson can list, search, read and create notes, and add lines to the
// end of one; it never rewrites or deletes what's there. The one exception is your own edit of a plain note from its
// widget (setNoteText): only a note with nothing that would be lost, and a copy of it is kept first.
import type { NotesData } from '@shared/types'
import { noteLinesHtml, pickNote, type NoteCandidate } from '@shared/notePick'
import { notesError, noteStem } from './appleParse'
import { noteHtml, plainNote, titleIsHeading } from '@shared/noteEdit'
import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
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


/** Notes whose title has the words (then the stem: "grocery" finds "Groceries"), newest first. */
async function candidates(query: string): Promise<NoteCandidate[]> {
  const find = async (words: string) => {
    const out = await osascript(`-- watson:candidates
      set fs to character id 31
      set rs to character id 30
      set out to ""
      tell application "Notes"
        set found to (notes whose name contains ${asString(words)})
        set n to count of found
        if n > 20 then set n to 20
        repeat with i from 1 to n
          set x to item i of found
          set out to out & (id of x) & fs & (name of x) & fs & ((modification date of x) as «class isot» as string) & rs
        end repeat
      end tell
      return out`, 20_000)
    return out
      .split(RS)
      .filter((r) => r.includes(FS))
      .map((r) => {
        const [id, title, modified] = r.split(FS)
        return { id, title, modified: Date.parse(modified) || 0 }
      })
  }
  const found = await find(query)
  const stem = noteStem(query)
  return found.length || stem === query.trim() ? found : find(stem)
}

async function readById(id: string): Promise<{ title: string; body: string; modified: number }> {
  const out = await osascript(`-- watson:readid
    set fs to character id 31
    tell application "Notes"
      set x to note id ${asString(id)}
      return (name of x) & fs & ((modification date of x) as «class isot» as string) & fs & (plaintext of x)
    end tell`, 20_000)
  const [title, modified, body = ''] = out.split(FS)
  const text = body.startsWith(title) ? body.slice(title.length).trim() : body
  return { title, body: text, modified: Date.parse(modified) || 0 }
}

/** One note to read: the exact title, else the newest whose title matches, else one whose text has the words. */
export async function readNote(query: string): Promise<NotesData> {
  const pick = pickNote(query, await candidates(query))
  let id = 'note' in pick ? pick.note.id : ''
  if (!id) {
    const inText = (await searchNotes(query)).notes
    id = inText[0]?.id ?? ''
  }
  if (!id) throw new Error(`I couldn't find a note about "${query}".`)
  const n = await readById(id)
  return { query, notes: [], open: { title: n.title, body: n.body.slice(0, 6000), modified: n.modified } }
}

/** A note's whole plain text (the teleprompter): picked like readNote (exact title, else the newest match). */
export async function readNoteText(query: string): Promise<{ title: string; text: string }> {
  const pick = pickNote(query, await candidates(query))
  let id = 'note' in pick ? pick.note.id : ''
  if (!id) id = (await searchNotes(query)).notes[0]?.id ?? ''
  if (!id) throw new Error(`I couldn't find a note called "${query}".`)
  const n = await readById(id)
  return { title: n.title, text: n.body }
}

/**
 * Adds lines to the end of an existing note ("add eggs to my grocery note"): the exact title or the only
 * match. Several close ones, or none, are an error the model asks about (never a guess, never a new note).
 */
export async function appendToNote(query: string, text: string): Promise<NotesData & { id: string }> {
  if (!text.trim()) throw new Error('Say what to add to the note.')
  const pick = pickNote(query, await candidates(query), true)
  if ('none' in pick) throw new Error(`There's no note called "${query}". Ask whether to create one; nothing was added.`)
  if ('several' in pick) throw new Error(`Several notes match "${query}": ${pick.several.map((n) => `“${n.title}”`).join(', ')}. Ask which one; nothing was added.`)
  await appendLines(pick.note.id, text)
  const n = await readById(pick.note.id)
  return { id: pick.note.id, notes: [], open: { title: n.title, body: n.body.slice(0, 6000), modified: n.modified } }
}

/**
 * Adds the lines. A slow iCloud Notes can time out after it has already added them: then the note is read back, and if
 * it already ends with these words it counts as done (else "try again" would add them a second time).
 */
async function appendLines(id: string, text: string): Promise<void> {
  try {
    await osascript(`-- watson:append
    tell application "Notes"
      set x to note id ${asString(id)}
      set body of x to (body of x) & ${asString(noteLinesHtml(text))}
    end tell`, 20_000)
  } catch (e) {
    if (!(e instanceof Error) || !/didn’t answer/.test(e.message)) throw e
    const last = text.trim().split('\n').map((l) => l.trim()).filter(Boolean).at(-1) ?? ''
    const now = await readById(id).catch(() => null)
    const words = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase()
    if (last && now && words(now.body).endsWith(words(last))) return
    throw new Error('Apple Notes didn’t answer, and the note doesn’t show the new lines yet. Check the note before adding them again.')
  }
}

/** Notes whose title has these words (a place being picked: "quote" → "Quotes", "Quote book"), newest first. */
export async function notesTitled(words: string): Promise<NoteCandidate[]> {
  return (await candidates(words)).sort((a, b) => b.modified - a.modified)
}

/** Adds lines to the end of one note, by its id (a place Watson remembers), and reads it back. */
export async function appendById(id: string, text: string): Promise<NotesData & { id: string }> {
  if (!text.trim()) throw new Error('Say what to add to the note.')
  await appendLines(id, text)
  const n = await readById(id)
  return { id, notes: [], open: { title: n.title, body: n.body.slice(0, 6000), modified: n.modified } }
}

/** Whether a note with this id exists (an add read back by id). */
export async function noteExists(id: string): Promise<boolean> {
  const out = await osascript(`-- watson:exists
    tell application "Notes" to return (exists note id ${asString(id)}) as text`, 15_000)
  return out.trim() === 'true'
}

const html = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * A new note; `id` for the read-back. A slow iCloud library can time out after Notes did make it: then a
 * note with this title made in the last minute counts as made (so a retry never makes a second one).
 */
export async function createNote(title: string, body: string): Promise<NotesData & { id: string }> {
  const content = `<div><h1>${html(title)}</h1></div>${body
    .split('\n')
    .map((l) => `<div>${html(l) || '<br>'}</div>`)
    .join('')}`
  const started = Date.now()
  try {
    const id = await osascript(`tell application "Notes" to get id of (make new note with properties {body:${asString(content)}})`, 20_000)
    return { id: String(id).trim(), notes: [], open: { title, body, modified: Date.now() } }
  } catch (e) {
    const made = (await candidates(title).catch(() => [])).find((n) => n.title.trim() === title.trim() && n.modified >= started - 60_000)
    if (made) return { id: made.id, notes: [], open: { title, body, modified: made.modified } }
    throw e
  }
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

/** The most of a note's text a widget shows (and the most an edit from there may hold). */
export const NOTE_MAX = 20_000

/** One note as its widget shows it: the whole text, and whether it can be edited there (a plain note). */
export async function noteForWidget(id: string): Promise<NotesData> {
  const out = await osascript(`-- watson:widgetnote
    set fs to character id 31
    tell application "Notes"
      set x to note id ${asString(id)}
      return (name of x) & fs & ((modification date of x) as «class isot» as string) & fs & (plaintext of x) & fs & (body of x)
    end tell`, 20_000)
  const [title, modified, body = '', html = ''] = out.split(FS)
  const text = body.startsWith(title) ? body.slice(title.length).replace(/^\n/, '') : body
  // A note longer than the widget shows can't be edited there (saving the shown part would cut the rest off).
  return { notes: [], noteId: id, editable: plainNote(html) && text.length <= NOTE_MAX, open: { title, body: text.slice(0, NOTE_MAX), modified: Date.parse(modified) || 0 } }
}

const BACKUPS = 30

/**
 * Writes a plain note's text back (your edit from its widget): the first line is the title. Refused when the note
 * isn't plain any more (something would be lost). The note as it was is saved in userData/backups/notes first.
 */
export async function setNoteText(id: string, text: string): Promise<NotesData> {
  if (!text.trim()) throw new Error('A note can’t be left empty here. Delete it in Notes instead.')
  if (text.length > NOTE_MAX + 300) throw new Error('This note is too long to edit here. Edit it in Notes.')
  const before = await osascript(`-- watson:notehtml
    tell application "Notes" to return body of note id ${asString(id)}`, 20_000)
  if (!plainNote(before)) throw new Error('This note has checklists, pictures or styling that would be lost. Edit it in Notes.')
  try {
    const dir = path.join(app.getPath('userData'), 'backups', 'notes')
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    fs.writeFileSync(path.join(dir, `${id.replace(/[^a-z0-9]+/gi, '_').slice(-60)}-${Date.now()}.html`), before, { mode: 0o600 })
    // Oldest first by the time in the name (sorting whole names would group by note id and could drop the new copy).
    const stamp = (f: string) => Number(/-(\d+)\.html$/.exec(f)?.[1] ?? 0)
    const old = fs.readdirSync(dir).sort((x, y) => stamp(x) - stamp(y))
    for (const f of old.slice(0, Math.max(0, old.length - BACKUPS))) fs.rmSync(path.join(dir, f), { force: true })
  } catch {
    throw new Error('Couldn’t keep a copy of the note first, so it wasn’t changed.')
  }
  await osascript(`-- watson:setbody
    tell application "Notes"
      set body of note id ${asString(id)} to ${asString(noteHtml(text, titleIsHeading(before)))}
    end tell`, 20_000)
  return noteForWidget(id)
}
