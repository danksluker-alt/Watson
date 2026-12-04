// The personal agent's buddy (setting `partnerLook`): instead of its logo, a soft, fuzzy little creature the user dresses
// up: shape, colour, eyes and one extra. Deliberately not Watson's look (his is a retro screen face in a built shell);
// these are plush, rounded and simple. Pure rules, unit-tested (tests/buddy.test.ts); drawn by components/Buddy.tsx.

export const BUDDY_SHAPES = ['ball', 'triangle', 'capsule', 'pebble', 'cloud', 'blob', 'frog', 'drop', 'heart', 'bean'] as const
export const BUDDY_EYES = ['pills', 'slant', 'dots', 'googly', 'sleepy', 'specs', 'shades'] as const
/** plain = flat colour, plush = soft felt with a fuzzy edge, metal = brushed and shiny, glossy = a 3D toy with a highlight. */
export const BUDDY_TEXTURES = ['plain', 'plush', 'metal', 'glossy'] as const
/** 'auto' = white or black, whichever shows on the body; the rest glow a little. */
export const BUDDY_EYE_COLORS = ['auto', '#FFFFFF', '#141414', '#7CF7C8', '#7FD4FF', '#FFD24A', '#FF6B9A'] as const
export const BUDDY_EXTRAS = ['none', 'beret', 'beanie', 'antenna', 'bow', 'helmet'] as const
export const BUDDY_COLORS = ['#3B82F6', '#5BC77B', '#F0732E', '#FFC21A', '#F23BB5', '#A98BFF', '#7A7A7A', '#8B6540', '#F2F0EA', '#111113'] as const

export type BuddyShape = (typeof BUDDY_SHAPES)[number]
export type BuddyEyes = (typeof BUDDY_EYES)[number]
export type BuddyExtra = (typeof BUDDY_EXTRAS)[number]
export type BuddyTexture = (typeof BUDDY_TEXTURES)[number]

export interface BuddyLook {
  /** logo = the agent's real app icon; buddy = the creature below. */
  style: 'logo' | 'buddy'
  shape: BuddyShape
  color: string
  eyes: BuddyEyes
  extra: BuddyExtra
  texture: BuddyTexture
  /** 'auto' or one of BUDDY_EYE_COLORS. */
  eyeColor: string
}

/** What each name means, for tooltips and the editor's labels. */
export const BUDDY_NAMES: Record<BuddyShape | BuddyEyes | BuddyExtra | BuddyTexture, string> = {
  ball: 'Ball',
  triangle: 'Triangle',
  capsule: 'Capsule',
  pebble: 'Pebble',
  blob: 'Blob',
  pills: 'Tall',
  slant: 'Slanted',
  plain: 'Plain',
  plush: 'Fuzzy',
  metal: 'Metal',
  glossy: '3D',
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
  duet: { shape: 'cloud', color: '#F0732E', eyes: 'slant', extra: 'none', texture: 'plain', eyeColor: 'auto' },
  dots: { shape: 'capsule', color: '#5BC77B', eyes: 'pills', extra: 'none', texture: 'plain', eyeColor: 'auto' },
  grok: { shape: 'ball', color: '#111113', eyes: 'slant', extra: 'none', texture: 'glossy', eyeColor: 'auto' },
  muse: { shape: 'triangle', color: '#3B82F6', eyes: 'pills', extra: 'none', texture: 'plain', eyeColor: 'auto' },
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
    // Looks saved before textures existed were plush.
    texture: pick(BUDDY_TEXTURES, o.texture, o.style === 'buddy' && !o.texture ? 'plush' : d.texture),
    eyeColor: pick(BUDDY_EYE_COLORS, typeof o.eyeColor === 'string' ? o.eyeColor.toUpperCase().replace('AUTO', 'auto') : o.eyeColor, d.eyeColor),
  }
}

/** The eyes' colour: the chosen one, else white on a dark or saturated body (tall and slanted eyes), else near-black. */
export function eyeInk(look: Pick<BuddyLook, 'color' | 'eyeColor' | 'eyes'>): string {
  if (look.eyeColor !== 'auto') return look.eyeColor
  const n = parseInt(look.color.slice(1), 16)
  const lum = 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)
  if (look.eyes === 'pills' || look.eyes === 'slant') return lum > 200 ? '#141414' : '#FFFFFF'
  return lum < 80 ? '#F4F4F2' : '#141414'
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
