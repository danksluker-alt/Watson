// The Today page as a workspace: views (Everything plus the ones you use: School, Work, Personal, or your own),
// each with its own cards in your order and sizes, its own calendars, and the Focus that opens it. Pure (no DOM,
// no Electron): layouts, edits, which view a Focus means, and the "moment" a class or meeting is happening.
// Saved in settings `today`; `cleanToday` repairs anything old or hand-edited (the first version had four fixed
// views and `view: 'auto'`).
import type { TileSize } from './types'
import { DASH_KINDS } from './tiles.ts'

/** A view's id: 'all' always exists; the built-ins are 'school', 'work', 'personal'; your own are `v-…`. */
export type TodayView = string
export const BUILT_IN_VIEWS = ['all', 'school', 'work', 'personal'] as const
/** Icons a view can wear (drawn in the renderer). */
export type ViewIcon = 'all' | 'school' | 'work' | 'personal' | 'home' | 'heart' | 'star' | 'gym' | 'church' | 'travel' | 'code' | 'music'
export const VIEW_ICONS: ViewIcon[] = ['school', 'work', 'personal', 'home', 'heart', 'star', 'gym', 'church', 'travel', 'code', 'music']

export type ViewDef = { id: TodayView; name: string; icon: ViewIcon }

const BUILT_IN_DEFS: Record<string, ViewDef> = {
  all: { id: 'all', name: 'Everything', icon: 'all' },
  school: { id: 'school', name: 'School', icon: 'school' },
  work: { id: 'work', name: 'Work', icon: 'work' },
  personal: { id: 'personal', name: 'Personal', icon: 'personal' },
}

/** What a card shows. `reminders` can be pinned to one Reminders list ("School"). A `section` is a title of your own
 *  ("School stuff") that groups the cards after it, up to the next section; it can be folded away. `mac` mirrors the
 *  Mac's own desktop widgets. `widget` is any of Watson's widgets (weather, a stock, a website…) at any size. */
/** Modes live in Watson's face menu and notifications behind the bell in the header, and suggestions in the Ask box, so
 *  none of them is a card (saved layouts that still have one simply drop it). */
export type CardKind = 'now' | 'events' | 'reminders' | 'done' | 'widgets' | 'agents' | 'insights' | 'inbox' | 'people' | 'widget' | 'section' | 'mac'
export const CARD_KINDS: CardKind[] = ['now', 'events', 'reminders', 'inbox', 'people', 'done', 'widgets', 'agents', 'insights', 'mac', 'widget', 'section']
export const CARD_INFO: Record<CardKind, { title: string; about: string; multiple?: boolean; size: CardSize }> = {
  now: { title: 'Right now', about: 'AIs working, questions waiting on you, timers', size: 'full' },
  events: { title: 'Schedule', about: 'Today on a time line, from the calendars you pick for this view', size: 'full' },
  reminders: { title: 'Reminders', about: 'Tick off and add. Pin one list, or show them all', multiple: true, size: 'half' },
  inbox: { title: 'Inbox', about: 'Your newest mail, unread first', size: 'half' },
  people: { title: 'People', about: 'Who you text most, one tap opens the chat', size: 'half' },
  done: { title: 'Done for you', about: 'What Watson did today', size: 'half' },
  widgets: { title: 'Widget grid', about: 'Widgets Watson added for you, in a grid', size: 'half' },
  agents: { title: 'AI team', about: 'Who is working, and a click to their desks', size: 'half' },
  insights: { title: 'This week', about: 'Requests, hand-offs, streak and cost', size: 'full' },
  mac: { title: 'Desktop widgets', about: 'Your Mac’s own widgets, mirrored live', size: 'full' },
  widget: { title: 'Widget', about: 'Weather, stocks, a clock, a website and more', multiple: true, size: 'half' },
  section: { title: 'Section', about: 'A title of your own over the cards below it', multiple: true, size: 'full' },
}

/** The kinds a widget card can be (every widget of the old Widgets page): Watson's own, and websites. */
export const WIDGET_KINDS = DASH_KINDS.map((k) => k.kind)

/** How a widget sits on Today: Small (a quarter of the row, square), Medium (half, short), Large (half, tall) or Wide
 *  (the whole row). Only the looks a kind has are offered (a clock has no Large). */
export type WidgetLook = 'small' | 'medium' | 'large' | 'wide'
export const WIDGET_LOOKS: { id: WidgetLook; name: string; size: CardSize; tile: TileSize }[] = [
  { id: 'small', name: 'Small', size: 'quarter', tile: 'small' },
  { id: 'medium', name: 'Medium', size: 'half', tile: 'medium' },
  { id: 'large', name: 'Large', size: 'half', tile: 'large' },
  { id: 'wide', name: 'Wide', size: 'full', tile: 'medium' },
]
export function looksFor(kind: string): WidgetLook[] {
  const sizes = DASH_KINDS.find((k) => k.kind === kind)?.sizes ?? []
  return WIDGET_LOOKS.filter((l) => sizes.includes(l.tile)).map((l) => l.id)
}
/** A widget card's look, from its width and tile size. */
export function lookOf(c: Pick<TodayCard, 'size' | 'tile'>): WidgetLook {
  if (c.size === 'quarter') return 'small'
  if (c.size === 'full') return 'wide'
  return c.tile === 'large' ? 'large' : 'medium'
}

