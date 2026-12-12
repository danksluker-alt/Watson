// The personal agent's buddy (setting `partnerLooks`): instead of its logo, a little bot the user dresses up. Drawn by
// the bot-avatars library (components/Buddy.tsx): 18 body types, a finish (fuzzy felt, glossy toy, soft, flat), eyes
// or eyes with a mouth, a hat, glasses, headphones and a bow tie. Deliberately not Watson's look (his is a retro
// screen face in a built shell). Pure rules, unit-tested (tests/buddy.test.ts).

export const BUDDY_TYPES = ['clover', 'flower', 'triangle', 'square', 'blob', 'ghost', 'circle', 'drop', 'star', 'droid', 'mech', 'alien', 'hexagon', 'cat', 'cloud', 'pill', 'pebble', 'puddle'] as const
/** Each type's own colour (bot-avatars' palette): picking a type that still wears the last type's colour takes its own. */
export const TYPE_COLORS: Record<BuddyType, string> = {
  clover: '#41C4FF',
  flower: '#2FCB7A',
  triangle: '#DC48FF',
  square: '#35B8FF',
  blob: '#2FCB7A',
  ghost: '#F4F2FA',
  circle: '#9A62FF',
  drop: '#1ED3C6',
  star: '#EFDB8E',
  droid: '#D5DBEA',
  mech: '#95A6C4',
  alien: '#9CD66A',
  hexagon: '#EB7575',
  cat: '#EAA06F',
  cloud: '#CFD5E4',
  pill: '#ACAAF3',
  pebble: '#ABC793',
  puddle: '#EE8BDB',
}
/** fabric = soft felt with a fuzzy edge, plastic = a glossy toy, smooth = soft and bright, flat = no shading. */
export const BUDDY_FINISHES = ['fabric', 'plastic', 'smooth', 'flat'] as const
export const BUDDY_FACES = ['eyes', 'mouth'] as const
export const BUDDY_HATS = ['none', 'beret', 'beanie', 'party', 'crown'] as const
export const BUDDY_GLASSES = ['none', 'round', 'square', 'shades'] as const
export const BUDDY_COLORS = ['#41C4FF', '#3B82F6', '#9A62FF', '#DC48FF', '#EE8BDB', '#EB7575', '#F0732E', '#EAA06F', '#EFDB8E', '#9CD66A', '#2FCB7A', '#1ED3C6', '#D5DBEA', '#F4F2FA', '#7A7A80', '#1A1A1C'] as const
/** 'auto' = the library's own pick for hats, glasses and the bow tie. */
export const BUDDY_ACCESSORY_COLORS = ['auto', '#E5484D', '#F0732E', '#FFC21A', '#2FCB7A', '#3B82F6', '#9A62FF', '#F4F2FA', '#1A1A1C'] as const

export type BuddyType = (typeof BUDDY_TYPES)[number]
export type BuddyFinish = (typeof BUDDY_FINISHES)[number]
export type BuddyFace = (typeof BUDDY_FACES)[number]
export type BuddyHat = (typeof BUDDY_HATS)[number]
export type BuddyGlasses = (typeof BUDDY_GLASSES)[number]

export interface BuddyLook {
  /** logo = the agent's real app icon; buddy = the bot below. */
  style: 'logo' | 'buddy'
  type: BuddyType
  color: string
  finish: BuddyFinish
  face: BuddyFace
  hat: BuddyHat
  glasses: BuddyGlasses
  headphones: boolean
  bowTie: boolean
  /** 'auto' or one of BUDDY_ACCESSORY_COLORS. */
  accessoryColor: string
}

/** What each choice is called, for tooltips and the editor's labels. */
export const BUDDY_NAMES: Record<string, string> = {
  clover: 'Clover',
  flower: 'Flower',
  triangle: 'Triangle',
  square: 'Square',
  blob: 'Blob',
  ghost: 'Ghost',
  circle: 'Ball',
  drop: 'Drop',
  star: 'Star',
  droid: 'Droid',
  mech: 'Mech',
  alien: 'Alien',
  hexagon: 'Hexagon',
  cat: 'Cat',
  cloud: 'Cloud',
  pill: 'Capsule',
  pebble: 'Pebble',
  puddle: 'Puddle',
  fabric: 'Fuzzy',
  plastic: 'Glossy',
  smooth: 'Soft',
  flat: 'Flat',
  eyes: 'Eyes',
  mouth: 'Eyes and mouth',
  none: 'Nothing',
  beret: 'Beret',
  beanie: 'Beanie',
  party: 'Party hat',
  crown: 'Crown',
  round: 'Round glasses',
  square_glasses: 'Square glasses',
  shades: 'Shades',
  headphones: 'Headphones',
  bowTie: 'Bow tie',
}
/** The label of a choice ("square" means a shape or glasses). */
export const nameOf = (v: string, glasses = false): string => (glasses && v === 'square' ? BUDDY_NAMES.square_glasses : BUDDY_NAMES[v] ?? v)

