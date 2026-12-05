// Today's widget grid (the panel's Home): up to 8 widgets on a 4-column grid of two rows. A widget is a square (one
// column) or a wide rectangle (two columns); together they take at most 8 squares. Pure rules, unit-tested
// (tests/homeGrid.test.ts): what's in the catalog, the default, cleaning a saved grid, add / remove / resize / move.

export const HOME_WIDGETS = {
  music: { name: 'Now playing', spans: [1, 2] },
  ai: { name: 'AI work', spans: [1, 2] },
  weather: { name: 'Weather', spans: [1, 2] },
  clock: { name: 'Clock', spans: [1, 2] },
  agenda: { name: 'Up next', spans: [1, 2] },
  reminders: { name: 'Reminders', spans: [1, 2] },
  focus: { name: 'Focus', spans: [1] },
  shelf: { name: 'Shelf', spans: [1, 2] },
  clipboard: { name: 'Clipboard', spans: [1, 2] },
  alerts: { name: 'Notifications', spans: [1, 2] },
  news: { name: 'News', spans: [1, 2] },
} as const satisfies Record<string, { name: string; spans: readonly (1 | 2)[] }>

export type HomeWidget = keyof typeof HOME_WIDGETS
/**
 * A grid widget: one of Watson's own (`id` from HOME_WIDGETS), or any widget from the full gallery (stocks, notes, mail,
 * a website, a desktop widget…): `id` "w:<something>" with its `widget` (kind + its settings, as the old Widgets page had).
 */
export type GridItem = { id: HomeWidget | `w:${string}`; span: 1 | 2; widget?: { kind: string; params: Record<string, string> } }

export const isGallery = (g: GridItem): g is GridItem & { id: `w:${string}`; widget: { kind: string; params: Record<string, string> } } => g.id.startsWith('w:') && Boolean(g.widget)

/** Two rows of four squares. */
export const GRID_UNITS = 8
export const GRID_COLS = 4

/**
 * The default for most people: what's playing, your AIs, the weather and the day on top; a wide look at what's next,
 * what's due and the top headline below. Exactly two full rows.
 */
export const DEFAULT_GRID: GridItem[] = [
  { id: 'music', span: 1 },
  { id: 'ai', span: 1 },
  { id: 'weather', span: 1 },
  { id: 'clock', span: 1 },
  { id: 'agenda', span: 2 },
  { id: 'reminders', span: 1 },
  { id: 'news', span: 1 },
]

export const unitsOf = (grid: GridItem[]) => grid.reduce((n, g) => n + g.span, 0)

const isWidget = (x: unknown): x is HomeWidget => typeof x === 'string' && x in HOME_WIDGETS

/**
 * A saved grid made safe: known widgets once each, spans each widget allows, never more than 8 squares. Nothing saved =
 * the default (an old toolbox card order keeps its first four in that order).
 */
export function cleanGrid(saved: unknown, legacyOrder?: unknown): GridItem[] {
  if (!Array.isArray(saved)) {
    const order = Array.isArray(legacyOrder) ? legacyOrder.filter(isWidget) : []
    if (!order.length) return DEFAULT_GRID.map((g) => ({ ...g }))
    const top = DEFAULT_GRID.slice(0, 4).map((g) => g.id as HomeWidget)
    const first = [...order.filter((id) => top.includes(id)), ...top.filter((id) => !order.includes(id))]
    return [...first.map((id) => ({ id, span: 1 as const })), ...DEFAULT_GRID.slice(4).map((g) => ({ ...g }))]
  }
  const out: GridItem[] = []
  for (const x of saved) {
    const id = (x as { id?: unknown })?.id
    // A gallery widget: kept with its kind and settings (strings only), a square or wide.
    const w = (x as { widget?: { kind?: unknown; params?: unknown } }).widget
    if (typeof id === 'string' && id.startsWith('w:') && id.length <= 40 && w && typeof w.kind === 'string' && !out.some((g) => g.id === id)) {
      const span = (x as { span?: unknown }).span === 2 ? 2 : 1
      if (unitsOf(out) + span > GRID_UNITS) continue
      const params = Object.fromEntries(Object.entries(w.params && typeof w.params === 'object' ? (w.params as Record<string, unknown>) : {}).filter(([, v]) => typeof v === 'string').map(([k, v]) => [k, (v as string).slice(0, 400)]))
      out.push({ id: id as `w:${string}`, span, widget: { kind: w.kind.slice(0, 40), params } })
      continue
    }
    if (!isWidget(id) || out.some((g) => g.id === id)) continue
    const want = (x as { span?: unknown }).span === 2 ? 2 : 1
    const span = (HOME_WIDGETS[id].spans as readonly number[]).includes(want) ? want : 1
    if (unitsOf(out) + span > GRID_UNITS) continue
    out.push({ id, span: span as 1 | 2 })
  }
  return out
}