/** A quarter of the row (small widgets only), half, or the whole row. */
export type CardSize = 'quarter' | 'half' | 'full'
/** `hours`: how many hours the Schedule card shows (its height, dragged from its corner); 4–12, unset = automatic. */
/** `height`: a card's height in points, dragged from its corner (140–1200; unset = fits its content). */
/** `title`/`collapsed`: a section's own title, and whether its cards are folded away. `tile`: a widget's drawing size. */
export type TodayCard = {
  id: string
  kind: CardKind
  size: CardSize
  list?: string
  hours?: number
  height?: number
  widget?: { kind: string; params: Record<string, string> }
  tile?: TileSize
  title?: string
  collapsed?: boolean
}

/** A calendar shown on Today: an Apple one by its name, or a linked feed (Google, Outlook…) by its id. */
export type CalendarKey = `apple:${string}` | `feed:${string}`

export type TodayPrefs = {
  /** The view picked by hand. */
  view: TodayView
  /** Follow the Mac's Focus: a Focus that opens a view switches to it while it's on. */
  followFocus: boolean
  /** The views you use, in order ('all' is always first). */
  views: ViewDef[]
  layouts: Record<TodayView, TodayCard[]>
  /** A Focus name (lower case) → the view it opens. Unknown names are guessed by `viewForFocus`. */
  focusViews: Record<string, TodayView>
  /** Each view's calendars; missing or empty = every calendar. */
  calendars: Record<TodayView, CalendarKey[]>
  /** The People card's favorites, by their name in Contacts. */
  people: string[]
  /** The People card's own list (from Messages): who you text most, or most lately. */
  peopleSort: 'top' | 'recent'
  /** Moments put away for today ("record this class"): `${kind}:${eventStart}`. */
  dismissed: string[]
  /** The "Make Today yours" checklist was finished or put away. */
  setupDone: boolean
  /** Edit was used at least once (a step of that checklist). */
  edited: boolean
  /** The Mac's Focuses already given a view (lower case), so a view you removed isn't made again. */
  syncedFocuses: string[]
}

