// How wide the notch-style island is. On a Mac with a camera housing (MacBook Pro 14"/16", MacBook Air 13"/15") the
// island is the notch itself grown sideways: as tall as the housing, with a wing on each side (`NOTCH_WING`) that
// holds Watson's marks (orb left, face right), a song, a timer or an AI's logo. Nothing ever sits under the camera.
// Without a housing (older Macs, external displays) it keeps its own compact size. Pure, unit-tested.

/** The compact sizes for a screen without a camera housing: about as wide as a camera notch, so it reads as part of the
 *  menu bar. */
export const NOTCH_REST = 150
export const NOTCH_HOVER = 162
export const NOTCH_PEEK = 260
/** Depth of a notch without a camera housing when the menu bar's height isn't known. */
export const NOTCH_DEPTH = 32
/** One wing beside a 32 pt camera housing: 6 pt to the corner, a 28 pt slot, 10 pt clear of the camera. Scales with
 *  the housing's depth (`notchWing`), so a taller notch gets proportionally wider wings. */
export const NOTCH_WING = 44
/** A peek's wing (a logo and a time or bars) beside a 32 pt housing. */
export const NOTCH_PEEK_WING = 76

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
/** A usable depth (the camera housing's or the menu bar's height), else undefined. */
const depthOf = (d?: number) => (d && d >= 18 && d <= 48 ? d : undefined)

/**
 * The notch-style island's widths. With a camera housing: the housing plus a wing each side, the wings in proportion
 * to the housing's depth (44 pt at 32 pt deep). Without one: about as wide as a camera notch would be on that Mac,
 * in proportion to its menu bar (150 pt for a 24 pt bar, the same shape a real notch has); unknown depth keeps 150.
 */
export function notchWidths(housing = 0, depth?: number): { rest: number; hover: number; peek: number; min: number } {
  const d = depthOf(depth)
  if (!housing || housing < 60 || housing > 400) {
    const rest = d ? clamp(Math.round(d * 6.25), 140, 210) : NOTCH_REST
    return { rest, hover: rest + (NOTCH_HOVER - NOTCH_REST), peek: rest + (NOTCH_PEEK - NOTCH_REST), min: 0 }
  }
  const k = d ? d / 32 : 1
  const wing = clamp(Math.round(NOTCH_WING * k), 38, 58)
  const peekWing = clamp(Math.round(NOTCH_PEEK_WING * k), 66, 100)
  const rest = Math.round(housing + 2 * wing)
  return { rest, hover: rest + 12, peek: Math.round(housing + 2 * peekWing), min: rest }
}

/**
 * The notch's curves, in proportion to its depth, like the camera notch Apple draws: lower corners about 0.44 of the
 * depth (14 pt at 32 pt), concave shoulders where it meets the screen's edge about 0.19 (6 pt). Open shapes keep the
 * same proportions at their larger sizes (22/24 pt corners, 16 pt shoulders at 32 pt deep).
 */
export function notchCorners(depth?: number): { rest: number; hover: number; compact: number; open: number; shoulder: number; shoulderOpen: number } {
  const d = depthOf(depth) ?? NOTCH_DEPTH
  return {
    rest: Math.round(d * 0.44),
    hover: Math.round(d * 0.44) + 1,
    compact: Math.round(d * 0.69),
    open: Math.round(d * 0.75),
    shoulder: Math.max(4, Math.round(d * 0.19)),
    shoulderOpen: Math.round(d * 0.5),
  }
}

/**
 * How deep a notch without a camera housing hangs: exactly the menu bar's height on that display (24 pt on most Macs,
 * taller on macOS 26+), so at rest it looks like part of the bar. Hovered it grows 4 pt. Unknown or odd values keep the
 * old depth.
 */
export function notchDepth(bar?: number): { rest: number; hover: number } {
  const rest = bar && bar >= 18 && bar <= 44 ? Math.round(bar) : NOTCH_DEPTH
  return { rest, hover: rest + 4 }
}

/** Watson's face in a resting notch: fits its depth with 3 pt above and below (24 pt at most). */
export const notchFace = (depth: number) => Math.max(16, Math.min(24, depth - 6))

/** The depth the notch's proportions come from: the camera housing's own when there is one, else the menu bar's (a
 *  full-screen menu bar coming down never changes them). */
export const notchBase = (layout: { housing?: number; housingDepth?: number; bar?: number }): number | undefined =>
  (layout.housing ?? 0) > 0 && layout.housingDepth ? layout.housingDepth : layout.bar

/**
 * The extra width a resting notch needs for its personal agents (each in a 28 pt slot beside a camera, 28 pt after the
 * face without one). The overlay's notch and the dashboard's notch tab both use this, so handing over between them never
 * changes the width (a jump). `rest` = the notch's resting width, `radius` = its resting lower corner.
 */
export function doorRoom(agents: number, realNotch: boolean, rest: number, housing: number, radius: number): number {
  if (agents <= 0) return 0
  return realNotch ? 2 * Math.max(0, agents * 28 + 12 - (rest - housing) / 2) : Math.max(0, 30 + agents * 28 + 2 * (radius + 6) - rest)
}
