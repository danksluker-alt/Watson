// The dashboard's Watson widgets: the saved layout (settings.dashboardWidgets) and its live data.
// Data comes from buildWidget and is cached per kind + parameters for as long as a pinned widget
// would keep it (REFRESH), so the dashboard, the gallery's previews and a re-open share one fetch.
import type { Block, DashKind, DashTile, DashWidget, HistoryTurn, TileSize, WebClipData } from '@shared/types'
import { addWidget, fitSize, matchWidgets, normalizeLayout, removeWidget, resizeWidget, seedLayout, widgetKey } from '@shared/tiles'
import { cityFromTimeZone } from '@shared/place'
import type { Helper } from './helper'
import { getSettings, updateSettings } from './settings'
import { buildWidget, REFRESH } from './widgets'

const LIMIT_MS = 8000

/** The dashboard asks for a week of events (small tiles still show what's left today). */
const liveParams = (kind: DashKind, params: Record<string, string>) => (kind === 'calendar' && !params.range ? { ...params, range: 'week' } : params)

export class Dashboard {
  private cache = new Map<string, { at: number; block: Block }>()
  /** Website widgets' pictures (webclips.ts), set once it exists. */
  web: ((w: DashWidget, force?: boolean) => Promise<WebClipData>) | null = null

  constructor(
    private helper: Helper,
    private turns: () => HistoryTurn[],
  ) {}

  /** The layout; the first read seeds it from what the section used to show (or the defaults). */
  layout(): DashWidget[] {
    const s = getSettings()
    if (Array.isArray(s.dashboardWidgets)) return normalizeLayout(s.dashboardWidgets)
    const seeded = seedLayout(this.turns(), s.hiddenTiles, cityFromTimeZone())
    updateSettings({ dashboardWidgets: seeded })
    console.log(`[watson] dashboard layout seeded with ${seeded.length} widgets`)
    return seeded
  }

  save(layout: unknown): DashWidget[] {
    const l = normalizeLayout(layout)
    updateSettings({ dashboardWidgets: l })
    return l
  }

  /** Drops what's cached for a kind (a note just changed: its tiles read it again). */
  forget(kind: DashKind): void {
    for (const k of [...this.cache.keys()]) if (k.startsWith(`${kind}:`)) this.cache.delete(k)
  }

  /** Live data for one kind + parameters, from the cache while it's fresh. Null if there is none. */
  async block(kind: DashKind, params: Record<string, string>): Promise<Block | null> {
    if (kind === 'web') return null // a website widget's picture belongs to the widget (tileBlock)
    const p = liveParams(kind, params)
    const id = `${kind}:${JSON.stringify(p)}`
    const hit = this.cache.get(id)
    if (hit && Date.now() - hit.at < REFRESH[kind] * 1000) return hit.block
    try {
      const block = await Promise.race([buildWidget(this.helper, kind, { ...p }), new Promise<null>((r) => setTimeout(() => r(null), LIMIT_MS))])
      if (!block) return hit?.block ?? null
      this.cache.set(id, { at: Date.now(), block })
      if (this.cache.size > 80) this.cache.delete(this.cache.keys().next().value!)
      return block
    } catch {
      return hit?.block ?? null
    }
  }

  /**
   * Every tile with its data. A slow one (a website widget's picture) never holds up the rest: after
   * `waitMs` it comes back empty, and `onLate` fires once it's ready so the page can load it then.
   */
  async tiles(layout = this.layout(), waitMs = LIMIT_MS, onLate?: () => void): Promise<DashTile[]> {
    return Promise.all(
      layout.map(async (widget) => {
        const data = this.tileBlock(widget).catch(() => null)
        let late = false
        const block = await Promise.race([data, new Promise<null>((r) => setTimeout(() => ((late = true), r(null)), waitMs))])
        if (late && onLate) void data.then((b) => b && onLate())
        return { widget, block }
      }),
    )
  }

  async tileBlock(w: DashWidget, force = false): Promise<Block | null> {
    if (w.kind !== 'web') return this.block(w.kind, w.params)
    return this.web ? { type: 'webClip', data: await this.web(w, force) } : null
  }

  /** Changes one widget's parameters (a website widget's page and area). */
  setParams(id: string, params: Record<string, string>) {
    this.save(this.layout().map((w) => (w.id === id ? { ...w, params } : w)))
  }

  /**
   * Adds a widget (Watson's tool). A city or symbol is checked first and saved as the data names it
   * ("tokyo" → "Tokyo", "tsla" → "TSLA"). The same widget twice is not added again (a new size is applied).
   */
  async add(kind: DashKind, params: Record<string, string>, size?: TileSize): Promise<{ widget: DashWidget; added: boolean }> {
    const clean = { ...params }
    if (kind === 'weather' && clean.location) {
      const b = await this.block(kind, clean)
      if (b?.type !== 'weather') throw new Error(`I couldn't find a place called ${clean.location}.`)
      clean.location = b.data.place
    }
    if (kind === 'stock') {
      const b = await this.block(kind, { symbol: (clean.symbol || 'AAPL').toUpperCase() })
      if (b?.type !== 'stock') throw new Error(`I couldn't find the stock ${clean.symbol}.`)
      clean.symbol = b.data.symbol
      delete clean.range
    }
    let layout = this.layout()
    const same = layout.find((w) => widgetKey(w) === widgetKey({ kind, params: clean }) && (kind !== 'clock' || (w.params.cities ?? '') === (clean.cities ?? '')))
    if (same) {
      if (size && fitSize(kind, size) !== same.size) layout = this.save(resizeWidget(layout, same.id, size))
      return { widget: layout.find((w) => w.id === same.id)!, added: false }
    }
    layout = this.save(addWidget(layout, { kind, params: clean, size: size ?? 'small' }))
    return { widget: layout[layout.length - 1], added: true }
  }

  /** Removes the widgets of a kind (one city or symbol when given). Returns how many went. */
  remove(kind: DashKind, params: Record<string, string>): number {
    const layout = this.layout()
    const gone = matchWidgets(layout, kind, params)
    if (gone.length) this.save(gone.reduce((l, w) => removeWidget(l, w.id), layout))
    return gone.length
  }
}
