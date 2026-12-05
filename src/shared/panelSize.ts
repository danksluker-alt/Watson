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

/** How tall the panel is on this page (in points, without a pill's tab band). */
export function pageHeight(tab: string): number {
  return Math.max(PANEL_MIN_H, Math.min(PANEL_H, PAGE_H[tab] ?? PANEL_H))
}
