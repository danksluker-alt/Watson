// Menu commands as a way to act in any Mac app (the menu_command tool): pure matching and safety rules, unit-tested in
// tests/menus.test.ts. The helper lists an app's menu commands (ax.menuPaths) and presses one by its full path
// (ax.menuRun); this picks which one a request means and whether it needs the user's OK first.

export type MenuEntry = { path: string[]; enabled: boolean; keys?: string }

const fold = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[…]/g, '')
    .replace(/\.\.\./g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/** How well a menu entry matches the words ("make plain text", "Format > Make Plain Text", "bold"). 0 = no match. */
export function menuScore(e: MenuEntry, query: string): number {
  const parts = query
    .split(/\s*(?:>|→|\/)\s*/)
    .map(fold)
    .filter(Boolean)
  if (!parts.length) return 0
  const title = fold(e.path.at(-1) ?? '')
  const full = fold(e.path.join(' '))
  const last = parts.at(-1)!
  let score = 0
  if (title === last) score = 1000
  else if (title.startsWith(last)) score = 700
  else if (` ${title} `.includes(` ${last} `)) score = 500
  else {
    const words = last.split(' ')
    if (words.every((w) => ` ${full} `.includes(` ${w}`))) score = 300 + words.length * 10
    else return 0
  }
  // "Format > …": the menus named must be on the path, in order.
  if (parts.length > 1) {
    let i = 0
    for (const p of parts.slice(0, -1)) {
      const at = e.path.slice(i, -1).findIndex((x) => fold(x) === p || fold(x).startsWith(p))
      if (at < 0) return 0
      i += at + 1
    }
    score += 200
  }
  // Shorter titles are closer to what was said; greyed-out ones come last.
  score -= Math.min(60, Math.max(0, title.length - last.length))
  if (!e.enabled) score -= 400
  return score
}

/** The entries that match best (several only when they tie), best first. */
export function matchMenu(entries: MenuEntry[], query: string): MenuEntry[] {
  const scored = entries
    .map((e) => ({ e, s: menuScore(e, query) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
  if (!scored.length) return []
  const best = scored[0].s
  return scored.filter((x) => x.s === best).map((x) => x.e)
}

/** Commands that send, delete, close, quit, pay or can't be undone: the user OKs them first. */
const RISKY =
  /\b(delete|remove|erase|trash|empty|send|post|publish|share|quit|close|log ?out|sign ?out|restart|shut ?down|purchase|buy|pay|order|revert|discard|replace all|clear|reset|uninstall|format disk|overwrite|move to|archive|unsubscribe|block|leave|end call|hang up|submit|merge|push|deploy|force)\b/i

/** Shortcuts that quit, close, delete or discard, whatever the menu's language. */
const RISKY_KEYS = /^(⌘Q|⌘W|⌘⌫|⇧⌘⌫|⌥⌘⌫|⇧⌘D|⌘D)$/

/**
 * Needs the OK card first. The risky words are English, so on a Mac in another language every command asks first
 * (`english` false): which ones only show or format something can't be told apart reliably.
 */
export const menuNeedsOk = (e: MenuEntry, english = true) => !english || RISKY.test(e.path.join(' ')) || RISKY_KEYS.test(e.keys ?? '')

/** "Format → Font → Bold (⌘B)". */
export const menuLabel = (e: MenuEntry) => `${e.path.join(' → ')}${e.keys ? ` (${e.keys})` : ''}`

/**
 * The menus as short lines for the model: one line per top menu with its enabled commands, clipped to `max` characters
 * (a filter word narrows it). Shortcuts are left out to keep it small.
 */
export function menuDigest(entries: MenuEntry[], filter = '', max = 2500): string {
  const f = fold(filter)
  const pick = entries.filter((e) => e.enabled && (!f || fold(e.path.join(' ')).includes(f)))
  const byTop = new Map<string, string[]>()
  for (const e of pick) byTop.set(e.path[0], [...(byTop.get(e.path[0]) ?? []), e.path.slice(1).join(' > ')])
  let out = ''
  for (const [top, items] of byTop) {
    const line = `${top}: ${items.join(' | ')}\n`
    if (out.length + line.length > max) {
      out += `${top}: ${items.join(' | ').slice(0, Math.max(0, max - out.length - top.length - 6))}…\n`
      break
    }
    out += line
  }
  return out.trim()
}