let seq = 0
const newId = (kind: string) => `${kind}-${Date.now().toString(36)}${(++seq).toString(36)}`
const card = (kind: CardKind, size: CardSize, list?: string): TodayCard => ({ id: `${kind}${list ? `-${list.toLowerCase()}` : ''}`, kind, size, ...(list ? { list } : {}) })
const section = (title: string): TodayCard => ({ id: `s-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, kind: 'section', size: 'full', title })
const small = (kind: string, params: Record<string, string> = {}): TodayCard => ({ id: `w-${kind}`, kind: 'widget', size: 'quarter', tile: 'small', widget: { kind, params } })

/** Starting layouts: every view leads with what's live and the day's schedule, then its own things. */
export function defaultLayout(view: TodayView): TodayCard[] {
  switch (view) {
    case 'all':
      return [
        card('now', 'full'),
        card('events', 'full'),
        card('reminders', 'half'),
        card('inbox', 'half'),
        section('At a glance'),
        small('weather'),
        small('clock', { cities: 'London,Tokyo' }),
        small('battery'),
        small('nowPlaying'),
        section('People and AIs'),
        card('people', 'half'),
        card('agents', 'half'),
        card('done', 'half'),
        card('insights', 'full'),
      ]
    case 'school':
      return [card('now', 'full'), card('events', 'full'), card('reminders', 'half', 'School'), card('done', 'half'), card('agents', 'full')]
    case 'work':
      return [card('now', 'full'), card('events', 'full'), card('inbox', 'half'), card('reminders', 'half', 'Work'), card('people', 'half'), card('agents', 'half')]
    case 'personal':
      return [card('now', 'full'), card('events', 'full'), card('reminders', 'half'), card('people', 'half'), small('weather'), small('nowPlaying'), card('inbox', 'half'), card('insights', 'full')]
    default:
      return [card('now', 'full'), card('events', 'full'), card('reminders', 'half'), card('done', 'half')]
  }
}

/**
 * The views someone starts with: Everything and Personal always; School and Work only when something on the Mac says
 * they fit (a calendar, a Reminders list or a Focus named like them), since not everyone studies or works yet. With
 * nothing known, all four (each easy to hide).
 */
export function defaultViews(hints?: { school: boolean; work: boolean }): ViewDef[] {
  const v = [BUILT_IN_DEFS.all]
  if (!hints || hints.school) v.push(BUILT_IN_DEFS.school)
  if (!hints || hints.work) v.push(BUILT_IN_DEFS.work)
  v.push(BUILT_IN_DEFS.personal)
  return v
}

/** Does anything on the Mac look like school or work? Names of calendars, Reminders lists and Focuses. */
export function viewHints(names: string[]): { school: boolean; work: boolean } {
  const all = names.join(' | ')
  return {
    school: /\b(school|class(es)?|course|university|college|campus|byu|canvas|semester|homework|study|lecture)\b/i.test(all) || names.some((n) => /^[A-Z]{2,5}\s?\d{2,4}\b/.test(n)),
    work: /\b(work|office|job|team|company|clients?|meetings?)\b/i.test(all),
  }
}

export function defaultToday(hints?: { school: boolean; work: boolean }): TodayPrefs {
  const views = defaultViews(hints)
  return {
    view: 'all',
    followFocus: true,
    views,
    layouts: Object.fromEntries(views.map((v) => [v.id, defaultLayout(v.id)])),
    focusViews: {},
    calendars: {},
    people: [],
    peopleSort: 'top',
    dismissed: [],
    setupDone: false,
    edited: false,
    syncedFocuses: [],
  }
}

const isKind = (v: unknown): v is CardKind => typeof v === 'string' && (CARD_KINDS as string[]).includes(v)
const isIcon = (v: unknown): v is ViewIcon => v === 'all' || (typeof v === 'string' && (VIEW_ICONS as string[]).includes(v))
const cleanName = (v: unknown, n = 40) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '')

function cleanWidget(w: unknown): TodayCard['widget'] | null {
  const o = w as TodayCard['widget']
  if (!o || !(WIDGET_KINDS as string[]).includes(o.kind)) return null
  const params: Record<string, string> = {}
  // A website widget keeps its address (often long after sign-in) and the id of its saved area (`clip`).
  for (const [k, v] of Object.entries(o.params ?? {})) if (typeof v === 'string' && v.trim() && /^[a-z]{1,12}$/i.test(k)) params[k] = v.trim().slice(0, k === 'url' ? 2048 : 120)
  if (o.kind === 'web' && !params.clip) return null
  return { kind: o.kind, params }
}

/** A tile size the widget's kind has (else the nearest smaller one). */
function fitTile(kind: string, tile: unknown, size: CardSize): TileSize {
  const sizes = DASH_KINDS.find((k) => k.kind === kind)?.sizes ?? ['small', 'medium']
  const want: TileSize = tile === 'small' || tile === 'medium' || tile === 'large' ? tile : size === 'quarter' ? 'small' : 'medium'
  if (sizes.includes(want)) return want
  return want === 'large' && sizes.includes('medium') ? 'medium' : 'small'
}

function cleanCards(list: unknown, fallback: TodayCard[]): TodayCard[] {
  if (!Array.isArray(list)) return fallback
  const seen = new Set<string>()
  return list
    .filter((c): c is TodayCard => Boolean(c) && isKind((c as TodayCard).kind))
    .map((c) => ({
      id: typeof c.id === 'string' && c.id ? c.id.slice(0, 60) : newId(c.kind),
      kind: c.kind,
      // Only a widget can be a quarter; a section always spans the row.
      size: (c.kind === 'section' || c.size === 'full' ? 'full' : c.size === 'quarter' && c.kind === 'widget' ? 'quarter' : 'half') as CardSize,
      ...(c.kind === 'section' ? { title: cleanName(c.title) || 'Section', ...(c.collapsed === true ? { collapsed: true } : {}) } : {}),
      ...(c.kind === 'widget' && cleanWidget(c.widget) ? { tile: fitTile(c.widget!.kind, c.tile, c.size === 'full' ? 'full' : c.size === 'quarter' ? 'quarter' : 'half') } : {}),
      ...(typeof c.list === 'string' && c.list.trim() ? { list: c.list.trim().slice(0, 60) } : {}),
      ...(c.kind === 'widget' && cleanWidget(c.widget) ? { widget: cleanWidget(c.widget)! } : {}),
      ...(c.kind === 'events' && typeof c.hours === 'number' && c.hours >= 4 && c.hours <= 12 ? { hours: Math.round(c.hours) } : {}),
      ...(c.kind !== 'events' && typeof c.height === 'number' && c.height >= 140 && c.height <= 1200 ? { height: Math.round(c.height) } : {}),
    }))
    .filter((c) => c.kind !== 'widget' || c.widget)
    .filter((c) => {
      const key = CARD_INFO[c.kind].multiple ? c.id : c.kind
      if (seen.has(key) || seen.has(c.id)) return false
      seen.add(key)
      seen.add(c.id)
      return true
    })
    .slice(0, 40)
}

/** Saved prefs made safe: unknown cards dropped, repeats of single cards removed, missing views refilled. */
export function cleanToday(raw: unknown, hints?: { school: boolean; work: boolean }): TodayPrefs {
  const d = defaultToday(hints)
  if (!raw || typeof raw !== 'object') return d
  const r = raw as Partial<TodayPrefs> & { view?: string; views?: unknown }
  // Views: the saved list (Everything first, no repeats); the first version had none saved (all four).
  const views: ViewDef[] = []
  const savedViews = Array.isArray(r.views) ? (r.views as unknown[]) : (BUILT_IN_VIEWS as readonly string[]).map((id) => BUILT_IN_DEFS[id])
  for (const x of savedViews) {
    const o = x as Partial<ViewDef> | null
    const id = typeof o?.id === 'string' ? o.id.slice(0, 40) : ''
    if (!id || views.some((v) => v.id === id) || id === 'all') continue
    if (!BUILT_IN_DEFS[id] && !/^v-[\w-]+$/.test(id)) continue
    views.push({ id, name: cleanName(o?.name) || BUILT_IN_DEFS[id]?.name || 'View', icon: isIcon(o?.icon) && o?.icon !== 'all' ? o.icon : (BUILT_IN_DEFS[id]?.icon ?? 'star') })
  }
  const allDef = (savedViews as Partial<ViewDef>[]).find((v) => v?.id === 'all')
  views.unshift({ ...BUILT_IN_DEFS.all, ...(cleanName(allDef?.name) ? { name: cleanName(allDef?.name) } : {}) })
  const layouts: Record<TodayView, TodayCard[]> = {}
  for (const v of views) layouts[v.id] = cleanCards(r.layouts?.[v.id], defaultLayout(v.id))
  const has = (id: unknown): id is TodayView => typeof id === 'string' && views.some((v) => v.id === id)
  const focusViews: Record<string, TodayView> = {}
  for (const [k, v] of Object.entries(r.focusViews ?? {})) if (has(v) && k.trim()) focusViews[k.trim().toLowerCase().slice(0, 60)] = v
  const calendars: Record<TodayView, CalendarKey[]> = {}
  for (const [k, list] of Object.entries(r.calendars ?? {}))
    if (has(k) && Array.isArray(list)) calendars[k] = [...new Set(list.filter((x): x is CalendarKey => typeof x === 'string' && /^(apple|feed):.{1,80}$/.test(x)))].slice(0, 30)
  const people = [...new Set((Array.isArray(r.people) ? r.people : []).map((x) => cleanName(x, 60)).filter(Boolean))].slice(0, 8)
  const dismissed = (Array.isArray(r.dismissed) ? r.dismissed : []).filter((x): x is string => typeof x === 'string').slice(-20)
  // The first version: view 'auto' = follow the Focus.
  const legacyAuto = r.view === 'auto'
  return {
    view: has(r.view) ? r.view : 'all',
    followFocus: typeof r.followFocus === 'boolean' ? r.followFocus : legacyAuto || r.view === undefined ? true : false,
    views,
    layouts,
    focusViews,
    calendars,
    people,
    peopleSort: r.peopleSort === 'recent' ? 'recent' : 'top',
    dismissed,
    setupDone: r.setupDone === true,
    edited: r.edited === true,
    syncedFocuses: [...new Set((Array.isArray(r.syncedFocuses) ? r.syncedFocuses : []).filter((x): x is string => typeof x === 'string').map((x) => x.trim().toLowerCase().slice(0, 60)))].slice(0, 30),
  }
}

export const viewDef = (p: TodayPrefs, id: TodayView): ViewDef => p.views.find((v) => v.id === id) ?? BUILT_IN_DEFS[id] ?? { id, name: 'View', icon: 'star' }

// ---- Edits (each returns new prefs) ----

const withLayout = (p: TodayPrefs, view: TodayView, cards: TodayCard[]): TodayPrefs => ({ ...p, layouts: { ...p.layouts, [view]: cards } })
const cardsOf = (p: TodayPrefs, view: TodayView) => p.layouts[view] ?? []

/** Moves a card to the position of another (drag and drop), or one step with `delta`. */
export function moveCard(p: TodayPrefs, view: TodayView, id: string, to: string | number): TodayPrefs {
  const list = [...cardsOf(p, view)]
  const from = list.findIndex((c) => c.id === id)
  if (from < 0) return p
  const target = typeof to === 'number' ? Math.max(0, Math.min(list.length - 1, from + to)) : list.findIndex((c) => c.id === to)
  if (target < 0 || target === from) return p
  const [c] = list.splice(from, 1)
  list.splice(target, 0, c)
  return withLayout(p, view, list)
}

export function removeCard(p: TodayPrefs, view: TodayView, id: string): TodayPrefs {
  return withLayout(
    p,
    view,
    cardsOf(p, view).filter((c) => c.id !== id),
  )
}

export function resizeCard(p: TodayPrefs, view: TodayView, id: string, size?: CardSize): TodayPrefs {
  return withLayout(
    p,
    view,
    cardsOf(p, view).map((c) => (c.id === id ? { ...c, size: size ?? (c.size === 'full' ? 'half' : 'full') } : c)),
  )
}

/** Pins a reminders card to one list ('' = all lists). */
export function setCardList(p: TodayPrefs, view: TodayView, id: string, list: string): TodayPrefs {
  return withLayout(
    p,
    view,
    cardsOf(p, view)
      .map((c) => {
        if (c.id !== id) return c
        // Only this card's list changes (other cards keep their widget, hours…).
        const { list: _old, ...rest } = c
        return list.trim() ? { ...rest, list: list.trim() } : rest
      }),
  )
}

/** The Schedule card's height in hours (4–12), from dragging its corner; null = automatic. */
export function setCardHours(p: TodayPrefs, view: TodayView, id: string, hours: number | null): TodayPrefs {
  return withLayout(
    p,
    view,
    cardsOf(p, view).map((c) => {
      if (c.id !== id) return c
      const { hours: _old, ...rest } = c
      return hours === null ? rest : { ...rest, hours: Math.max(4, Math.min(12, Math.round(hours))) }
    }),
  )
}

/** A card's height in points (140–1200), from dragging its corner; null = fit its content again. */
export function setCardHeight(p: TodayPrefs, view: TodayView, id: string, height: number | null): TodayPrefs {
  return withLayout(
    p,
    view,
    cardsOf(p, view).map((c) => {
      if (c.id !== id) return c
      const { height: _old, ...rest } = c
      return height === null ? rest : { ...rest, height: Math.max(140, Math.min(1200, Math.round(height))) }
    }),
  )
}

/** Swaps a card for another kind in the same place (press and hold → Change). */
export function replaceCard(p: TodayPrefs, view: TodayView, id: string, kind: CardKind, list?: string): TodayPrefs {
  const have = cardsOf(p, view)
  const at = have.findIndex((c) => c.id === id)
  if (at < 0) return addCard(p, view, kind, list)
  const without = withLayout(p, view, have.filter((c) => c.id !== id))
  return addCard(without, view, kind, list, at)
}

/** Swaps a card for a widget card in the same place. */
export function replaceWithWidget(p: TodayPrefs, view: TodayView, id: string, kind: string, params: Record<string, string> = {}, look?: WidgetLook): TodayPrefs {
  const have = cardsOf(p, view)
  const at = have.findIndex((c) => c.id === id)
  const old = have[at]
  const without = at < 0 ? p : withLayout(p, view, have.filter((c) => c.id !== id))
  return addWidget(without, view, kind, params, at < 0 ? undefined : at, look ?? (old ? (old.kind === 'widget' ? lookOf(old) : old.size === 'full' ? 'wide' : 'medium') : 'medium'))
}

/** Adds a card (at the end, or at `at`); a single card already there just stays. */
export function addCard(p: TodayPrefs, view: TodayView, kind: CardKind, list?: string, at?: number): TodayPrefs {
  const have = cardsOf(p, view)
  if (!CARD_INFO[kind].multiple && have.some((c) => c.kind === kind)) return p
  const c: TodayCard = { id: newId(kind), kind, size: CARD_INFO[kind].size, ...(list?.trim() ? { list: list.trim() } : {}) }
  const next = [...have]
  next.splice(at === undefined ? next.length : Math.max(0, Math.min(next.length, at)), 0, c)
  return withLayout(p, view, next)
}

/** A widget as a card of its own ("Weather in Lisbon") in the look asked for (Medium when unsaid). */
export function addWidget(p: TodayPrefs, view: TodayView, kind: string, params: Record<string, string> = {}, at?: number, look: WidgetLook = 'medium'): TodayPrefs {
  const w = cleanWidget({ kind, params })
  if (!w) return p
  const fits = looksFor(kind)
  const l = WIDGET_LOOKS.find((x) => x.id === (fits.includes(look) ? look : fits.includes('medium') ? 'medium' : fits[0]))!
  const next = [...cardsOf(p, view)]
  next.splice(at === undefined ? next.length : Math.max(0, Math.min(next.length, at)), 0, { id: newId(`w-${kind}`), kind: 'widget', size: l.size, tile: fitTile(kind, l.tile, l.size), widget: w })
  return withLayout(p, view, next)
}

/** Changes a widget card's look (Small, Medium, Large, Wide); a look its kind lacks is ignored. */
export function setWidgetLook(p: TodayPrefs, view: TodayView, id: string, look: WidgetLook): TodayPrefs {
  const l = WIDGET_LOOKS.find((x) => x.id === look)
  if (!l) return p
  return withLayout(
    p,
    view,
    cardsOf(p, view).map((c) => (c.id === id && c.kind === 'widget' && c.widget && looksFor(c.widget.kind).includes(look) ? { ...c, size: l.size, tile: l.tile } : c)),
  )
}

/** Changes what a widget card shows (another city, symbol, note…), keeping its place and look. */
export function setWidgetParams(p: TodayPrefs, view: TodayView, id: string, params: Record<string, string>): TodayPrefs {
  return withLayout(
    p,
    view,
    cardsOf(p, view).map((c) => {
      if (c.id !== id || c.kind !== 'widget' || !c.widget) return c
      const w = cleanWidget({ kind: c.widget.kind, params: c.widget.kind === 'web' ? { ...c.widget.params, ...params } : params })
      return w ? { ...c, widget: w } : c
    }),
  )
}

/** A widget card's title: its kind's name, and the city, symbol, note or site it shows. */
export function widgetTitle(w: { kind: string; params: Record<string, string> }): string {
  const name = DASH_KINDS.find((x) => x.kind === w.kind)?.name ?? 'Widget'
  if (w.kind === 'web') return w.params.name || (w.params.url ? w.params.url.replace(/^https?:\/\/(www\.)?/, '').split('/')[0] : name)
  const what = w.params.location || w.params.symbol?.toUpperCase() || w.params.title || ''
  return what ? `${name} · ${what}` : name
}

/** Cards that can still be added to a view (widgets and sections have their own places in the gallery). */
export function addable(p: TodayPrefs, view: TodayView): CardKind[] {
  return CARD_KINDS.filter((k) => k !== 'widget' && k !== 'section').filter((k) => CARD_INFO[k].multiple || !cardsOf(p, view).some((c) => c.kind === k))
}

// ---- Sections: your own titles over groups of cards ----

/** The view's cards in groups: the cards before the first section (no title), then each section with its cards. */
export function groupsOf(cards: TodayCard[]): { section: TodayCard | null; cards: TodayCard[] }[] {
  const out: { section: TodayCard | null; cards: TodayCard[] }[] = [{ section: null, cards: [] }]
  for (const c of cards) {
    if (c.kind === 'section') out.push({ section: c, cards: [] })
    else out[out.length - 1].cards.push(c)
  }
  return out[0].cards.length || out.length === 1 ? out : out.slice(1)
}

/** The cards that show: a folded section keeps its title, its cards step away. */
export function unfolded(cards: TodayCard[]): TodayCard[] {
  let folded = false
  return cards.filter((c) => {
    if (c.kind === 'section') {
      folded = Boolean(c.collapsed)
      return true
    }
    return !folded
  })
}

/** Where a card added "to this section" goes: right after its last card (or after the title when it has none). */
export function sectionEnd(cards: TodayCard[], sectionId: string): number {
  const at = cards.findIndex((c) => c.id === sectionId)
  if (at < 0) return cards.length
  let i = at + 1
  while (i < cards.length && cards[i].kind !== 'section') i++
  return i
}

/** A new section with your title, at the end (or at `at`). */
export function addSection(p: TodayPrefs, view: TodayView, title: string, at?: number): TodayPrefs {
  const t = cleanName(title) || 'New section'
  const next = [...cardsOf(p, view)]
  next.splice(at === undefined ? next.length : Math.max(0, Math.min(next.length, at)), 0, { id: newId('s'), kind: 'section', size: 'full', title: t })
  return withLayout(p, view, next)
}

export function renameSection(p: TodayPrefs, view: TodayView, id: string, title: string): TodayPrefs {
  const t = cleanName(title)
  if (!t) return p
  return withLayout(
    p,
    view,
    cardsOf(p, view).map((c) => (c.id === id && c.kind === 'section' ? { ...c, title: t } : c)),
  )
}

/** Folds a section's cards away, or opens them again. */
export function toggleSection(p: TodayPrefs, view: TodayView, id: string): TodayPrefs {
  return withLayout(
    p,
    view,
    cardsOf(p, view).map((c) => {
      if (c.id !== id || c.kind !== 'section') return c
      const { collapsed: _old, ...rest } = c
      return c.collapsed ? rest : { ...rest, collapsed: true }
    }),
  )
}

/** Moves a whole section (its title and its cards) one place up or down, past the neighbouring section. */
export function moveSection(p: TodayPrefs, view: TodayView, id: string, delta: -1 | 1): TodayPrefs {
  const cards = cardsOf(p, view)
  const groups = groupsOf(cards)
  const at = groups.findIndex((g) => g.section?.id === id)
  const to = at + delta
  // The untitled cards at the top stay at the top.
  if (at < 0 || to < 0 || to >= groups.length || !groups[to].section) return p
  const g = [...groups]
  ;[g[at], g[to]] = [g[to], g[at]]
  return withLayout(
    p,
    view,
    g.flatMap((x) => (x.section ? [x.section, ...x.cards] : x.cards)),
  )
}

/** Puts a card at the top of a section (dropped on its title); `sectionId` null = the very top of the page. */
export function moveToSection(p: TodayPrefs, view: TodayView, id: string, sectionId: string | null): TodayPrefs {
  const list = [...cardsOf(p, view)]
  const from = list.findIndex((c) => c.id === id)
  if (from < 0 || id === sectionId || list[from].kind === 'section') return p
  const [c] = list.splice(from, 1)
  const at = sectionId === null ? 0 : list.findIndex((x) => x.id === sectionId) + 1
  if (sectionId !== null && at === 0) return p
  list.splice(at, 0, c)
  return withLayout(p, view, list)
}

/** Removes a section's title. Its cards stay, joining the section above (`withCards` removes them too). */
export function removeSection(p: TodayPrefs, view: TodayView, id: string, withCards = false): TodayPrefs {
  const cards = cardsOf(p, view)
  const at = cards.findIndex((c) => c.id === id)
  if (at < 0) return p
  const end = sectionEnd(cards, id)
  return withLayout(p, view, withCards ? [...cards.slice(0, at), ...cards.slice(end)] : cards.filter((c) => c.id !== id))
}

export function resetView(p: TodayPrefs, view: TodayView): TodayPrefs {
  return withLayout(p, view, defaultLayout(view))
}

/** A new view of your own ("Church", "Gym"), starting with the basics; it opens right away. */
export function addView(p: TodayPrefs, name: string, icon: ViewIcon = 'star'): TodayPrefs {
  const n = cleanName(name)
  if (!n) return p
  // A built-in that was hidden comes back as itself.
  const built = Object.values(BUILT_IN_DEFS).find((b) => b.id !== 'all' && b.name.toLowerCase() === n.toLowerCase() && !p.views.some((v) => v.id === b.id))
  const def: ViewDef = built ?? {
    id: `v-${
      n
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 20) || 'view'
    }-${Date.now().toString(36).slice(-4)}`,
    name: n,
    icon,
  }
  if (p.views.length >= 8) return p
  return { ...p, views: [...p.views, def], layouts: { ...p.layouts, [def.id]: p.layouts[def.id] ?? defaultLayout(def.id) }, view: def.id }
}

/** Removes a view (never Everything); a Focus that opened it opens nothing now. */
export function removeView(p: TodayPrefs, id: TodayView): TodayPrefs {
  if (id === 'all' || !p.views.some((v) => v.id === id)) return p
  const layouts = { ...p.layouts }
  delete layouts[id]
  const calendars = { ...p.calendars }
  delete calendars[id]
  const focusViews = Object.fromEntries(Object.entries(p.focusViews).filter(([, v]) => v !== id))
  return { ...p, views: p.views.filter((v) => v.id !== id), layouts, calendars, focusViews, view: p.view === id ? 'all' : p.view }
}

export function renameView(p: TodayPrefs, id: TodayView, name: string, icon?: ViewIcon): TodayPrefs {
  const n = cleanName(name)
  return { ...p, views: p.views.map((v) => (v.id === id ? { ...v, ...(n ? { name: n } : {}), ...(icon && id !== 'all' ? { icon } : {}) } : v)) }
}

/** Sets which Focus opens a view (one Focus per view; '' = none). */
export function setViewFocus(p: TodayPrefs, id: TodayView, focus: string): TodayPrefs {
  const focusViews = Object.fromEntries(Object.entries(p.focusViews).filter(([, v]) => v !== id))
  const key = focus.trim().toLowerCase()
  if (key) focusViews[key] = id
  return { ...p, focusViews }
}

/** The Focus that opens a view: one set by hand, else a known Focus whose name it guesses. */
export function focusForView(p: TodayPrefs, id: TodayView, known: string[] = []): string | null {
  const set = Object.entries(p.focusViews).find(([, v]) => v === id)?.[0]
  if (set) return known.find((k) => k.toLowerCase() === set) ?? set.replace(/\b\w/g, (c) => c.toUpperCase())
  return known.find((k) => !p.focusViews[k.toLowerCase()] && viewForFocus(k, {}, p.views) === id) ?? null
}

/** Turns a calendar on or off for a view (empty = all of them; the first change starts from `all`). */
export function toggleCalendar(p: TodayPrefs, view: TodayView, key: CalendarKey, all: CalendarKey[]): TodayPrefs {
  const cur = p.calendars[view]?.length ? p.calendars[view] : all
  const next = cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key]
  const calendars = { ...p.calendars }
  // Everything picked = no filter (new calendars show up by themselves).
  if (all.length && all.every((k) => next.includes(k))) delete calendars[view]
  else calendars[view] = next
  return { ...p, calendars }
}

/** Is this calendar shown in a view? */
export function calendarShown(p: TodayPrefs, view: TodayView, key: CalendarKey): boolean {
  const list = p.calendars[view]
  return !list?.length || list.includes(key)
}

export function addPerson(p: TodayPrefs, name: string): TodayPrefs {
  const n = cleanName(name, 60)
  if (!n || p.people.some((x) => x.toLowerCase() === n.toLowerCase())) return p
  return { ...p, people: [...p.people, n].slice(0, 8) }
}

export function removePerson(p: TodayPrefs, name: string): TodayPrefs {
  return { ...p, people: p.people.filter((x) => x !== name) }
}

// ---- Focus ----

/** Which view a Focus means: the user's own choice first, then its name ("Work", "School", "Study"…). */
export function viewForFocus(focus: string | null | undefined, map: Record<string, TodayView> = {}, views?: ViewDef[]): TodayView | null {
  const name = (focus ?? '').trim().toLowerCase()
  if (!name) return null
  const exists = (v: TodayView) => !views || views.some((x) => x.id === v)
  if (map[name] && exists(map[name])) return map[name]
  // A view of your own with the Focus's name ("Church" Focus → "Church" view).
  const own = views?.find((v) => v.id !== 'all' && v.name.toLowerCase() === name)
  if (own) return own.id
  const guess = /\b(work|office|job|meeting|shift)\b/.test(name)
    ? 'work'
    : /\b(school|study|studying|class|classes|homework|college|university|uni|lecture|learning)\b/.test(name)
      ? 'school'
      : /\b(personal|home|family|weekend|fitness|gym|reading|gaming|mindfulness|free time)\b/.test(name)
        ? 'personal'
        : null
  return guess && exists(guess) ? guess : null
}

/** Focuses that aren't a place to work from (a view for them would only be noise). */
const NOT_A_VIEW = /^(do not disturb|sleep|driving|mindfulness|gaming|reduce interruptions)$/i

/** The icon a Focus's view gets, from its name. */
export function iconForFocus(name: string): ViewIcon {
  const n = name.toLowerCase()
  if (/school|study|class|homework|college|university|lecture/.test(n)) return 'school'
  if (/work|office|job|meeting|shift/.test(n)) return 'work'
  if (/fitness|gym|workout|run|sport/.test(n)) return 'gym'
  if (/church|faith|scripture|temple|prayer/.test(n)) return 'church'
  if (/code|coding|dev|build/.test(n)) return 'code'
  if (/music|practice|band/.test(n)) return 'music'
  if (/travel|trip|flight/.test(n)) return 'travel'
  if (/home|family/.test(n)) return 'home'
  if (/personal|me time|free/.test(n)) return 'personal'
  return 'star'
}

/** The Mac's own Focuses become Today's views, by themselves: each Focus seen for the first time gets a view
 *  (unless one already matches it, or it's Do Not Disturb, Sleep…), and following turns on. A Focus is only ever
 *  synced once, so a view you remove stays removed. Returns `p` itself when nothing changed. */
export function syncFocusViews(p: TodayPrefs, known: string[]): TodayPrefs {
  const fresh = known.map((k) => k.trim()).filter((k) => k && !p.syncedFocuses.includes(k.toLowerCase()))
  if (!fresh.length) return p
  let next: TodayPrefs = { ...p, followFocus: p.syncedFocuses.length ? p.followFocus : true }
  for (const name of fresh) {
    if (!NOT_A_VIEW.test(name) && !viewForFocus(name, next.focusViews, next.views) && next.views.length < 8) {
      const added = addView(next, name, iconForFocus(name))
      const made = added.views.at(-1)
      if (added !== next && made) next = { ...added, view: next.view, focusViews: { ...added.focusViews, [name.toLowerCase()]: made.id } }
    }
    next = { ...next, syncedFocuses: [...next.syncedFocuses, name.toLowerCase()].slice(-30) }
  }
  return next
}

/** The view to show: the Focus's view while following it, else the one picked by hand. */
export function activeView(p: TodayPrefs, focus: string | null | undefined): { view: TodayView; byFocus: boolean } {
  const exists = (v: TodayView) => p.views.some((x) => x.id === v)
  if (p.followFocus) {
    const v = viewForFocus(focus, p.focusViews, p.views)
    if (v && exists(v)) return { view: v, byFocus: true }
  }
  return { view: exists(p.view) ? p.view : 'all', byFocus: false }
}

// ---- Moments: a class or a meeting happening now (Watson offers to record it into notes) ----

export type MomentEvent = { title: string; start: number; end: number; calendar?: string; location?: string; allDay?: boolean }
/** before = starts within 10 min; live = on now; after = ended in the last 45 min (any homework or follow-ups?). */
export type Moment = { kind: 'class' | 'meeting'; event: MomentEvent; key: string; live: boolean; phase: 'before' | 'live' | 'after' }

const CLASS_TITLE = /\b(lecture|class|seminar|lab|section|lesson|tutorial|recitation|discussion|course)\b|^[A-Z]{2,5}\s?-?\d{2,4}[A-Z]?\b/i
const CLASS_CAL = /\b(school|class(es)?|course|university|college|campus|byu|canvas|semester|uni)\b/i
const MEETING = /\b(meeting|sync|stand-?up|1:1|one on one|interview|review|retro|planning|kickoff|kick-off|huddle|check-?in|standup|all-hands|offsite|brainstorm|demo)\b/i
const WORK_CAL = /\b(work|office|team|company)\b/i

/**
 * A class or a meeting on now (or starting within 10 minutes), for the "record it into notes" card: a class by its
 * title ("HIST 201", "Lecture"), its calendar ("School") or the School view; a meeting by its title or a Work
 * calendar/view. All-day events and ones put away today never count.
 */
export function momentNow(events: MomentEvent[], now: number, view: TodayView, dismissed: string[] = []): Moment | null {
  const kindOf = (e: MomentEvent): Moment['kind'] | null => {
    const isClass = CLASS_TITLE.test(e.title) || CLASS_CAL.test(e.calendar ?? '') || (view === 'school' && !MEETING.test(e.title))
    if (isClass) return 'class'
    return MEETING.test(e.title) || WORK_CAL.test(e.calendar ?? '') || view === 'work' ? 'meeting' : null
  }
  const timed = events.filter((e) => !e.allDay && e.end - e.start <= 5 * 3600_000)
  const on = timed.filter((e) => e.start - 10 * 60_000 <= now && now < e.end).sort((a, b) => Math.abs(a.start - now) - Math.abs(b.start - now))
  for (const e of on) {
    const kind = kindOf(e)
    if (!kind) continue
    const key = `${kind}:${e.start}`
    if (dismissed.includes(key)) continue
    return { kind, event: e, key, live: e.start <= now, phase: e.start <= now ? 'live' : 'before' }
  }
  // Just over: a box for the homework or follow-ups, while you still remember them.
  const over = timed.filter((e) => e.end <= now && now - e.end < 45 * 60_000).sort((a, b) => b.end - a.end)
  for (const e of over) {
    const kind = kindOf(e)
    if (!kind) continue
    const key = `after:${kind}:${e.start}`
    if (dismissed.includes(key)) continue
    return { kind, event: e, key, live: false, phase: 'after' }
  }
  return null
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
 * The sizes cards are drawn at, on a row of four quarters: a half card with no partner on its row (a full card, a
 * section or the end comes next) fills the row, so the page never shows a half card beside an empty gap. Small widgets
 * (quarters) sit side by side like the Mac's. The saved sizes don't change.
 */
export function shownSizes(cards: { size: CardSize; kind?: CardKind }[]): CardSize[] {
  const units = (s: CardSize) => (s === 'full' ? 4 : s === 'half' ? 2 : 1)
  const out: CardSize[] = []
  let row: number[] = []
  let used = 0
  const close = () => {
    // A row holding one half card and nothing else: it takes the whole row.
    if (row.length === 1 && out[row[0]] === 'half') out[row[0]] = 'full'
    row = []
    used = 0
  }
  cards.forEach((c, i) => {
    const u = c.kind === 'section' ? 4 : units(c.size)
    if (used + u > 4) close()
    out.push(c.kind === 'section' ? 'full' : c.size)
    if (u === 4) {
      close()
      return
    }
    row.push(i)
    used += u
    if (used === 4) close()
  })
  close()
  return out
}

// ---- For you: a few one-tap asks that fit the view and the moment (nothing runs until you tap) ----

export type ForYou = { id: string; label: string; ask: string }
export type ForYouContext = { hour: number; overdue: number; unread: number; next?: { title: string; start: number } | null; now: number }

/** Up to three asks for this view and time of day: a morning brief, getting ready for what's next, what's due. */
export function forYou(view: TodayView, c: ForYouContext): ForYou[] {
  const out: ForYou[] = []
  const add = (id: string, label: string, ask: string) => out.length < 3 && !out.some((x) => x.id === id) && out.push({ id, label, ask })
  const soon = c.next && c.next.start > c.now && c.next.start - c.now < 2 * 3600_000 ? c.next : null
  if (c.hour >= 5 && c.hour < 11) add('brief', 'Daily brief', 'daily brief')
  if (view === 'school') {
    if (soon) add('prep', `Get ready for ${soon.title}`, `Help me get ready for ${soon.title}: what should I review?`)
    add('due', 'What’s due this week?', 'What’s due this week in my reminders and calendar?')
    add('study', 'Study Buddy', 'Start Study Buddy mode')
    add('plan', 'Plan study time', 'Plan my week')
  } else if (view === 'work') {
    if (soon) add('prep', `Prep for ${soon.title}`, `Help me prepare for ${soon.title}`)
    if (c.unread > 0) add('triage', `Sort ${c.unread} unread`, 'Triage my unread mail')
    add('plan', 'Plan my week', 'Plan my week')
  } else if (view === 'personal') {
    add('weekend', 'This weekend', 'What’s on my calendar this weekend?')
    add('weather', 'Weather this week', 'What’s the weather this week?')
  } else {
    if (c.overdue > 0) add('overdue', `${c.overdue} overdue`, 'What’s overdue in my reminders?')
    if (soon) add('prep', `Ready for ${soon.title}?`, `Help me get ready for ${soon.title}`)
    if (c.unread > 0) add('triage', `Sort ${c.unread} unread`, 'Triage my unread mail')
  }
  if (c.hour >= 18) add('tomorrow', 'Tomorrow at a glance', 'What’s on my calendar tomorrow?')
  return out
}
