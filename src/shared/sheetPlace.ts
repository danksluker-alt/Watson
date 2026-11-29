// Where the side sheet's window goes: docked on a display's right edge (full height) or floating
// where the user dragged it. Pure, so it can be unit-tested.

export type Rect = { x: number; y: number; width: number; height: number }
/** A floating sheet's top-left corner, as fractions of the display's work area. */
export type Place = { fx: number; fy: number }

/** The window: the 420 px card plus room for its shadow (the renderer adds the margins). */
export const SHEET_WINDOW_W = 452
/** Dropped with the card's right edge this close to the screen's right edge, it docks. */
export const DOCK_SNAP_PX = 40
/** The card sits this far inside its window (matches .sheet's right inset). */
const CARD_INSET = 10

export function dockedBounds(wa: Rect): Rect {
  return { x: wa.x + wa.width - SHEET_WINDOW_W, y: wa.y, width: SHEET_WINDOW_W, height: wa.height }
}

/** A floating sheet: shorter than the screen, kept fully on it. Without a place, centred on the right half. */
export function floatingBounds(wa: Rect, place: Place | undefined): Rect {
  const height = Math.round(Math.min(wa.height, Math.max(420, Math.min(780, wa.height * 0.82))))
  const width = SHEET_WINDOW_W
  const x = place ? wa.x + place.fx * wa.width : wa.x + wa.width * 0.62 - width / 2
  const y = place ? wa.y + place.fy * wa.height : wa.y + (wa.height - height) / 2
  return {
    x: Math.round(Math.max(wa.x, Math.min(x, wa.x + wa.width - width))),
    y: Math.round(Math.max(wa.y, Math.min(y, wa.y + wa.height - height))),
    width,
    height,
  }
}

/** Whether a window dropped at `b` should dock: its card's right edge within DOCK_SNAP_PX of the screen's right edge (or past it). */
export function dropDocks(b: Rect, wa: Rect): boolean {
  const cardRight = b.x + b.width - CARD_INSET
  return cardRight >= wa.x + wa.width - DOCK_SNAP_PX
}
