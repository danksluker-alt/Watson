// The dashboard's Watson widgets: a layout the user arranges like the Mac's own widgets (a gallery
// to add from, sizes, reordering), saved in settings.dashboardWidgets. Each entry is a widget kind
// plus the parameters that rebuild it (paramsOf ↔ buildWidget in main/widgets.ts).
// Pure helpers only (no imports at runtime): the main process, the renderer and the tests share them.
import type { Block, DashKind, DashWidget, HistoryTurn, TileSize, WidgetKind } from './types'

export const TILE_TYPES = ['weather', 'stock', 'calendar', 'reminders', 'clock', 'battery', 'nowPlaying', 'notes', 'mail'] as const
export const MAX_TILES = 8
export const MAX_LAYOUT = 24

/** What can go on the dashboard, in gallery order: its name, the sizes it has and the one thing it asks for. */
export const DASH_KINDS: { kind: DashKind; name: string; sizes: TileSize[]; param?: 'location' | 'symbol' | 'cities' | 'url' }[] = [
  { kind: 'weather', name: 'Weather', sizes: ['small', 'medium', 'large'], param: 'location' },
  { kind: 'calendar', name: 'Calendar', sizes: ['small', 'medium', 'large'] },
  { kind: 'reminders', name: 'Reminders', sizes: ['small', 'medium', 'large'] },
  { kind: 'stock', name: 'Stocks', sizes: ['small', 'medium', 'large'], param: 'symbol' },
  { kind: 'clock', name: 'World Clock', sizes: ['small', 'medium'], param: 'cities' },
  { kind: 'battery', name: 'Battery', sizes: ['small', 'medium'] },
  { kind: 'nowPlaying', name: 'Now Playing', sizes: ['small', 'medium'] },
  { kind: 'notes', name: 'Notes', sizes: ['small', 'medium', 'large'] },
  { kind: 'mail', name: 'Mail', sizes: ['small', 'medium', 'large'] },
  { kind: 'timers', name: 'Timers', sizes: ['small', 'medium'] },
  // A website area (shared/webclips.ts): its own group in the gallery.
  { kind: 'web', name: 'Website', sizes: ['small', 'medium', 'large'], param: 'url' },
]

export const kindInfo = (kind: DashKind) => DASH_KINDS.find((k) => k.kind === kind)!
export const isDashKind = (k: unknown): k is DashKind => DASH_KINDS.some((x) => x.kind === k)

/** Grid cells: small 1×1, medium 2×1, large 2×2 (like the desktop's). */
export const SPAN: Record<TileSize, { cols: number; rows: number }> = { small: { cols: 1, rows: 1 }, medium: { cols: 2, rows: 1 }, large: { cols: 2, rows: 2 } }

type TileBlock = Extract<Block, { type: (typeof TILE_TYPES)[number] }>

const isTile = (b: Block): b is TileBlock => (TILE_TYPES as readonly string[]).includes(b.type)

/** One tile per thing: "weather:here" follows the Mac; "weather:lisbon", "stock:AAPL", "calendar". */
export function tileKey(b: Block): string | null {
  if (!isTile(b)) return null
  if (b.type === 'weather') return `weather:${b.data.here ? 'here' : b.data.place.toLowerCase()}`
  if (b.type === 'stock') return `stock:${b.data.symbol.toUpperCase()}`
  return b.type
}

/** The same key for a layout entry. */
export function widgetKey(w: Pick<DashWidget, 'kind' | 'params'>): string {
  if (w.kind === 'weather') return `weather:${w.params.location?.trim().toLowerCase() || 'here'}`
  if (w.kind === 'stock') return `stock:${(w.params.symbol || 'AAPL').toUpperCase()}`
  if (w.kind === 'web') return `web:${w.params.url ?? ''}`
  return w.kind
}

/** The newest tile-worthy block of each thing in the history (how the section used to fill itself). */
export function pickTiles(turns: HistoryTurn[], hidden: string[] = [], max = MAX_TILES): { key: string; block: Block }[] {
  const seen = new Set(hidden)
  const out: { key: string; block: Block }[] = []
  for (let i = turns.length - 1; i >= 0 && out.length < max; i--) {
    for (const b of turns[i].blocks ?? []) {
      const key = tileKey(b)
      if (!key || seen.has(key)) continue
      seen.add(key)
      out.push({ key, block: b })
      if (out.length >= max) break
    }
  }
  return out
}

/** The parameters that rebuild a block later (pinning it, a dashboard tile). */
export function paramsOf(block: Block): { kind: WidgetKind; params: Record<string, string> } | null {
  switch (block.type) {
    case 'weather':
      return { kind: 'weather', params: block.data.here ? {} : { location: block.data.place } }
    case 'stock':
      return { kind: 'stock', params: { symbol: block.data.symbol, range: block.data.range } }
    case 'calendar':
      return { kind: 'calendar', params: { range: block.data.range === 'tomorrow' ? 'today' : block.data.range } }
    case 'reminders':
      return { kind: 'reminders', params: block.data.list ? { list: block.data.list } : {} }
    case 'notes':
      return { kind: 'notes', params: block.data.query ? { query: block.data.query } : {} }
    case 'mail':
      return { kind: 'mail', params: block.data.query ? { query: block.data.query } : {} }
    case 'clock':
      return { kind: 'clock', params: { cities: block.data.cities.filter((c) => c.name !== 'Local').map((c) => c.name).join(',') } }
    case 'battery':
      return { kind: 'battery', params: {} }
    case 'nowPlaying':
      return { kind: 'nowPlaying', params: { app: block.data.app } }
    case 'timers':
      return { kind: 'timers', params: {} }
    case 'macWidget':
      return { kind: 'macWidget', params: macWidgetParams(block.data) }
    default:
      return null
  }
}

