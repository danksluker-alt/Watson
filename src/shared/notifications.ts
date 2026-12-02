// Notifications Watson can act on: banners read from Notification Center (helper NotificationWatch) turned into
// {app, title, body}, kept in memory for two hours (never on disk, never logged), listed for the model as data. Pure,
// unit-tested in tests/notifications.test.ts.
import { hideSecrets } from './secrets.ts'

export type BannerText = { id: string; text: string }
export type Note = { key: string; app: string; title: string; body: string; at: number }

export const NOTE_KEEP_MS = 2 * 3600_000
export const NOTE_MAX = 30

/**
 * Who it's from and what it says. Banners name their parts (title / subtitle / body) on recent macOS; otherwise the
 * description starts with the app ("Messages, Dana, Running late") or the first text is the app.
 */
export function parseBanner(desc: string, texts: BannerText[], appNames: string[]): Omit<Note, 'key' | 'at'> | null {
  const by = (id: string) => texts.find((t) => t.id.toLowerCase() === id)?.text.trim()
  const lower = appNames.map((a) => a.toLowerCase())
  const parts = desc
    .split(/,\s*/)
    .map((x) => x.trim())
    .filter(Boolean)
  let app = parts.length && lower.includes(parts[0].toLowerCase()) ? parts[0] : ''
  let rest = texts.map((t) => t.text.trim()).filter(Boolean)
  if (!app && rest.length > 1 && lower.includes(rest[0].toLowerCase())) {
    app = rest[0]
    rest = rest.slice(1)
  }
  const title = by('title') ?? (rest.length > 1 ? rest[0] : parts[app ? 1 : 0]) ?? ''
  const body = by('body') ?? (rest.length > 1 ? rest.slice(1).join(' ') : (rest[0] ?? parts.slice(app ? 2 : 1).join(', ')))
  const subtitle = by('subtitle')
  const t = title.trim()
  const b = [subtitle, body].filter(Boolean).join(' · ').trim()
  if (!t && !b) return null
  return { app: app || 'Notification', title: t || app || 'Notification', body: b === t ? '' : b }
}

/** A new banner into the list (secrets hidden: a sign-in code is shown as hidden), newest first, old ones dropped. */
export function addNote(list: Note[], n: Omit<Note, 'at'>, now: number): Note[] {
  const clean = { ...n, title: hideSecrets(n.title).text.slice(0, 200), body: hideSecrets(n.body).text.slice(0, 800), at: now }
  const fresh = list.filter((x) => now - x.at < NOTE_KEEP_MS && x.key !== n.key && !(x.app === clean.app && x.title === clean.title && x.body === clean.body))
  return [clean, ...fresh].slice(0, NOTE_MAX)
}

/** The pill's short line: "Slack · Dana: are you free at 3?". */
export function noteLine(n: Note, max = 46): string {
  const who = n.title && n.title !== n.app ? `${n.app} · ${n.title}` : n.app
  const line = n.body ? `${who}: ${n.body}` : who
  return line.length > max ? `${line.slice(0, max - 1)}…` : line
}

const ago = (ms: number) => {
  const m = Math.round(ms / 60_000)
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`
}

/** For the model: numbered, newest first, narrowed by app or words. */
export function noteLines(list: Note[], now: number, filter = '', limit = 15): string {
  const f = filter.trim().toLowerCase()
  const pick = list
    .filter((n) => now - n.at < NOTE_KEEP_MS)
    .map((n, i) => ({ n, i: i + 1 }))
    .filter(({ n }) => !f || `${n.app} ${n.title} ${n.body}`.toLowerCase().includes(f))
    .slice(0, limit)
  if (!pick.length) return f ? `No notifications mention “${filter}” in the last two hours.` : 'No notifications in the last two hours.'
  return pick.map(({ n, i }) => `${i}. ${ago(now - n.at)} · ${n.app} · ${n.title}${n.body ? `: ${n.body}` : ''}`).join('\n')
}
