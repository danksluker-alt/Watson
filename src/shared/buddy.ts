// The personal agent's buddy (setting `partnerLook`): instead of its logo, a soft, fuzzy little creature the user dresses
// up: shape, colour, eyes and one extra. Deliberately not Watson's look (his is a retro screen face in a built shell);
// these are plush, rounded and simple. Pure rules, unit-tested (tests/buddy.test.ts); drawn by components/Buddy.tsx.

export const BUDDY_SHAPES = ['cloud', 'frog', 'drop', 'heart', 'bean'] as const
export const BUDDY_EYES = ['dots', 'googly', 'sleepy', 'specs', 'shades'] as const
export const BUDDY_EXTRAS = ['none', 'beret', 'beanie', 'antenna', 'bow', 'helmet'] as const
export const BUDDY_COLORS = ['#2F7DF6', '#93DB3A', '#FFC21A', '#F23BB5', '#FF7A3D', '#A98BFF', '#F2F0EA', '#3A3A40'] as const

export type BuddyShape = (typeof BUDDY_SHAPES)[number]
export type BuddyEyes = (typeof BUDDY_EYES)[number]
export type BuddyExtra = (typeof BUDDY_EXTRAS)[number]

export interface BuddyLook {
  /** logo = the agent's real app icon; buddy = the creature below. */
  style: 'logo' | 'buddy'
  shape: BuddyShape
  color: string
  eyes: BuddyEyes
  extra: BuddyExtra
}

/** What each name means, for tooltips and the editor's labels. */
export const BUDDY_NAMES: Record<BuddyShape | BuddyEyes | BuddyExtra, string> = {
  cloud: 'Cloud',
  frog: 'Frog',
  drop: 'Gumdrop',
  heart: 'Heart',
  bean: 'Bean',
  dots: 'Dots',
  googly: 'Googly',
  sleepy: 'Sleepy',
  specs: 'Glasses',
  shades: 'Shades',
  none: 'Nothing',
  beret: 'Beret',
  beanie: 'Beanie',
  antenna: 'Antenna',
  bow: 'Bow',
  helmet: 'Helmet',
}

/** A different starting buddy per agent (so switching agents shows someone new), all in its own colours. */
const STARTERS: Record<string, Omit<BuddyLook, 'style'>> = {
  duet: { shape: 'drop', color: '#FF7A3D', eyes: 'dots', extra: 'beret' },
  dots: { shape: 'cloud', color: '#2F7DF6', eyes: 'googly', extra: 'none' },
  grok: { shape: 'bean', color: '#3A3A40', eyes: 'shades', extra: 'antenna' },
  muse: { shape: 'heart', color: '#F23BB5', eyes: 'sleepy', extra: 'bow' },
}

export function starterLook(agent: string | undefined): BuddyLook {
  return { style: 'logo', ...(STARTERS[agent ?? ''] ?? STARTERS.dots) }
}

const pick = <T extends string>(list: readonly T[], v: unknown, d: T): T => (list.includes(v as T) ? (v as T) : d)

/** A saved look made safe (unknown values fall back to that agent's starter). */
export function cleanLook(v: unknown, agent?: string): BuddyLook {
  const d = starterLook(agent)
  const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
  return {
    style: o.style === 'buddy' ? 'buddy' : 'logo',
    shape: pick(BUDDY_SHAPES, o.shape, d.shape),
    color: typeof o.color === 'string' && /^#[0-9a-f]{6}$/i.test(o.color) ? o.color : d.color,
    eyes: pick(BUDDY_EYES, o.eyes, d.eyes),
    extra: pick(BUDDY_EXTRAS, o.extra, d.extra),
  }
}

/** A colour lighter or darker by `k` (−1…1), for the plush's shading. */
export function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16)
  const ch = (c: number) => Math.round(k >= 0 ? c + (255 - c) * k : c * (1 + k))
  const r = ch((n >> 16) & 255)
  const g = ch((n >> 8) & 255)
  const b = ch(n & 255)
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`
}

/** Dark plush needs light features (eyes, glasses) to show. */
export function isDark(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16)
  const lum = 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)
  return lum < 80
}
