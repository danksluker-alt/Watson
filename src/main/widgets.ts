// One place that turns a widget kind + parameters into a panel block.
// Used by the brain's tools, by pinned widgets on refresh, and by the Pin button.
import type { Block, MusicApp, StockRange, WidgetKind } from '@shared/types'
import type { Helper } from './helper'
import { getSettings } from './settings'
import { battery } from './tools/battery'
import { getCalendar, getReminders } from './tools/calendar'
import { worldClock } from './tools/clock'
import { nowPlaying } from './tools/music'
import { recentNotes, searchNotes } from './tools/notes'
import { searchMail, unreadMail } from './tools/mail'
import { getStock } from './tools/stocks'
import { getWeather } from './tools/weather'
import { weatherHere } from './location'
import { timers } from './timers'
import { macWidget } from './desktopWidgets'

export type WidgetParams = Record<string, string>

export async function buildWidget(helper: Helper, kind: WidgetKind, params: WidgetParams): Promise<Block | null> {
  const settings = getSettings()
  switch (kind) {
    case 'weather':
      // No city: wherever the Mac is (a pinned "here" widget follows it).
      return { type: 'weather', data: params.location ? await getWeather(params.location, settings.units) : (await weatherHere(settings.units)).data }
    case 'stock':
      return { type: 'stock', data: await getStock(params.symbol || 'AAPL', (params.range as StockRange) || '1D') }
    case 'calendar':
      return { type: 'calendar', data: await getCalendar(helper, params.range || 'today') }
    case 'reminders':
      return { type: 'reminders', data: await getReminders(helper, params.list || undefined) }
    case 'notes':
      return { type: 'notes', data: params.query ? await searchNotes(params.query) : await recentNotes(6) }
    case 'mail':
      return { type: 'mail', data: params.query ? await searchMail(params.query) : await unreadMail() }
    case 'clock':
      return { type: 'clock', data: await worldClock((params.cities || '').split(',').map((c) => c.trim()).filter(Boolean)) }
    case 'battery':
      return { type: 'battery', data: await battery() }
    case 'nowPlaying': {
      const np = await nowPlaying((params.app as MusicApp) || settings.musicApp)
      return np ? { type: 'nowPlaying', data: np } : null
    }
    case 'timers':
      return { type: 'timers', data: { items: timers.list() } }
    case 'macWidget': {
      // A desktop widget's live mirror (a picture held in memory only).
      const r = await macWidget(helper, Number(params.id), params.name, params.w ? { width: Number(params.w), height: Number(params.h) } : undefined)
      if (r.widget?.image && r.widget.id !== Number(params.id)) params.id = String(r.widget.id)
      return r.widget?.image ? { type: 'macWidget', data: r.widget } : null
    }
  }
}

/** The parameters that rebuild a block later (for pinning it to the screen). */
export function paramsOf(block: Block): { kind: WidgetKind; params: WidgetParams } | null {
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

export const macWidgetParams = (w: { id: number; name: string; width: number; height: number }): WidgetParams => ({ id: String(w.id), name: w.name, w: String(w.width), h: String(w.height) })

/** How often a pinned widget refreshes, in seconds. */
export const REFRESH: Record<WidgetKind, number> = {
  weather: 900,
  stock: 120,
  calendar: 300,
  reminders: 300,
  notes: 600,
  mail: 300,
  clock: 3600,
  battery: 120,
  nowPlaying: 5,
  timers: 5,
  macWidget: 90,
}
