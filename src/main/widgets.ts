// One place that turns a widget kind + parameters into a panel block.
// Used by the brain's tools, by pinned widgets on refresh, and by the Pin button.
import type { Block, MusicApp, StockRange, WidgetKind } from '@shared/types'
import type { Helper } from './helper'
import { getSettings } from './settings'
import { battery } from './tools/battery'
import { getCalendar, getReminders } from './tools/calendar'
import { worldClock } from './tools/clock'
import { nowPlaying } from './tools/music'
import { noteForWidget, recentNotes, searchNotes } from './tools/notes'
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
      // One chosen note (in full), else notes matching words, else the latest ones.
      return { type: 'notes', data: params.note ? await noteForWidget(params.note) : params.query ? await searchNotes(params.query) : await recentNotes(6) }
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

// paramsOf (block → kind + params) lives in shared/tiles.ts so the dashboard layout and tests share it.
export { macWidgetParams, paramsOf } from '@shared/tiles'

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
