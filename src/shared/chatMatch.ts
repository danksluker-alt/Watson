// "Put it in my Hills app chat": find the one chat in an AI's sidebar the user means, by its words. Pure, tested.

const FILLER = new Set(['my', 'the', 'a', 'an', 'chat', 'chats', 'conversation', 'thread', 'in', 'on', 'for', 'to', 'of', 'with', 'about', 'one', 'that', 'this', 'app', 'project'])

const words = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !FILLER.has(w))

/** The chat title that best fits the words, only when exactly one chat is clearly the best; else null (ask). */
export function bestChat(name: string, titles: string[]): string | null {
  const want = words(name)
  if (!want.length) return null
  const scored = titles
    .map((t) => {
      const have = words(t)
      const hit = want.filter((w) => have.some((h) => h === w || (w.length > 3 && (h.startsWith(w) || w.startsWith(h))))).length
      return { t, hit }
    })
    .filter((x) => x.hit > 0)
    .sort((a, b) => b.hit - a.hit)
  if (!scored.length) return null
  if (scored.length > 1 && scored[1].hit === scored[0].hit) return null
  return scored[0].hit >= Math.ceil(want.length / 2) ? scored[0].t : null
}

/**
 * Claude Code's project folders (~/.claude/projects names like "-Users-daniel-Hills") → the project folder whose last
 * part matches the words ("my Hills app" → /Users/daniel/Hills). Only one clear fit, else null.
 */
export function projectFolder(name: string, projectKeys: string[]): string | null {
  const paths = projectKeys.filter((k) => k.startsWith('-')).map((k) => k.replace(/-/g, '/'))
  const byLast = new Map<string, string>()
  for (const p of paths) {
    const last = p.split('/').filter(Boolean).pop()
    if (last && !byLast.has(last)) byLast.set(last, p)
  }
  const fit = bestChat(name, [...byLast.keys()])
  return fit ? byLast.get(fit) ?? null : null
}
