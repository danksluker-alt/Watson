// Which existing Reminders list a spoken name means: "grocery" is the user's "Groceries", "to do" their
// "To-Do". A new list is made only when nothing close exists (a second "Grocery" list beside
// "Groceries" was the old surprise).

/** A list name reduced to what matters: lower case, letters and digits only, singular. */
export function listKey(name: string): string {
  const k = name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
  if (k.endsWith('ies') && k.length > 4) return `${k.slice(0, -3)}y`
  if (/(s|x|ch|sh)es$/.test(k)) return k.slice(0, -2)
  if (k.endsWith('s') && !k.endsWith('ss') && k.length > 3) return k.slice(0, -1)
  return k
}

/** The existing list the user meant, or undefined (then the named list is made). Exact wins, then the same key. */
export function existingList(wanted: string, names: string[]): string | undefined {
  const w = wanted.trim().toLowerCase()
  const exact = names.find((n) => n.trim().toLowerCase() === w)
  if (exact) return exact
  const key = listKey(wanted)
  if (!key) return undefined
  const close = [...new Set(names.filter((n) => listKey(n) === key))]
  return close.length === 1 ? close[0] : undefined
}

/** A date with no time ("2026-12-04") is due that morning at 9, not at midnight (an alarm at 00:00). */
export const dueTime = (due: string) => (/^\d{4}-\d{2}-\d{2}$/.test(due.trim()) ? `${due.trim()}T09:00` : due)

/** One reminder of a batch ("Key Terms Quiz 9 (HIST 201)", due its own day). `due` is local YYYY-MM-DD[THH:mm]. */
export type ReminderItem = { title: string; due?: string; notes?: string }

const titleKey = (t: string) => t.toLowerCase().replace(/\s+/g, ' ').trim()

/**
 * What a batch really adds: titles cleaned, repeats inside the batch dropped, and anything already open in
 * Reminders (same title, in the same list when one is named) skipped, so asking twice never doubles a list.
 */
export function planReminders(items: ReminderItem[], open: { title: string; list: string }[], list?: string): { add: ReminderItem[]; skipped: string[] } {
  const inList = list ? open.filter((o) => o.list.trim().toLowerCase() === list.trim().toLowerCase()) : open
  const there = new Set(inList.map((o) => titleKey(o.title)))
  const seen = new Set<string>()
  const add: ReminderItem[] = []
  const skipped: string[] = []
  for (const raw of items) {
    const title = raw.title.replace(/\s+/g, ' ').trim().slice(0, 200)
    if (!title) continue
    const k = titleKey(title)
    if (seen.has(k)) continue
    seen.add(k)
    if (there.has(k)) {
      skipped.push(title)
      continue
    }
    add.push({ title, ...(raw.due?.trim() ? { due: raw.due.trim() } : {}), ...(raw.notes?.trim() ? { notes: raw.notes.trim().slice(0, 1000) } : {}) })
  }
  return { add, skipped }
}

const day = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

/** "24 reminders, due Dec 2 – Dec 17" / "“Quiz 9”, due Dec 2" / "2 reminders (Bread, Eggs)". */
export function batchLabel(added: ReminderItem[]): string {
  const dates = added.map((i) => i.due).filter((d): d is string => Boolean(d && /^\d{4}-\d{2}-\d{2}/.test(d))).sort()
  // A few are named (said aloud they make sense); a semester of homework is only counted.
  const what = added.length === 1 ? `“${added[0].title}”` : added.length <= 5 ? `${added.length} reminders (${added.map((i) => i.title).join(', ')})` : `${added.length} reminders`
  if (!dates.length) return what
  const first = day(dates[0])
  const last = day(dates[dates.length - 1])
  return `${what}, due ${first === last ? first : `${first} – ${last}`}`
}
