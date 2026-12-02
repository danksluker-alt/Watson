// How wide the notch-style island is. On a Mac with a camera housing (MacBook Pro 14"/16", MacBook Air 13"/15") the
// island is the notch itself grown sideways: as tall as the housing, with a wing on each side (`NOTCH_WING`) that
// holds Watson's marks (orb left, face right), a song, a timer or an AI's logo. Nothing ever sits under the camera.
// Without a housing (older Macs, external displays) it keeps its own compact size. Pure, unit-tested.

/** The compact sizes for a screen without a camera housing. */
export const NOTCH_REST = 124
export const NOTCH_HOVER = 136
export const NOTCH_PEEK = 252
/** One wing beside a camera housing: 6 pt to the corner, a 28 pt slot, 10 pt clear of the camera. */
export const NOTCH_WING = 44
/** A peek's wing (a logo and a time or bars) beside the housing. */
export const NOTCH_PEEK_WING = 76

export function notchWidths(housing = 0): { rest: number; hover: number; peek: number; min: number } {
  if (!housing || housing < 60 || housing > 400) return { rest: NOTCH_REST, hover: NOTCH_HOVER, peek: NOTCH_PEEK, min: 0 }
  const rest = Math.round(housing + 2 * NOTCH_WING)
  return { rest, hover: rest + 12, peek: Math.round(housing + 2 * NOTCH_PEEK_WING), min: rest }
}
