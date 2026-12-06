// The one panel's size (the dashboard hanging from the notch or the pill): one width, and a height per page, so a page
// that needs little room (the timer, the teleprompter, the shelf) doesn't sit in a big empty box. Pure (tests/panelSize.test.ts).

export const PANEL_W = 820
/** The tallest page (Today's two rows of square widgets, Conversation, AI agents, the Library). */
export const PANEL_H = 580
/** Never shorter than this (the top bar, a little page, the bottom row). */
export const PANEL_MIN_H = 400

/** The "list" pages share one height, so moving between them the panel stays put. */
const LIST_H = 470

const PAGE_H: Record<string, number> = {
  calendar: LIST_H,
  reminders: LIST_H,
  alerts: LIST_H,
  clipboard: LIST_H,
  shelf: 400,
  timer: 430,
  prompter: 480,
  automations: 470,
  partners: 520,
}

/**
 * One row of Today's square widgets with its gap: the content is PANEL_W minus two 22 pt gutters, four squares with three
 * 10 pt gaps between them, so a square is (776 − 30) / 4 ≈ 187 and a row with its gap ≈ 197.
 */
export const GRID_ROW = Math.round((PANEL_W - 44 - 30) / 4 + 10)

/**
 * How tall the panel is on this page (in points, without a pill's tab band). Today frames its widgets: one row of them
 * (four or fewer) gets a panel one row shorter.
 */
export function pageHeight(tab: string, todayRows = 2): number {
  if (tab === 'today') return todayRows <= 1 ? PANEL_H - GRID_ROW : PANEL_H
  return Math.max(PANEL_MIN_H, Math.min(PANEL_H, PAGE_H[tab] ?? PANEL_H))
}

/** Rows Today's grid needs: its widgets (a wide one counts twice) plus the Add tile while editing, four to a row. */
export const gridRows = (units: number, addTile: boolean) => (units + (addTile ? 1 : 0) <= 4 ? 1 : 2)
