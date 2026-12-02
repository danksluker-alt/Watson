// Arranging windows (the arrange_windows tool): where each app's window goes for a layout, on which display. Pure,
// unit-tested in tests/windowLayout.test.ts. Frames are top-left based, like macOS Accessibility.

export type Rect = { x: number; y: number; w: number; h: number }
export type Display = Rect & { index: number; name: string; main?: boolean }
export type WindowInfo = Rect & { bundleId: string; app: string; title: string }

export type Layout = 'side_by_side' | 'left' | 'right' | 'top' | 'bottom' | 'full' | 'center' | 'thirds' | 'grid' | 'main_and_side'

export const LAYOUTS: Layout[] = ['side_by_side', 'left', 'right', 'top', 'bottom', 'full', 'center', 'thirds', 'grid', 'main_and_side']

/** A small gap between tiles so windows don't touch the screen edges or each other. */
const GAP = 8

function inset(r: Rect, g = GAP): Rect {
  return { x: Math.round(r.x + g), y: Math.round(r.y + g), w: Math.round(r.w - 2 * g), h: Math.round(r.h - 2 * g) }
}

/** The frames for `count` windows in this layout on this display (first window first). */
export function layoutFrames(layout: Layout, d: Rect, count: number): Rect[] {
  const half = (side: 'left' | 'right' | 'top' | 'bottom'): Rect =>
    side === 'left'
      ? { x: d.x, y: d.y, w: d.w / 2, h: d.h }
      : side === 'right'
        ? { x: d.x + d.w / 2, y: d.y, w: d.w / 2, h: d.h }
        : side === 'top'
          ? { x: d.x, y: d.y, w: d.w, h: d.h / 2 }
          : { x: d.x, y: d.y + d.h / 2, w: d.w, h: d.h / 2 }
  const n = Math.max(1, count)
  switch (layout) {
    case 'left':
    case 'right':
    case 'top':
    case 'bottom':
      return Array.from({ length: n }, () => inset(half(layout)))
    case 'full':
      return Array.from({ length: n }, () => inset(d))
    case 'center': {
      const w = Math.min(d.w, Math.max(900, d.w * 0.62))
      const h = Math.min(d.h, Math.max(640, d.h * 0.78))
      return Array.from({ length: n }, () => inset({ x: d.x + (d.w - w) / 2, y: d.y + (d.h - h) / 2, w, h }, 0))
    }
    case 'side_by_side':
    case 'thirds': {
      const cols = layout === 'thirds' ? Math.max(3, n) : n
      return Array.from({ length: n }, (_, i) => inset({ x: d.x + (d.w / cols) * i, y: d.y, w: d.w / cols, h: d.h }))
    }
    case 'main_and_side': {
      if (n === 1) return [inset({ x: d.x, y: d.y, w: d.w * 0.66, h: d.h })]
      const side = n - 1
      return [inset({ x: d.x, y: d.y, w: d.w * 0.66, h: d.h }), ...Array.from({ length: side }, (_, i) => inset({ x: d.x + d.w * 0.66, y: d.y + (d.h / side) * i, w: d.w * 0.34, h: d.h / side }))]
    }
    case 'grid': {
      const cols = Math.ceil(Math.sqrt(n))
      const rows = Math.ceil(n / cols)
      return Array.from({ length: n }, (_, i) => inset({ x: d.x + (d.w / cols) * (i % cols), y: d.y + (d.h / rows) * Math.floor(i / cols), w: d.w / cols, h: d.h / rows }))
    }
  }
}

/** The display a window is mostly on. */
export function displayOf(w: Rect, displays: Display[]): Display | undefined {
  const area = (d: Display) => Math.max(0, Math.min(w.x + w.w, d.x + d.w) - Math.max(w.x, d.x)) * Math.max(0, Math.min(w.y + w.h, d.y + d.h) - Math.max(w.y, d.y))
  return [...displays].sort((a, b) => area(b) - area(a))[0]
}

/**
 * Which display: "this"/unset = the one the first window is on (else the main one), "other"/"next" = the next one,
 * "main"/"built-in", a number (1 = first), or part of its name ("LG", "Studio Display").
 */
export function pickDisplay(want: string | undefined, displays: Display[], current?: Display): Display | undefined {
  if (!displays.length) return undefined
  const here = current ?? displays.find((d) => d.main) ?? displays[0]
  const w = (want ?? '').trim().toLowerCase()
  if (!w || w === 'this' || w === 'current' || w === 'same') return here
  if (/^(other|next|second|external)$/.test(w)) return displays.find((d) => d.index !== here.index) ?? here
  if (/^(main|built.?in|laptop|primary)$/.test(w)) return displays.find((d) => d.main) ?? displays[0]
  const n = Number(w)
  if (Number.isInteger(n) && n >= 1) return displays[n - 1]
  return displays.find((d) => d.name.toLowerCase().includes(w))
}

/** The user's app names → their windows (one per app: the front-most of that app), in the order named. */
export function windowsFor(names: string[], windows: WindowInfo[]): { found: WindowInfo[]; missing: string[] } {
  const found: WindowInfo[] = []
  const missing: string[] = []
  for (const raw of names) {
    const q = raw.trim().toLowerCase()
    if (!q) continue
    const hit =
      windows.find((w) => w.app.toLowerCase() === q) ??
      windows.find((w) => w.app.toLowerCase().includes(q) || q.includes(w.app.toLowerCase())) ??
      windows.find((w) => w.title.toLowerCase().includes(q))
    if (hit && !found.includes(hit)) found.push(hit)
    else if (!hit) missing.push(raw.trim())
  }
  return { found, missing }
}

/** A saved layout: each app's window frame, by name ("coding", "writing"). */
export type SavedLayout = { name: string; at: number; windows: (Rect & { bundleId: string; app: string; title: string })[] }

export const layoutKey = (name: string) =>
  name
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/^(my|the)\s+/, '')
    .replace(/\s+layout$/, '')
