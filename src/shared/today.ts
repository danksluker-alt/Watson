// The Today page as a workspace: a few views (All, School, Work, Personal), each its own set of cards in
// the user's order and sizes. Pure (no DOM, no Electron): layouts, edits, and which view a Focus means.
// Saved in settings `today`; `cleanToday` repairs anything old or hand-edited.

export type TodayView = 'all' | 'school' | 'work' | 'personal'
export const VIEWS: TodayView[] = ['all', 'school', 'work', 'personal']
export const VIEW_LABEL: Record<TodayView, string> = { all: 'Everything', school: 'School', work: 'Work', personal: 'Personal' }

/** What a card shows. `reminders` can be pinned to one Reminders list ("School"). */
export type CardKind = 'now' | 'events' | 'reminders' | 'done' | 'modes' | 'widgets' | 'agents' | 'insights' | 'suggestion'
export const CARD_KINDS: CardKind[] = ['now', 'events', 'reminders', 'done', 'modes', 'widgets', 'agents', 'insights', 'suggestion']
export const CARD_INFO: Record<CardKind, { title: string; about: string; multiple?: boolean }> = {
  now: { title: 'Right now', about: 'AIs working, questions waiting on you, timers' },
  events: { title: 'Schedule', about: "Today's events on a time line, then what's next" },
  reminders: { title: 'Reminders', about: 'Tick off, add, see what’s due first. Pin one list.', multiple: true },
  done: { title: 'Done for you', about: 'What Watson did today' },
  modes: { title: 'Modes', about: 'Start Study Buddy, Quiz Night or your own' },
  widgets: { title: 'Widgets', about: 'Your first dashboard widgets' },
  agents: { title: 'AI team', about: 'Who is working, and a quick message to any of them' },
  insights: { title: 'This week', about: 'Requests, hand-offs, streak and cost' },
  suggestion: { title: 'Suggestion', about: 'One idea from your Brain' },
}

export type CardSize = 'half' | 'full'
export type TodayCard = { id: string; kind: CardKind; size: CardSize; list?: string }
export type TodayPrefs = {
  /** 'auto' = follow the Mac's Focus (Work → Work…), else the view picked by hand. */
  view: TodayView | 'auto'
  layouts: Record<TodayView, TodayCard[]>
  /** A Focus name (lower case) → the view it opens. Unknown names are guessed by `viewForFocus`. */
  focusViews: Record<string, TodayView>
}

let seq = 0
const newId = (kind: CardKind) => `${kind}-${Date.now().toString(36)}${(++seq).toString(36)}`
const card = (kind: CardKind, size: CardSize, list?: string): TodayCard => ({ id: `${kind}${list ? `-${list.toLowerCase()}` : ''}`, kind, size, ...(list ? { list } : {}) })

/** Starting layouts: every view leads with what's live and the day's schedule, then its own things. */
export function defaultLayouts(): Record<TodayView, TodayCard[]> {
  return {
    all: [card('now', 'full'), card('events', 'full'), card('reminders', 'half'), card('done', 'half'), card('modes', 'full'), card('widgets', 'half'), card('agents', 'half'), card('insights', 'full'), card('suggestion', 'full')],
    school: [card('now', 'full'), card('events', 'full'), card('reminders', 'half', 'School'), card('modes', 'half'), card('agents', 'half'), card('done', 'half')],
    work: [card('now', 'full'), card('events', 'full'), card('reminders', 'half', 'Work'), card('agents', 'half'), card('done', 'half'), card('widgets', 'half')],
    personal: [card('now', 'full'), card('events', 'full'), card('reminders', 'half'), card('widgets', 'half'), card('modes', 'full'), card('insights', 'full')],
  }
}

export function defaultToday(): TodayPrefs {
  return { view: 'auto', layouts: defaultLayouts(), focusViews: {} }
}

const isView = (v: unknown): v is TodayView => typeof v === 'string' && (VIEWS as string[]).includes(v)
const isKind = (v: unknown): v is CardKind => typeof v === 'string' && (CARD_KINDS as string[]).includes(v)

/** Saved prefs made safe: unknown cards dropped, repeats of single cards removed, missing views refilled. */
export function cleanToday(raw: unknown): TodayPrefs {
  const d = defaultToday()
  if (!raw || typeof raw !== 'object') return d
  const r = raw as Partial<TodayPrefs>
  const layouts = {} as Record<TodayView, TodayCard[]>
  for (const v of VIEWS) {
    const list = Array.isArray(r.layouts?.[v]) ? r.layouts![v] : null
    if (!list) {
      layouts[v] = d.layouts[v]
      continue
    }
    const seen = new Set<string>()
    layouts[v] = list
      .filter((c): c is TodayCard => Boolean(c) && isKind((c as TodayCard).kind))
      .map((c) => ({ id: typeof c.id === 'string' && c.id ? c.id.slice(0, 60) : newId(c.kind), kind: c.kind, size: (c.size === 'full' ? 'full' : 'half') as CardSize, ...(typeof c.list === 'string' && c.list.trim() ? { list: c.list.trim().slice(0, 60) } : {}) }))
      .filter((c) => {
        const key = CARD_INFO[c.kind].multiple ? c.id : c.kind
        if (seen.has(key) || seen.has(c.id)) return false
        seen.add(key)
        seen.add(c.id)
        return true
      })
      .slice(0, 24)
  }
  const focusViews: Record<string, TodayView> = {}
  for (const [k, v] of Object.entries(r.focusViews ?? {})) if (isView(v) && k.trim()) focusViews[k.trim().toLowerCase().slice(0, 60)] = v
  return { view: r.view === 'auto' || isView(r.view) ? r.view : 'auto', layouts, focusViews }
}