export const macWidgetParams = (w: { id: number; name: string; width: number; height: number }): Record<string, string> => ({ id: String(w.id), name: w.name, w: String(w.width), h: String(w.height) })

let seq = 0
export const newWidgetId = () => `d${Date.now().toString(36)}${(++seq).toString(36)}`

const entry = (kind: DashKind, params: Record<string, string> = {}, size: TileSize = 'small', id = newWidgetId()): DashWidget => ({ id, kind, params, size })

/** A new install: weather where the Mac is, today, reminders, a world clock and the battery. */
export function defaultLayout(): DashWidget[] {
  return [entry('weather', {}, 'medium'), entry('calendar'), entry('reminders'), entry('clock', { cities: 'London,Tokyo' }), entry('battery')]
}

/**
 * The first time the layout is read: what the section used to show (newest of each, minus removed
 * ones), or the defaults. A weather tile for the time-zone guess ("Denver" for Utah, from the old
 * Home city default) or for the city the Mac is in goes when there is a "here" one: it was never asked for.
 */
export function seedLayout(turns: HistoryTurn[], hidden: string[], tzGuess: string): DashWidget[] {
  const picks = pickTiles(turns, hidden)
  if (!picks.length) return defaultLayout()
  const here = picks.find((t) => t.key === 'weather:here')
  const drop = new Set<string>()
  if (here) {
    drop.add(`weather:${tzGuess.trim().toLowerCase()}`)
    if (here.block.type === 'weather') drop.add(`weather:${here.block.data.place.trim().toLowerCase()}`)
  }
  const out: DashWidget[] = []
  for (const t of picks) {
    if (drop.has(t.key)) continue
    const p = paramsOf(t.block)
    if (!p || !isDashKind(p.kind)) continue
    out.push(entry(p.kind, p.params))
  }
  return out.length ? out : defaultLayout()
}

/** A saved (or sent) layout, checked: known kinds, string parameters, a size the kind has, unique ids. */
export function normalizeLayout(raw: unknown): DashWidget[] {
  if (!Array.isArray(raw)) return []
  const ids = new Set<string>()
  const out: DashWidget[] = []
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue
    const w = r as Partial<DashWidget>
    if (!isDashKind(w.kind)) continue
    const params: Record<string, string> = {}
    for (const [k, v] of Object.entries(w.params ?? {})) if (typeof v === 'string' && v.trim()) params[k] = v.trim().slice(0, k === 'url' ? 2048 : 120) // a page after sign-in often has a long address
    let id = typeof w.id === 'string' && w.id ? w.id.slice(0, 40) : newWidgetId()
    if (ids.has(id)) id = newWidgetId()
    ids.add(id)
    out.push({ id, kind: w.kind, params, size: fitSize(w.kind, w.size) })
    if (out.length >= MAX_LAYOUT) break
  }
  return out
}

/** The asked size if the kind has it, else the nearest smaller one. */
export function fitSize(kind: DashKind, size: unknown): TileSize {
  const sizes = kindInfo(kind).sizes
  if (sizes.includes(size as TileSize)) return size as TileSize
  return size === 'large' && sizes.includes('medium') ? 'medium' : 'small'
}

// ---- Layout edits (the dashboard's edit mode and the brain's tool both use these) ----

export function addWidget(layout: DashWidget[], w: Omit<DashWidget, 'id'> & { id?: string }, at = layout.length): DashWidget[] {
  if (layout.length >= MAX_LAYOUT) return layout
  const next = entry(w.kind, w.params, fitSize(w.kind, w.size), w.id ?? newWidgetId())
  const out = layout.slice()
  out.splice(Math.max(0, Math.min(at, out.length)), 0, next)
  return out
}

export const removeWidget = (layout: DashWidget[], id: string): DashWidget[] => layout.filter((w) => w.id !== id)

/** Moves one widget to a position (its index after the move). */
export function moveWidget(layout: DashWidget[], id: string, to: number): DashWidget[] {
  const from = layout.findIndex((w) => w.id === id)
  if (from < 0) return layout
  const out = layout.slice()
  const [w] = out.splice(from, 1)
  out.splice(Math.max(0, Math.min(to, out.length)), 0, w)
  return out
}

export const resizeWidget = (layout: DashWidget[], id: string, size: TileSize): DashWidget[] => layout.map((w) => (w.id === id ? { ...w, size: fitSize(w.kind, size) } : w))

export const editWidget = (layout: DashWidget[], id: string, params: Record<string, string>): DashWidget[] => layout.map((w) => (w.id === id ? { ...w, params } : w))

/** Widgets of a kind, narrowed to one city or symbol when given ("remove the Tokyo weather"). */
export function matchWidgets(layout: DashWidget[], kind: DashKind, params: Record<string, string> = {}): DashWidget[] {
  const of = layout.filter((w) => w.kind === kind)
  if (kind === 'weather' && params.location) return of.filter((w) => widgetKey(w) === widgetKey({ kind, params }) || (w.params.location ?? '').toLowerCase().startsWith(params.location.toLowerCase()))
  if (kind === 'stock' && params.symbol) return of.filter((w) => widgetKey(w) === widgetKey({ kind, params }))
  return of
}
