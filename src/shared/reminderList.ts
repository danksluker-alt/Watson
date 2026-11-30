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
