// The People card's automatic list: who you text most (or most lately), from Messages' database through
// /usr/bin/sqlite3 (read only; counts and times only, never words), matched to Contacts for names and pictures.
// Needs Full Disk Access; without it the card says so and offers the setting. Handles never leave the main process:
// the page gets a contact id and asks main to open that person's chat. Logs states only.
import path from 'node:path'
import { shell } from 'electron'
import { chatRowsSql, LOOKBACK_DAYS, openableHandle, parseChatRows, parseHandleBook, talkedLine, topPeople, type PeopleSort, type TopPerson } from '@shared/topPeople'
import { contactPhoto } from './tools/messaging'
import { runOs } from './tools/os'
import { homeDir } from './tuneup'

export type AutoPerson = { id: string; name: string; photo?: string; line: string }
export type AutoPeople = { access: 'ok' | 'denied' | 'none'; people: AutoPerson[] }

const CACHE_MS = 15 * 60_000
let cache: { at: number; sort: PeopleSort; access: AutoPeople['access']; list: TopPerson[] } | null = null
let book: { at: number; cards: ReturnType<typeof parseHandleBook> } | null = null
const photos = new Map<string, string | undefined>()
/** contact id → the handle last written to (main only). */
const handles = new Map<string, string>()

/** Every contact's phones and addresses in one AppleScript call (lists joined at the end, so it stays quick). */
async function handleBook() {
  if (book && Date.now() - book.at < 30 * 60_000) return book.cards
  const out = await runOs(
    '/usr/bin/osascript',
    [
      '-e',
      `-- watson:handles
set fs to character id 31
set rs to character id 30
set gs to character id 29
tell application "Contacts"
  set ids to id of every person
  set nms to name of every person
  set phs to value of phones of every person
  set ems to value of emails of every person
end tell
set recs to {}
set AppleScript's text item delimiters to gs
repeat with i from 1 to count of ids
  set nm to item i of nms
  if nm is missing value then set nm to ""
  set end of recs to (item i of ids) & fs & nm & fs & ((item i of phs) as text) & fs & ((item i of ems) as text)
end repeat
set AppleScript's text item delimiters to rs
set out to recs as text
set AppleScript's text item delimiters to ""
return out`,
    ],
    20_000,
  )
  const cards = parseHandleBook(out)
  book = { at: Date.now(), cards }
  return cards
}

async function readChats(sort: PeopleSort): Promise<{ access: AutoPeople['access']; rows: ReturnType<typeof parseChatRows> }> {
  const db = path.join(homeDir(), 'Library', 'Messages', 'chat.db')
  try {
    const out = await runOs('/usr/bin/sqlite3', ['-readonly', '-separator', '\t', db, chatRowsSql(Date.now() - LOOKBACK_DAYS * 86_400_000, sort)], 8000)
    return { access: 'ok', rows: parseChatRows(out) }
  } catch (e) {
    const m = (e as Error).message
    // No Full Disk Access: "unable to open database file" / "authorization denied".
    if (/unable to open|authori[sz]ation denied|operation not permitted|not permitted/i.test(m)) return { access: 'denied', rows: [] }
    console.warn('[watson] people: messages unreadable')
    return { access: 'none', rows: [] }
  }
}

export async function autoPeople(sort: PeopleSort, fresh = false): Promise<AutoPeople> {
  if (process.platform !== 'darwin' && !process.env.WATSON_FAKE_OS) return { access: 'none', people: [] }
  if (!fresh && cache && cache.sort === sort && Date.now() - cache.at < CACHE_MS) return shape(cache.access, cache.list)
  const { access, rows } = await readChats(sort)
  let list: TopPerson[] = []
  let failed = false
  if (rows.length) {
    try {
      list = topPeople(rows, await handleBook(), sort)
    } catch {
      failed = true
      console.warn('[watson] people: contacts unreadable')
    }
  }
  for (const p of list) handles.set(p.id, p.handle)
  // A Contacts failure (permission not answered yet, a slow address book) is tried again on the next read.
  cache = failed ? null : { at: Date.now(), sort, access, list }
  console.log(`[watson] people: ${access}, ${list.length} found`)
  return shape(access, list)
}

async function shape(access: AutoPeople['access'], list: TopPerson[]): Promise<AutoPeople> {
  const people = await Promise.all(
    list.map(async (p) => {
      if (!photos.has(p.id)) photos.set(p.id, await contactPhoto(p.id))
      return { id: p.id, name: p.name, photo: photos.get(p.id), line: talkedLine(p) }
    }),
  )
  return { access, people }
}

/** Opens Messages on that person's conversation. */
export function openChat(id: string): boolean {
  const h = handles.get(id)
  return h ? openHandle(h, id) : false
}

/** Opens Messages on a conversation with this number or address (a phone number is passed without spaces). */
export function openHandle(raw: string, tag: string): boolean {
  const h = raw.includes('@') ? raw.trim() : raw.replace(/[^\d+]/g, '')
  if (!openableHandle(h)) return false
  if (process.env.WATSON_FAKE_OS) {
    ;((globalThis as { __watsonOpened?: string[] }).__watsonOpened ??= []).push(`messages:${tag}`)
    return true
  }
  void shell.openExternal(`imessage:${h}`)
  return true
}

/** Tests: forget what was read (the next read goes to Messages again). */
export function resetPeople() {
  cache = null
  book = null
  photos.clear()
  handles.clear()
}
