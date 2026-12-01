// The light's design tokens: colours, durations and easings. The one source: Light.tsx turns them
// into CSS variables (lightVars) that light.css reads, and the Settings preview uses the same values.

import { DESIGN } from '@shared/design'

// Colours and durations come from Watson's shared look (design/watson-design.json), so the iPhone app
// glows in exactly the same colours.
export const LIGHT_COLORS = DESIGN.light.colors

/** Milliseconds (see the JSON for what each one is). */
export const LIGHT_DURATIONS = DESIGN.light.durationsMs

export const LIGHT_EASE = {
  out: 'cubic-bezier(0.22, 1, 0.36, 1)',
  inOut: 'cubic-bezier(0.45, 0, 0.55, 1)',
  linear: 'linear',
} as const

/** Subtle / Normal / Vivid. */
export type LightIntensity = 'subtle' | 'normal' | 'vivid'
export const INTENSITY: Record<LightIntensity, number> = DESIGN.light.intensity

/** The tokens as CSS variables, set on each light's root. */
export function lightVars(intensity: LightIntensity = 'normal'): Record<string, string> {
  const v: Record<string, string> = { '--light-k': String(INTENSITY[intensity]) }
  for (const [k, c] of Object.entries(LIGHT_COLORS)) v[`--light-${k}`] = c
  for (const [k, ms] of Object.entries(LIGHT_DURATIONS)) v[`--light-${k}-ms`] = `${ms}ms`
  for (const [k, e] of Object.entries(LIGHT_EASE)) v[`--light-ease-${k}`] = e
  return v
}
