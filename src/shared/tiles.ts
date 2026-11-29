// The dashboard's Watson widgets: only things that are widgets (live and refreshable), the newest of
// each (weather per city, stock per symbol), at most eight, minus the ones the user removed.
// No history-like cards (lists, files, automations, timers, tables, hand-offs, choices) here.
import type { Block, HistoryTurn, WatsonTile } from './types'

export const TILE_TYPES = ['weather', 'stock', 'calendar', 'reminders', 'clock', 'battery', 'nowPlaying', 'notes', 'mail'] as const
export const MAX_TILES = 8

type TileBlock = Extract<Block, { type: (typeof TILE_TYPES)[number] }>

const isTile = (b: Block): b is TileBlock => (TILE_TYPES as readonly string[]).includes(b.type)

/** One tile per thing: "weather:here" follows the Mac; "weather:lisbon", "stock:AAPL", "calendar". */
export function tileKey(b: Block): string | null {
  if (!isTile(b)) return null
  if (b.type === 'weather') return `weather:${b.data.here ? 'here' : b.data.place.toLowerCase()}`
  if (b.type === 'stock') return `stock:${b.data.symbol.toUpperCase()}`
  return b.type
}

export function pickTiles(turns: HistoryTurn[], hidden: string[] = [], max = MAX_TILES): WatsonTile[] {
  const seen = new Set(hidden)
  const out: WatsonTile[] = []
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
