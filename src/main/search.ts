// One search across your stuff: Notes, Mail, Calendar, Reminders and Spotlight are asked at the same time (each with its
// own time limit), Watson's own stores (conversations, hand-offs, recordings, saved links and files, the shelf, the
// clipboard) are read here, and everything is ranked together (`rankHits` in shared/search.ts). Nothing is sent
// anywhere and nothing is kept: the last results live in memory only, so a click can open them (the renderer sends a
// `ref`, never a path or address).
import fs from 'node:fs'
import type { Clip } from '@shared/clipHistory'
import type { LibraryFile } from '@shared/files'
import type { Creation, DelegationData, HistoryTurn, ShelfItem } from '@shared/types'
import { withoutSecrets } from '@shared/secrets'
import { appTerms, countBySource, mentions, parseSearch, rankHits, snippetAround, type SearchData, type SearchHit, type SearchQuery, type SearchSource, SEARCH_SOURCES } from '@shared/search'
import type { Helper } from './helper'
import type { Finished } from './recorder'
import { getCalendar, getReminders } from './tools/calendar'
import { findFiles } from './tools/files'
import { searchMail } from './tools/mail'
import { searchNotes } from './tools/notes'

export type SearchDeps = {
  helper: () => Helper | null
  turns: () => HistoryTurn[]
  jobs: () => (DelegationData & { at: number })[]
  recordings: () => Finished[]
  creations: () => Creation[]
  files: () => LibraryFile[]
  shelf: () => ShelfItem[]
  clips: () => Clip[]
}

/** What a result opens: kept here, keyed by its ref, for the latest searches. */
export type Target =
  | { kind: 'note'; id: string }
  | { kind: 'mail'; id: string }
  | { kind: 'event'; date: string }
  | { kind: 'reminder'; id: string }
  | { kind: 'file'; path: string }
  | { kind: 'recording'; id: string }
  | { kind: 'creation'; id: string }
  | { kind: 'turn'; id: string }
  | { kind: 'job'; id: string }
  | { kind: 'clip'; id: string }

const targets = new Map<string, Target>()
const KEEP_TARGETS = 600

function remember(ref: string, t: Target) {
  targets.delete(ref)
  targets.set(ref, t)
  while (targets.size > KEEP_TARGETS) targets.delete(targets.keys().next().value!)
}

export function targetOf(ref: string): Target | undefined {
  return targets.get(ref)
}

/** Each Mac app gets this long; what hasn't answered by then is left out (and named in `missed`). */
const APP_LIMIT = 9000
const DAY = 86_400_000

function within<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timed out')), ms)
    p.then(
      (v) => (clearTimeout(t), resolve(v)),
      (e) => (clearTimeout(t), reject(e)),
    )
  })
}