/** Widgets not on the grid yet that would fit (as a square at least). */
export function addable(grid: GridItem[]): HomeWidget[] {
  if (unitsOf(grid) >= GRID_UNITS) return []
  return (Object.keys(HOME_WIDGETS) as HomeWidget[]).filter((id) => !grid.some((g) => g.id === id))
}

/** Adds a widget at the end: wide when it likes to be and there's room, else a square; refused when full or already there. */
export function addWidget(grid: GridItem[], id: HomeWidget, span?: 1 | 2): GridItem[] {
  if (grid.some((g) => g.id === id)) return grid
  const free = GRID_UNITS - unitsOf(grid)
  if (free < 1) return grid
  const allowed = HOME_WIDGETS[id].spans as readonly number[]
  const want = span ?? 1
  const s = want === 2 && allowed.includes(2) && free >= 2 ? 2 : 1
  return [...grid, { id, span: s }]
}

export const removeWidget = (grid: GridItem[], id: GridItem['id']): GridItem[] => grid.filter((g) => g.id !== id)

/** Square ↔ wide, when the widget allows it and the grid has room for wide. */
const widens = (id: GridItem['id']) => id.startsWith('w:') || (HOME_WIDGETS[id as HomeWidget].spans as readonly number[]).includes(2)

export function resizeWidget(grid: GridItem[], id: GridItem['id']): GridItem[] {
  const g = grid.find((x) => x.id === id)
  if (!g) return grid
  const next: 1 | 2 = g.span === 2 ? 1 : 2
  if (next === 2 && (!widens(id) || unitsOf(grid) + 1 > GRID_UNITS)) return grid
  return grid.map((x) => (x.id === id ? { ...x, span: next } : x))
}

export const canWiden = (grid: GridItem[], id: GridItem['id']) => {
  const g = grid.find((x) => x.id === id)
  return Boolean(g && (g.span === 2 || (widens(id) && unitsOf(grid) < GRID_UNITS)))
}

/** Adds a widget from the full gallery (its kind and settings); wide when asked and there's room. */
export function addGalleryWidget(grid: GridItem[], widget: { kind: string; params: Record<string, string> }, span: 1 | 2, id: `w:${string}`): GridItem[] {
  const free = GRID_UNITS - unitsOf(grid)
  if (free < 1) return grid
  return [...grid, { id, span: span === 2 && free >= 2 ? 2 : 1, widget }]
}

/** `id` taken out and put at position `to`. */
export function moveWidget(grid: GridItem[], id: GridItem['id'], to: number): GridItem[] {
  const g = grid.find((x) => x.id === id)
  if (!g) return grid
  const rest = grid.filter((x) => x.id !== id)
  rest.splice(Math.max(0, Math.min(to, rest.length)), 0, g)
  return rest
}

/** The card nearest a point (card centres in grid order): where a dragged card lands. */
export function nearestCard(centres: { x: number; y: number }[], p: { x: number; y: number }): number {
  let best = 0
  let bestD = Infinity
  centres.forEach((c, i) => {
    const d = (c.x - p.x) ** 2 + (c.y - p.y) ** 2
    if (d < bestD) {
      bestD = d
      best = i
    }
  })
  return best
}