// ---- Edits (each returns new prefs) ----

const withLayout = (p: TodayPrefs, view: TodayView, cards: TodayCard[]): TodayPrefs => ({ ...p, layouts: { ...p.layouts, [view]: cards } })

/** Moves a card to the position of another (drag and drop), or one step with `delta`. */
export function moveCard(p: TodayPrefs, view: TodayView, id: string, to: string | number): TodayPrefs {
  const list = [...p.layouts[view]]
  const from = list.findIndex((c) => c.id === id)
  if (from < 0) return p
  const target = typeof to === 'number' ? Math.max(0, Math.min(list.length - 1, from + to)) : list.findIndex((c) => c.id === to)
  if (target < 0 || target === from) return p
  const [c] = list.splice(from, 1)
  list.splice(target, 0, c)
  return withLayout(p, view, list)
}

export function removeCard(p: TodayPrefs, view: TodayView, id: string): TodayPrefs {
  return withLayout(p, view, p.layouts[view].filter((c) => c.id !== id))
}

export function resizeCard(p: TodayPrefs, view: TodayView, id: string): TodayPrefs {
  return withLayout(p, view, p.layouts[view].map((c) => (c.id === id ? { ...c, size: c.size === 'full' ? 'half' : 'full' } : c)))
}

/** Pins a reminders card to one list ('' = all lists). */
export function setCardList(p: TodayPrefs, view: TodayView, id: string, list: string): TodayPrefs {
  return withLayout(p, view, p.layouts[view].map((c) => (c.id === id ? { ...c, list: list.trim() || undefined } : c)).map((c) => (c.list ? c : { id: c.id, kind: c.kind, size: c.size })))
}

/** Adds a card at the end (a single card already there just stays). */
export function addCard(p: TodayPrefs, view: TodayView, kind: CardKind, list?: string): TodayPrefs {
  const have = p.layouts[view]
  if (!CARD_INFO[kind].multiple && have.some((c) => c.kind === kind)) return p
  const size: CardSize = kind === 'events' || kind === 'now' || kind === 'insights' ? 'full' : 'half'
  return withLayout(p, view, [...have, { id: newId(kind), kind, size, ...(list?.trim() ? { list: list.trim() } : {}) }])
}

/** Cards that can still be added to a view. */
export function addable(p: TodayPrefs, view: TodayView): CardKind[] {
  return CARD_KINDS.filter((k) => CARD_INFO[k].multiple || !p.layouts[view].some((c) => c.kind === k))
}

export function resetView(p: TodayPrefs, view: TodayView): TodayPrefs {
  return withLayout(p, view, defaultLayouts()[view])
}

// ---- Focus ----

/** Which view a Focus means: the user's own choice first, then its name ("Work", "School", "Study"…). */
export function viewForFocus(focus: string | null | undefined, map: Record<string, TodayView> = {}): TodayView | null {
  const name = (focus ?? '').trim().toLowerCase()
  if (!name) return null
  if (map[name]) return map[name]
  if (/\b(work|office|job|meeting|shift)\b/.test(name)) return 'work'
  if (/\b(school|study|studying|class|classes|homework|college|university|uni|lecture|learning)\b/.test(name)) return 'school'
  if (/\b(personal|home|family|weekend|fitness|gym|reading|gaming|mindfulness|free time)\b/.test(name)) return 'personal'
  return null
}

/** The view to show: a hand pick, else the Focus's view, else everything. */
export function activeView(p: TodayPrefs, focus: string | null | undefined): { view: TodayView; byFocus: boolean } {
  if (p.view !== 'auto') return { view: p.view, byFocus: false }
  const v = viewForFocus(focus, p.focusViews)
  return v ? { view: v, byFocus: true } : { view: 'all', byFocus: false }
}

/** "Wed, Dec 2" / "Today 11:59 PM" / "Overdue · Mon" for a reminder's due time. */
export function dueLabel(due: number, now: number): { text: string; overdue: boolean; soon: boolean } {
  const d = new Date(due)
  const n = new Date(now)
  const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const days = Math.round((startOfDay(d) - startOfDay(n)) / 86_400_000)
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  const overdue = due < now
  if (overdue) return { text: `Overdue · ${days === 0 ? time : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}`, overdue, soon: true }
  if (days === 0) return { text: `Today ${time}`, overdue, soon: true }
  if (days === 1) return { text: `Tomorrow ${time}`, overdue, soon: true }
  if (days < 7) return { text: `${d.toLocaleDateString('en-US', { weekday: 'long' })} ${time}`, overdue, soon: false }
  return { text: d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }), overdue, soon: false }
}

/**
 * The sizes cards are drawn at: a half card with no partner on its row (a full card or the end comes next) fills the
 * row, so the page never shows a half card beside an empty gap. The saved sizes don't change.
 */
export function shownSizes(cards: { size: CardSize }[]): CardSize[] {
  const out: CardSize[] = []
  let col = 0
  cards.forEach((c, i) => {
    if (c.size === 'full') {
      col = 0
      return void out.push('full')
    }
    const next = cards[i + 1]
    if (col === 0 && (!next || next.size === 'full')) return void out.push('full')
    out.push('half')
    col = col === 0 ? 1 : 0
  })
  return out
}
