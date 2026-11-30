// The light's design tokens: colours, durations and easings. The one source: Light.tsx turns them
// into CSS variables (lightVars) that light.css reads, and the Settings preview uses the same values.

export const LIGHT_COLORS = {
  blue: '#3d8bff',
  violet: '#8b5cf6',
  pink: '#ff5fa2',
  teal: '#2dd4bf',
  ice: '#cfe8ff',
  white: '#ffffff',
  amber: '#ffb340',
  mint: '#5eeac0',
  red: '#ff453a',
} as const

/** Milliseconds. */
export const LIGHT_DURATIONS = {
  /** Every change of mode cross-fades over this. */
  crossfade: 420,
  /** The mic level follows the voice this quickly. */
  level: 140,
  /** The listening bleed drifting sideways, one way and back. */
  drift: 9000,
  /** The highlight running along the lower edge while thinking. */
  travel: 1700,
  /** The white line running around the edge while an AI works. */
  trace: 2600,
  /** Approve: one slow breath. */
  breathe: 3200,
  /** Speaking: one gentle pulse. */
  pulse: 1400,
  done: 1200,
  error: 900,
  notice: 1600,
} as const

export const LIGHT_EASE = {
  out: 'cubic-bezier(0.22, 1, 0.36, 1)',
  inOut: 'cubic-bezier(0.45, 0, 0.55, 1)',
  linear: 'linear',
} as const

/** Subtle / Normal / Vivid. */
export type LightIntensity = 'subtle' | 'normal' | 'vivid'
export const INTENSITY: Record<LightIntensity, number> = { subtle: 0.6, normal: 1, vivid: 1.35 }

/** The tokens as CSS variables, set on each light's root. */
export function lightVars(intensity: LightIntensity = 'normal'): Record<string, string> {
  const v: Record<string, string> = { '--light-k': String(INTENSITY[intensity]) }
  for (const [k, c] of Object.entries(LIGHT_COLORS)) v[`--light-${k}`] = c
  for (const [k, ms] of Object.entries(LIGHT_DURATIONS)) v[`--light-${k}-ms`] = `${ms}ms`
  for (const [k, e] of Object.entries(LIGHT_EASE)) v[`--light-ease-${k}`] = e
  return v
}
