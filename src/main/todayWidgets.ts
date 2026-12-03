// Watson putting widgets on Today by voice ("add the Tokyo weather to my dashboard", "remove the clock widget"): Today
// is where widgets live, so the brain's dashboard tool edits the view on screen (the Focus's, else the one picked).
// Pure rules in src/shared/today.ts; this file only reads and writes settings `today`.
import { activeView, addCard, addWidget, cleanToday, type TodayPrefs, type WidgetLook } from '@shared/today'
import { widgetKey } from '@shared/tiles'
import type { DashKind, TileSize } from '@shared/types'
import { getSettings, updateSettings } from './settings'

const LOOK: Record<TileSize, WidgetLook> = { small: 'small', medium: 'medium', large: 'large' }

function prefs(): TodayPrefs {
  return cleanToday(getSettings().today)
}

function write(p: TodayPrefs) {
  updateSettings({ today: p, todayRev: (getSettings().todayRev ?? 0) + 1 })
}

const same = (a: { kind: string; params: Record<string, string> }, kind: DashKind, params: Record<string, string>) =>
  a.kind === kind && widgetKey({ kind: a.kind as DashKind, params: a.params }) === widgetKey({ kind, params })

/** Adds a widget to the view on screen (once: the same city or symbol already there is left as it is). */
export function addTodayWidget(kind: DashKind, params: Record<string, string>, size: TileSize | undefined, focus: string | null): { added: boolean; view: string } {
  const p = prefs()
  const { view } = activeView(p, focus)
  const name = p.views.find((v) => v.id === view)?.name ?? 'Today'
  if ((p.layouts[view] ?? []).some((c) => c.kind === 'widget' && c.widget && same(c.widget, kind, params))) return { added: false, view: name }
  write(addWidget(p, view, kind, params, undefined, size ? LOOK[size] : 'small'))
  return { added: true, view: name }
}

/** Takes a kind's widgets (narrowed to a city or symbol when given) off every view. Returns how many went. */
export function removeTodayWidgets(kind: DashKind, params: Record<string, string>): number {
  const p = prefs()
  let n = 0
  const layouts = Object.fromEntries(
    Object.entries(p.layouts).map(([v, cards]) => [
      v,
      cards.filter((c) => {
        const hit = c.kind === 'widget' && c.widget?.kind === kind && (params.location || params.symbol ? same(c.widget, kind, params) || (c.widget.params.location ?? '').toLowerCase().startsWith((params.location ?? '\u0000').toLowerCase()) : true)
        if (hit) n++
        return !hit
      }),
    ]),
  )
  if (n) write({ ...p, layouts })
  return n
}

/** A website widget saved by voice (its area in the dashboard store) also gets a card on the view on screen. */
export function addTodayClip(clip: { id: string; params: Record<string, string> }, focus: string | null): void {
  const p = prefs()
  const { view } = activeView(p, focus)
  if (Object.values(p.layouts).some((cards) => cards.some((c) => c.widget?.params.clip === clip.id))) return
  write(addWidget(p, view, 'web', { clip: clip.id, url: clip.params.url ?? '', name: clip.params.name ?? '', preset: clip.params.preset ?? '' }))
}

/** The Desktop widgets card on the view on screen (added when it isn't there). */
export function ensureMacCard(focus: string | null): void {
  const p = prefs()
  const { view } = activeView(p, focus)
  if ((p.layouts[view] ?? []).some((c) => c.kind === 'mac')) return
  write(addCard(p, view, 'mac'))
}
