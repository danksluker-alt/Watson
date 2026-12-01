// "Text the company group chat": which Messages group chat is meant, by its name. Pure, unit-tested.

export type GroupChat = { id: string; name: string; people: number }

const FILLER = new Set(['the', 'my', 'our', 'a', 'group', 'chat', 'groupchat', 'thread', 'in', 'on', 'messages', 'imessage', 'text'])

/** The words that name it: "the company group chat" → ["company"]. */
export const chatWords = (to: string) =>
  to
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s'&-]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w && !FILLER.has(w))

/** Said like a group: "the team group chat", "our family thread", "the soccer group". */
export const soundsLikeGroup = (to: string) => /\b(group( chat)?|groupchat|thread|chat)\b/i.test(to)

/**
 * The chats it could be: an exact name first, then names holding every word, then names holding any word (only
 * when that leaves one). Several = ask which; none = the list of group names to offer.
 */
export function matchChats(chats: GroupChat[], to: string): GroupChat[] {
  const n = to.trim().toLowerCase()
  const exact = chats.filter((c) => c.name.toLowerCase() === n)
  if (exact.length) return exact
  const words = chatWords(to)
  if (!words.length) return []
  const has = (c: GroupChat, w: string) => new RegExp(`(^|[^\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'iu').test(c.name)
  const all = chats.filter((c) => words.every((w) => has(c, w)))
  if (all.length) return all
  const any = chats.filter((c) => words.some((w) => w.length > 2 && has(c, w)))
  return any.length === 1 ? any : []
}

/** Lines "id<TAB>name<TAB>count" from Messages → group chats (named, 2+ others). */
export function parseChats(out: string): GroupChat[] {
  const seen = new Set<string>()
  return out
    .split('\n')
    .map((l) => l.split('\t'))
    .filter((p) => p.length >= 2 && p[0].trim() && p[1].trim() && p[1].trim() !== 'missing value')
    .map((p) => ({ id: p[0].trim(), name: p[1].trim(), people: Number(p[2]) || 0 }))
    .filter((c) => c.people !== 1 && !seen.has(c.name.toLowerCase()) && (seen.add(c.name.toLowerCase()), true))
}
