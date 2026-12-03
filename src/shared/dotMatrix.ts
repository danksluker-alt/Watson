// A 5×7 dot-matrix font for the notch's timer (an LED clock look that fits Watson's retro face). Pure, tested in
// tests/dotMatrix.test.ts. Each glyph is 7 rows of 5 characters ('#' = a lit dot); ':' and ' ' are narrower.

const FONT: Record<string, string[]> = {
  '0': [' ### ', '#   #', '#  ##', '# # #', '##  #', '#   #', ' ### '],
  '1': ['  #  ', ' ##  ', '  #  ', '  #  ', '  #  ', '  #  ', ' ### '],
  '2': [' ### ', '#   #', '    #', '   # ', '  #  ', ' #   ', '#####'],
  '3': ['#####', '   # ', '  #  ', '   # ', '    #', '#   #', ' ### '],
  '4': ['   # ', '  ## ', ' # # ', '#  # ', '#####', '   # ', '   # '],
  '5': ['#####', '#    ', '#### ', '    #', '    #', '#   #', ' ### '],
  '6': ['  ## ', ' #   ', '#    ', '#### ', '#   #', '#   #', ' ### '],
  '7': ['#####', '    #', '   # ', '  #  ', ' #   ', ' #   ', ' #   '],
  '8': [' ### ', '#   #', '#   #', ' ### ', '#   #', '#   #', ' ### '],
  '9': [' ### ', '#   #', '#   #', ' ####', '    #', '   # ', ' ##  '],
  ':': [' ', ' ', '#', ' ', '#', ' ', ' '],
  ' ': [' ', ' ', ' ', ' ', ' ', ' ', ' '],
}

export type Dot = { x: number; y: number; on: boolean }

/** The dots for a short text like "4:05" (unknown characters are left out), and the grid's width in dots. */
export function dotMatrix(text: string): { dots: Dot[]; width: number } {
  const dots: Dot[] = []
  let x = 0
  const glyphs = [...text].filter((c) => FONT[c])
  glyphs.forEach((c, i) => {
    const g = FONT[c]
    const w = g[0].length
    for (let row = 0; row < 7; row++) for (let col = 0; col < w; col++) dots.push({ x: x + col, y: row, on: g[row][col] === '#' })
    x += w + (i < glyphs.length - 1 ? 1 : 0)
  })
  return { dots, width: x }
}

/** A timer's time from the pill's words ("Tea · 4:05" → "4:05"), or null. */
export function clockIn(text: string): string | null {
  return /\b\d{1,2}:\d{2}(?::\d{2})?\b/.exec(text)?.[0] ?? null
}
