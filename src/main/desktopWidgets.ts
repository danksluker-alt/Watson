// Desktop widgets (Calendar, Stocks, and third-party iPhone widgets like Canvas Student or a bank)
// as the helper sees them: windows of Notification Center whose name is the widget's kind, e.g.
// "To-do", "Up Next" or "com.apple.stocks::com.apple.stocks.widget:detail". Which app a widget
// belongs to isn't available, so the model recognizes them from the picture (logos, content).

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

/** What the model reads next to the numbered picture. `wanted` is the app the user asked about. */
export function widgetsText(names: string[], wanted?: string): string {
  const list = names.map((n, i) => `${i + 1}. ${widgetLabel(n)}`).join('\n')
  return [
    `Desktop widgets (${names.length}), numbered as in the attached picture:`,
    list,
    wanted
      ? `The user asked about ${wanted}. Find its widget by its logo, name or content; if none of these is ${wanted}, say so.`
      : 'Tell which app each widget belongs to from its logo and content (e.g. Canvas, a bank, a fitness app).',
    'Read only: Watson cannot click or change widgets. Draw items, dates and numbers with show_panel (list, table or stats).',
  ].join('\n')
}
