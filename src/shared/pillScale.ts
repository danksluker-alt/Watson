/**
 * How much bigger the pill and circle are drawn on a big screen, by the display's width in points. A laptop screen
 * (≤1600 pt wide) = 1; a 27" (2560 pt) = 1.15, in between on a straight line. A sharper screen of the same size isn't
 * bigger (points already account for Retina). The notch never scales: it follows the Mac's own (notchSize.ts).
 */
export const PILL_SCALE_FROM = 1600
export const PILL_SCALE_TO = 2560
export const PILL_SCALE_MAX = 1.15

export function pillScale(widthPt: number): number {
  if (!Number.isFinite(widthPt) || widthPt <= PILL_SCALE_FROM) return 1
  const k = Math.min(1, (widthPt - PILL_SCALE_FROM) / (PILL_SCALE_TO - PILL_SCALE_FROM))
  return Math.round((1 + k * (PILL_SCALE_MAX - 1)) * 100) / 100
}