const ymd = (t: number) => {
  const d = new Date(t)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

async function notes(q: SearchQuery): Promise<SearchHit[]> {
  const terms = appTerms(q)
  const found = await Promise.all(terms.map((t) => searchNotes(t).then((r) => r.notes)))
  return found.flat().map((n) => {
    const ref = `note:${n.id}`
    remember(ref, { kind: 'note', id: n.id })
    return { ref, source: 'notes' as const, title: n.title || 'Untitled note', snippet: n.snippet, at: n.modified || undefined, place: n.folder || undefined }
  })
}

async function mail(q: SearchQuery): Promise<SearchHit[]> {
  const terms = [...new Set([...appTerms(q), ...(q.person ? [q.person] : [])])].slice(0, 3)
  const found = await Promise.all(terms.map((t) => searchMail(t).then((r) => r.messages)))
  return found.flat().map((m) => {
    const ref = `mail:${m.id}`
    remember(ref, { kind: 'mail', id: m.id })
    return { ref, source: 'mail' as const, title: m.subject || '(no subject)', snippet: m.snippet, at: m.date || undefined, who: m.sender, place: m.mailbox.replace(/\s*·?\s*inbox$/i, '') || undefined }
  })
}

/** Two months back and one ahead (the calendar reads at most 92 days at once), or the window the words asked for. */
async function calendar(q: SearchQuery, helper: Helper, now: number): Promise<SearchHit[]> {
  const from = Math.max(q.since ?? now - 60 * DAY, (q.until ?? now + 31 * DAY) - 91 * DAY)
  const to = Math.min(q.until ?? now + 31 * DAY, from + 91 * DAY)
  const data = await getCalendar(helper, `${ymd(from)}..${ymd(to - 1)}`)
  const seen = new Set<string>()
  return data.days.flatMap((d) =>
    d.events.flatMap((e) => {
      const ref = `event:${e.id ?? e.title}:${e.start}`
      if (seen.has(ref)) return []
      seen.add(ref)
      remember(ref, { kind: 'event', date: ymd(e.start) })
      return [{ ref, source: 'calendar' as const, title: e.title || 'Event', snippet: e.location, at: e.start, place: e.calendar }]
    }),
  )
}

async function reminders(_q: SearchQuery, helper: Helper): Promise<SearchHit[]> {
  const data = await getReminders(helper)
  return data.items.map((r) => {
    const ref = `reminder:${r.id}`
    remember(ref, { kind: 'reminder', id: r.id })
    return { ref, source: 'reminders' as const, title: r.title, at: r.due, place: r.list }
  })
}

async function files(q: SearchQuery): Promise<SearchHit[]> {
  const terms = appTerms(q)
  if (!terms.length) return []
  const found = await findFiles(terms.join(' '), 10)
  return found.map((f) => {
    const ref = `file:${f.path}`
    remember(ref, { kind: 'file', path: f.path })
    return { ref, source: 'files' as const, title: f.name, at: f.modified, place: f.folder }
  })
}

/** Transcripts are read once per change (they can be long). */
const transcripts = new Map<string, { mtime: number; text: string }>()
function transcript(file: string): string {
  try {
    const st = fs.statSync(file)
    const had = transcripts.get(file)
    if (had && had.mtime === st.mtimeMs) return had.text
    const text = fs.readFileSync(file, 'utf8').slice(0, 400_000)
    transcripts.set(file, { mtime: st.mtimeMs, text })
    return text
  } catch {
    return ''
  }
}

function recordings(q: SearchQuery, d: SearchDeps): SearchHit[] {
  return d.recordings().flatMap((r) => {
    const text = transcript(r.file)
    if (!mentions(q, `${r.title} ${text}`)) return []
    const ref = `recording:${r.id}`
    remember(ref, { kind: 'recording', id: r.id })
    return [{ ref, source: 'recordings' as const, title: r.title, snippet: snippetAround(text, q.words.length ? q.words : [q.person ?? '']), at: r.startedAt }]
  })
}

function saved(q: SearchQuery, d: SearchDeps): SearchHit[] {
  const out: SearchHit[] = []
  for (const c of d.creations()) {
    if (!mentions(q, `${c.title} ${c.url ?? ''} ${c.by ?? ''}`)) continue
    const ref = `creation:${c.id}`
    remember(ref, { kind: 'creation', id: c.id })
    const site = c.url ? (() => { try { return new URL(c.url).hostname.replace(/^www\./, '') } catch { return undefined } })() : undefined
    out.push({ ref, source: 'saved', title: c.title, at: c.at, place: c.kind === 'link' ? site : c.kind === 'note' ? 'Note Watson made' : 'File Watson made', who: c.by })
  }
  for (const f of d.files()) {
    if (f.missing || !mentions(q, `${f.name} ${f.category}`)) continue
    const ref = `file:${f.path}`
    remember(ref, { kind: 'file', path: f.path })
    out.push({ ref, source: 'saved', title: f.name, at: f.modified || f.addedAt, place: `Files · ${f.category}` })
  }
  for (const s of d.shelf()) {
    if (!mentions(q, s.name)) continue
    const ref = `file:${s.path}`
    remember(ref, { kind: 'file', path: s.path })
    out.push({ ref, source: 'saved', title: s.name, at: s.at, place: 'Shelf' })
  }
  for (const c of d.clips()) {
    if (!mentions(q, c.text)) continue
    const ref = `clip:${c.id}`
    remember(ref, { kind: 'clip', id: c.id })
    out.push({ ref, source: 'saved', title: c.text.replace(/\s+/g, ' ').slice(0, 80), snippet: snippetAround(c.text, q.words), at: c.at, place: c.app ? `Copied from ${c.app}` : 'Copied' })
  }
  return out
}

function watson(q: SearchQuery, d: SearchDeps): SearchHit[] {
  const out: SearchHit[] = []
  for (const t of d.turns()) {
    const text = `${t.you}\n${t.watson}`
    if (!t.you.trim() || !mentions(q, text)) continue
    const ref = `turn:${t.id}`
    remember(ref, { kind: 'turn', id: t.id })
    out.push({ ref, source: 'watson', title: t.title || t.you.replace(/\s+/g, ' ').slice(0, 90), snippet: snippetAround(t.watson || t.you, q.words), at: t.at, who: 'Watson' })
  }
  for (const j of d.jobs()) {
    const text = `${j.prompt}\n${j.reply ?? ''}\n${j.summary ?? ''}`
    if (!j.reply || !mentions(q, text)) continue
    const ref = `job:${j.jobId}:${j.at}`
    remember(ref, { kind: 'job', id: j.jobId })
    out.push({ ref, source: 'watson', title: j.prompt.replace(/\s+/g, ' ').slice(0, 90), snippet: snippetAround(j.reply, q.words), at: j.endedAt ?? j.at, who: j.agent, place: j.chat })
  }
  return out
}

/**
 * Searches everything at once. `sources` narrows it (the words can too: "in my notes"). Sources that fail or take too
 * long are named in `missed` and never stop the rest.
 */
export async function searchEverything(text: string, d: SearchDeps, opts: { sources?: SearchSource[]; limit?: number; now?: number } = {}): Promise<SearchData & { q: SearchQuery }> {
  const now = opts.now ?? Date.now()
  const q = parseSearch(withoutSecrets(text).slice(0, 300), now, opts.sources)
  const want = new Set(q.sources?.length ? q.sources : SEARCH_SOURCES)
  if (!q.words.length && !q.person) return { query: q.text, hits: [], q }
  const helper = d.helper()
  const jobs: [SearchSource, () => Promise<SearchHit[]>][] = []
  if (want.has('notes')) jobs.push(['notes', () => notes(q)])
  if (want.has('mail')) jobs.push(['mail', () => mail(q)])
  if (want.has('calendar') && helper) jobs.push(['calendar', () => calendar(q, helper, now)])
  if (want.has('reminders') && helper) jobs.push(['reminders', () => reminders(q, helper)])
  if (want.has('files')) jobs.push(['files', () => files(q)])
  if (want.has('recordings')) jobs.push(['recordings', async () => recordings(q, d)])
  if (want.has('saved')) jobs.push(['saved', async () => saved(q, d)])
  if (want.has('watson')) jobs.push(['watson', async () => watson(q, d)])
  const missed: SearchSource[] = []
  if (want.has('calendar') && !helper) missed.push('calendar')
  if (want.has('reminders') && !helper) missed.push('reminders')
  const settled = await Promise.allSettled(jobs.map(([, run]) => within(run(), APP_LIMIT)))
  const all: SearchHit[] = []
  settled.forEach((r, i) => {
    if (r.status === 'fulfilled') all.push(...r.value)
    else missed.push(jobs[i][0])
  })
  // Text shown or sent on never carries a secret (a note or mail can hold a code).
  const clean = all.map((h) => ({ ...h, title: withoutSecrets(h.title), snippet: h.snippet ? withoutSecrets(h.snippet) : undefined }))
  const ranked = rankHits(q, clean, now, opts.limit ?? 14)
  return { query: q.text, hits: ranked, counts: countBySource(ranked), ...(missed.length ? { missed } : {}), q }
}