const plain = { face: 'eyes', hat: 'none', glasses: 'none', headphones: false, bowTie: false, accessoryColor: 'auto' } as const

/** A different starting buddy per agent (so switching agents shows someone new), in its own colours. */
const STARTERS: Record<string, Omit<BuddyLook, 'style'>> = {
  duet: { ...plain, type: 'cloud', color: '#F0732E', finish: 'fabric' },
  claude: { ...plain, type: 'clover', color: '#EAA06F', finish: 'fabric' },
  chatgpt: { ...plain, type: 'pill', color: '#2FCB7A', finish: 'fabric' },
  gemini: { ...plain, type: 'star', color: '#41C4FF', finish: 'plastic' },
  grok: { ...plain, type: 'circle', color: '#1A1A1C', finish: 'plastic' },
  perplexity: { ...plain, type: 'hexagon', color: '#1ED3C6', finish: 'fabric' },
  muse: { ...plain, type: 'triangle', color: '#3B82F6', finish: 'fabric' },
}
STARTERS.dots = STARTERS.chatgpt

export function starterLook(agent: string | undefined): BuddyLook {
  return { style: 'logo', ...(STARTERS[agent ?? ''] ?? { ...plain, type: 'pebble', color: '#ABC793', finish: 'fabric' }) }
}

const pick = <T extends string>(list: readonly T[], v: unknown, d: T): T => (list.includes(v as T) ? (v as T) : d)
const hex = (v: unknown): string | null => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toUpperCase() : null)

/** Looks saved before the bots (a hand-drawn buddy with shape/texture/eyes/extra), carried over as near as they go. */
const OLD_SHAPE: Record<string, BuddyType> = { ball: 'circle', triangle: 'triangle', capsule: 'pill', pebble: 'pebble', cloud: 'cloud', blob: 'blob', frog: 'alien', drop: 'drop', heart: 'flower', bean: 'ghost' }
const OLD_TEXTURE: Record<string, BuddyFinish> = { plush: 'fabric', glossy: 'plastic', metal: 'plastic', plain: 'smooth' }

/** A saved look made safe (unknown values fall back to that agent's starter). */
export function cleanLook(v: unknown, agent?: string): BuddyLook {
  const d = starterLook(agent)
  const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
  const style = o.style === 'buddy' ? 'buddy' : 'logo'
  if (!('type' in o) && typeof o.shape === 'string') {
    // An old buddy: before textures existed every buddy was plush.
    const texture = typeof o.texture === 'string' ? o.texture : style === 'buddy' ? 'plush' : ''
    return {
      ...d,
      style,
      type: OLD_SHAPE[o.shape] ?? d.type,
      color: hex(o.color) ?? d.color,
      finish: OLD_TEXTURE[texture] ?? d.finish,
      glasses: o.eyes === 'specs' ? 'round' : o.eyes === 'shades' ? 'shades' : 'none',
      hat: o.extra === 'beret' || o.extra === 'beanie' ? o.extra : 'none',
      headphones: o.extra === 'helmet',
      bowTie: o.extra === 'bow',
    }
  }
  return {
    style,
    type: pick(BUDDY_TYPES, o.type, d.type),
    color: hex(o.color) ?? d.color,
    finish: pick(BUDDY_FINISHES, o.finish, d.finish),
    face: pick(BUDDY_FACES, o.face, d.face),
    hat: pick(BUDDY_HATS, o.hat, d.hat),
    glasses: pick(BUDDY_GLASSES, o.glasses, d.glasses),
    headphones: o.headphones === true,
    bowTie: o.bowTie === true,
    accessoryColor: o.accessoryColor === 'auto' ? 'auto' : (hex(o.accessoryColor) ?? 'auto'),
  }
}

/** A new type: it takes its own colour when the buddy still wears the old type's own colour (else the chosen one stays). */
export function withType(look: BuddyLook, type: BuddyType): BuddyLook {
  const own = look.color.toUpperCase() === TYPE_COLORS[look.type].toUpperCase()
  return { ...look, type, color: own ? TYPE_COLORS[type] : look.color }
}

/** Is anything worn above the head (a hat, or headphones over it)? Layouts lift a bare head a little more. */
export const wearsOnTop = (look: Pick<BuddyLook, 'hat' | 'headphones'>): boolean => look.hat !== 'none' || look.headphones

/** A short description for screen readers and tooltips: "Fuzzy cloud with a beret". */
export function lookLabel(look: BuddyLook): string {
  const worn = [look.hat !== 'none' && nameOf(look.hat).toLowerCase(), look.glasses !== 'none' && nameOf(look.glasses, true).toLowerCase(), look.headphones && 'headphones', look.bowTie && 'a bow tie'].filter(Boolean) as string[]
  const base = `${nameOf(look.finish)} ${nameOf(look.type).toLowerCase()}`
  return worn.length ? `${base} with ${worn.join(', ')}` : base
}

/** Dark bodies need light features to show (the swatch ring, the badge). */
export function isDark(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16)
  const lum = 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)
  return lum < 80
}
