// The People card fills itself: the people you text most (or most recently), read from Messages' own database
// (~/Library/Messages/chat.db, needs Full Disk Access) as counts and times per conversation only, never a message's
// words, then matched to Contacts for their name and picture. Pure parts here, tested in tests/topPeople.test.ts.

/** Messages counts time from 2001-01-01 (seconds on old macOS, nanoseconds since High Sierra). */
export const APPLE_EPOCH_MS = 978_307_200_000
export const LOOKBACK_DAYS = 60

export type ChatRow = { handle: string; count: number; last: number; mine: number }
export type HandleCard = { id: string; name: string; phones: string[]; emails: string[] }
export type TopPerson = { id: string; name: string; handle: string; count: number; last: number }
export type PeopleSort = 'top' | 'recent'

/** Messages per 1:1 conversation partner since `sinceMs` (no message text is selected). */
export function chatRowsSql(sinceMs: number, sort: PeopleSort = 'top'): string {
  const since = Math.max(0, Math.floor(sinceMs - APPLE_EPOCH_MS)) * 1_000_000
  return [
    'SELECT h.id, COUNT(*), MAX(m.date), SUM(m.is_from_me)',
    'FROM message m',
    'JOIN chat_message_join cmj ON cmj.message_id = m.ROWID',
    'JOIN chat c ON c.ROWID = cmj.chat_id',
    'JOIN chat_handle_join chj ON chj.chat_id = c.ROWID',
    'JOIN handle h ON h.ROWID = chj.handle_id',
    // 45 = a conversation with one person (43 = a group).
    `WHERE c.style = 45 AND m.date > ${since}`,
    // Short codes and numbers not in Contacts are dropped later, so plenty of rows are read.
    `GROUP BY h.id ORDER BY ${sort === 'recent' ? 'MAX(m.date)' : 'COUNT(*)'} DESC LIMIT 300;`,
  ].join(' ')
}

/** A Messages date (seconds or nanoseconds since 2001) as ms since 1970. */
export function appleDate(v: number): number {
  if (!Number.isFinite(v) || v <= 0) return 0
  return APPLE_EPOCH_MS + (v > 1e12 ? v / 1e6 : v * 1000)
}

/** sqlite3's output, one row per line, fields split by `sep` (a tab by default). */
export function parseChatRows(out: string, sep = '\t'): ChatRow[] {
  const rows: ChatRow[] = []
  for (const line of out.split('\n')) {
    const [handle, count, last, mine] = line.split(sep)
    if (!handle?.trim() || !count) continue
    const n = Number(count)
    if (!Number.isFinite(n) || n <= 0) continue
    rows.push({ handle: handle.trim(), count: n, last: appleDate(Number(last)), mine: Number(mine) || 0 })
  }
  return rows
}

/** One key per phone number or address, so "+1 (415) 555-0134" and "+14155550134" meet. */
export function handleKey(h: string): string {
  const s = h.trim().toLowerCase()
  if (s.includes('@')) return s.replace(/^mailto:/, '')
  const digits = s.replace(/\D/g, '')
  return digits.length > 10 ? digits.slice(-10) : digits
}

/** A real person's handle: an address or a full phone number (short codes send logins and deliveries). */
export const personHandle = (h: string) => (h.includes('@') ? /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(h.trim()) : h.replace(/\D/g, '').length >= 7)

/** What may be handed to Messages to open a chat: a phone number or an address, nothing else. */
export const openableHandle = (h: string) => /^\+?[0-9]{7,15}$/.test(h) || /^[^\s@:/?#]+@[^\s@:/?#]+\.[a-z]{2,}$/i.test(h)

/** The Contacts dump: id FS name FS phones (GS) FS emails (GS) RS … */
export function parseHandleBook(out: string, FS = '\u001f', RS = '\u001e', GS = '\u001d'): HandleCard[] {
  return out
    .split(RS)
    .map((r) => r.split(FS))
    .filter((f) => f[0]?.trim() && f[1]?.trim())
    .map(([id, name, phones = '', emails = '']) => ({
      id: id.trim(),
      name: name.trim(),
      phones: phones.split(GS).map((x) => x.trim()).filter(Boolean),
      emails: emails.split(GS).map((x) => x.trim()).filter(Boolean),
    }))
}

/**
 * The conversations matched to people in Contacts (several numbers/addresses of one person add up; the handle kept is
 * the one written to last), keeping only real two-way conversations, sorted by how much (`top`) or how lately
 * (`recent`) you talked. Numbers not in Contacts are left out: no name or face to show.
 */
export function topPeople(rows: ChatRow[], cards: HandleCard[], sort: PeopleSort = 'top', max = 8): TopPerson[] {
  const byKey = new Map<string, HandleCard>()
  for (const c of cards) for (const h of [...c.phones, ...c.emails]) {
    const k = handleKey(h)
    if (k.length >= 7 && !byKey.has(k)) byKey.set(k, c)
  }
  const people = new Map<string, TopPerson & { mine: number }>()
  for (const r of rows) {
    if (!personHandle(r.handle)) continue
    const card = byKey.get(handleKey(r.handle))
    if (!card) continue
    const p = people.get(card.id)
    if (!p) people.set(card.id, { id: card.id, name: card.name, handle: r.handle, count: r.count, last: r.last, mine: r.mine })
    else {
      if (r.last > p.last) Object.assign(p, { handle: r.handle, last: r.last })
      p.count += r.count
      p.mine += r.mine
    }
  }
  const talked = [...people.values()].filter((p) => p.mine > 0 && p.count > p.mine)
  talked.sort((a, b) => (sort === 'recent' ? b.last - a.last : b.count - a.count || b.last - a.last))
  return talked.slice(0, max).map(({ mine: _mine, ...p }) => p)
}

/** The card's tooltip: "38 messages · today" / "yesterday" / "3 days ago". */
export function talkedLine(p: { count: number; last: number }, now = Date.now()): string {
  const day = (t: number) => new Date(t).setHours(0, 0, 0, 0)
  const days = Math.round((day(now) - day(p.last)) / 86_400_000)
  const when = days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`
  return `${p.count} message${p.count === 1 ? '' : 's'} · ${when}`
}
