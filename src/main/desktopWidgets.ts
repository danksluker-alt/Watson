// Desktop widgets (Calendar, Stocks, and third-party iPhone widgets like Canvas Student or a bank)
// as the helper sees them: windows of Notification Center whose name is the widget's kind, e.g.
// "To-do", "Up Next" or "com.apple.stocks::com.apple.stocks.widget:detail". Which app a widget
// belongs to isn't available, so the model recognizes them from the picture (logos, content).

import { DATE_RULES, nowLine } from '../shared/widgetDates.ts'

export type DesktopWidget = { id: number; name: string; width: number; height: number }

/** A readable name for a widget kind: "com.apple.stocks::…" → "Stocks", "" → "Widget". */
export function widgetLabel(name: string): string {
  const n = name.trim()
  if (!n) return 'Widget'
  if (!n.includes('::') && !/^[a-z0-9-]+(\.[a-z0-9-]+){2,}$/i.test(n)) return n
  const bundle = n.split('::')[0]
  const last = bundle.split('.').filter(Boolean).pop() ?? bundle
  const words = last.replace(/[-_]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim()
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Widget'
}

const clip = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t)
const oneLine = (t: string) => t.replace(/\s*\n\s*/g, ' · ').trim()

/**
 * The one widget the user asked about, found by its words (read on the Mac) or its kind, when its words are
 * enough to answer from: then no picture is sent at all (faster, cheaper). Null when it's unclear which one,
 * or it has too few words (a chart, a photo): then the numbered picture goes as before.
 */
export function widgetFromWords(widgets: { name: string; text?: string }[], wanted: string | undefined, now = new Date()): string | null {
  const q = wanted?.trim().toLowerCase()
  if (!q) return null
  const hits = widgets.filter((w) => (w.text ?? '').toLowerCase().includes(q) || widgetLabel(w.name).toLowerCase() === q)
  if (hits.length !== 1) return null
  const words = (hits[0].text ?? '').trim()
  if (words.replace(/\s+/g, '').length < 15) return null
  return [
    `The user's ${wanted} desktop widget (${widgetLabel(hits[0].name)}), its words as read on the Mac, top to bottom:`,
    clip(words, 3000),
    'Answer from these words directly ("Your Robinhood widget shows…"). Numbers are exactly as the widget shows them; if something the user asks isn\'t here, say the widget doesn\'t show it.',
    `${nowLine(now)} ${DATE_RULES}`,
    'Read only: Watson cannot click or change widgets.',
  ].join('\n')
}

/** What the model reads next to the numbered picture. `wanted` is the app the user asked about; `texts` each widget's words. */
export function widgetsText(names: string[], wanted?: string, now = new Date(), texts: string[] = []): string {
  const list = names.map((n, i) => `${i + 1}. ${widgetLabel(n)}${texts[i]?.trim() ? ` (reads: “${clip(oneLine(texts[i]), 300)}”)` : ''}`).join('\n')
  return [
    `Desktop widgets (${names.length}), numbered as in the attached picture:`,
    list,
    NAMES_ARE_KINDS,
    wanted
      ? `The user asked about ${wanted}. Find its widget by its logo or content and answer from it directly ("Your ${wanted} To-do shows…"); never say you couldn't find a widget labelled ${wanted}. If none of these is ${wanted}, say so in a few words.`
      : 'Tell which app each widget belongs to from its logo and content (e.g. Canvas, a bank, a fitness app).',
    `${nowLine(now)} ${DATE_RULES}`,
    'Read only: Watson cannot click or change widgets. Draw items, dates and numbers with show_panel (list, table or stats), each item\'s date written as the widget shows it.',
  ].join('\n')
}

/** What the model reads next to the picture of the one widget the user picked in the dashboard. */
export function widgetText(name: string, now = new Date()): string {
  return [
    `Desktop widget: ${widgetLabel(name)} (the one the user picked; its picture is attached).`,
    NAMES_ARE_KINDS,
    'Tell which app it belongs to from its logo and content, then answer from what it shows.',
    `${nowLine(now)} ${DATE_RULES}`,
    'Read only: Watson cannot click or change widgets. Draw items, dates and numbers with show_panel (list, table or stats), each item\'s date written as the widget shows it.',
  ].join('\n')
}

/** Widget windows are named by kind, never by app: the app is in the picture. */
const NAMES_ARE_KINDS = 'These names are widget kinds ("To-do", "Announcements"), not app names: recognise the app by its logo and content.'

/** The desktop widget the user means by an app or widget name ("Stocks", "Up Next"), if exactly one fits. */
export function findMacWidget<T extends { name: string }>(list: T[], app: string): T | null {
  const q = app.trim().toLowerCase()
  if (!q) return null
  const label = (w: T) => widgetLabel(w.name).toLowerCase()
  const exact = list.filter((w) => label(w) === q)
  if (exact.length === 1) return exact[0]
  const near = list.filter((w) => label(w).includes(q) || q.includes(label(w)) || w.name.toLowerCase().includes(q))
  return near.length === 1 ? near[0] : null
}

type HelperLike = { ready: boolean; request: <T>(cmd: string, args?: Record<string, unknown>, timeoutMs?: number) => Promise<T> }
type RawWidget = DesktopWidget & { image?: string; format?: 'png' | 'jpeg' }

/**
 * Each desktop widget as its own picture: PNG at Retina size for the dashboard's mirrors, or a JPEG
 * for the model. Nothing is logged or saved; without Screen Recording the list comes without pictures.
 */
export async function macWidgets(
  helper: HelperLike,
  opts: { ids?: number[]; format?: 'png' | 'jpeg'; scale?: number; maxSide?: number } = {},
): Promise<{ helper: boolean; allowed: boolean; widgets: (RawWidget & { label: string })[] }> {
  if (!helper.ready) return { helper: false, allowed: false, widgets: [] }
  const r = await helper.request<{ allowed: boolean; widgets: RawWidget[] }>(
    'widgets.images',
    { ids: opts.ids ?? [], format: opts.format ?? 'png', scale: opts.scale ?? 2, maxSide: opts.maxSide ?? 800, quality: 0.8 },
    15_000,
  )
  return { helper: true, allowed: r.allowed, widgets: r.widgets.map((w) => ({ ...w, label: widgetLabel(w.name) })) }
}

/**
 * One widget by id. Window ids change when Notification Center restarts (a pinned mirror outlives
 * that), so a widget with the same name and size stands in for a missing id.
 */
export async function macWidget(helper: HelperLike, id: number, name?: string, size?: { width: number; height: number }) {
  const one = await macWidgets(helper, { ids: [id] })
  const hit = one.widgets.find((w) => w.id === id)
  if (hit || !one.allowed || name === undefined) return { allowed: one.allowed, widget: hit ?? null }
  const list = await helper.request<DesktopWidget[]>('widgets.list', {}, 5000)
  const same = list.filter((w) => w.name === name && (!size || (w.width === size.width && w.height === size.height)))
  if (same.length !== 1) return { allowed: true, widget: null }
  const again = await macWidgets(helper, { ids: [same[0].id] })
  return { allowed: again.allowed, widget: again.widgets[0] ?? null }
}
