// How wide the notch-style island is. On a Mac with a camera housing (MacBook Pro 14"/16", MacBook Air 13"/15") the
// island wraps the housing with a little to spare, so it reads as the notch itself grown, never a smaller tab under
// it. Without a housing (older Macs, external displays) it keeps its own compact size. Pure, unit-tested.

/** The compact sizes for a screen without a camera housing. */
export const NOTCH_REST = 124
export const NOTCH_HOVER = 136
export const NOTCH_PEEK = 252

export function notchWidths(housing = 0): { rest: number; hover: number; peek: number; min: number } {
  if (!housing || housing < 60 || housing > 400) return { rest: NOTCH_REST, hover: NOTCH_HOVER, peek: NOTCH_PEEK, min: 0 }
  // 12 pt of island past each side of the housing at rest; hover and peek grow from there.
  const rest = Math.round(housing + 24)
  return { rest, hover: rest + 12, peek: Math.max(NOTCH_PEEK, rest + 128), min: rest }
}
