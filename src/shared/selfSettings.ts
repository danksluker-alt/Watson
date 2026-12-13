// Watson changing his own settings when asked ("make the light vivid", "switch to the notch", "turn off the wake word").
// Only these: how he looks, sounds and behaves. Never keys, sign-ins, permissions, privacy switches that protect the
// user, or anything that sends. Pure: index.ts saves the patch through setSettings (the same path as the Settings window).
import type { Settings } from './types'

type Choice = { kind: 'choice'; key: keyof Settings; values: Record<string, string[]>; label: string }
type Toggle = { kind: 'toggle'; key: keyof Settings; label: string; invert?: boolean }
type Seconds = { kind: 'seconds'; key: keyof Settings; label: string; min: number; max: number }
type Def = Choice | Toggle | Seconds

/** Name → what it changes. Values list the words that pick them ("vivid", "bright"). */
export const SELF_SETTINGS: Record<string, Def> = {
  shape: { kind: 'choice', key: 'pillShape', label: 'shape', values: { notch: ['notch'], pill: ['pill', 'capsule'], circle: ['circle', 'dot', 'round'] } },
  look: { kind: 'choice', key: 'appearance', label: 'look', values: { dark: ['dark', 'solid', 'black'], glass: ['glass', 'translucent', 'see-through', 'frosted'] } },
  accent: { kind: 'choice', key: 'accent', label: 'accent colour', values: { blue: ['blue'], purple: ['purple', 'violet'], pink: ['pink'], orange: ['orange'], green: ['green'], graphite: ['graphite', 'grey', 'gray'] } },
  light: { kind: 'choice', key: 'lightIntensity', label: 'light', values: { subtle: ['subtle', 'soft', 'dim', 'low'], normal: ['normal', 'default', 'medium'], vivid: ['vivid', 'bright', 'strong', 'high'] } },
  face: { kind: 'toggle', key: 'mascot', label: 'face' },
  face_screen: { kind: 'choice', key: 'faceFinish', label: 'face screen', values: { phosphor: ['phosphor', 'green'], amber: ['amber', 'orange'], classic: ['classic', 'white'] } },
  face_color: { kind: 'choice', key: 'faceShell', label: 'face colour', values: { cream: ['cream'], white: ['white'], graphite: ['graphite', 'dark', 'black'], sky: ['sky', 'blue'], mint: ['mint', 'green'], rose: ['rose', 'pink'], gold: ['gold'], fluffy: ['fluffy', 'fuzzy'], rust: ['rust', 'rusty'], armor: ['armor', 'armour', 'steel', 'metal'] } },
  hat: { kind: 'choice', key: 'faceHat', label: 'hat', values: { none: ['none', 'no', 'off'], beanie: ['beanie'], top: ['top', 'top hat'], cap: ['cap', 'baseball'], santa: ['santa', 'christmas'], crown: ['crown'], headphones: ['headphones'] } },
  voice: { kind: 'choice', key: 'voiceCharacter', label: 'voice character', values: { watson: ['watson', 'butler', 'default'], sparky: ['sparky', 'upbeat'], terminal: ['terminal', 'robot', 'deep'], whisper: ['whisper', 'soft', 'calm'] } },
  voice_gender: { kind: 'choice', key: 'voiceGender', label: 'voice', values: { male: ['male', 'man', 'masculine'], female: ['female', 'woman', 'feminine'], any: ['any'] } },
  personality: { kind: 'choice', key: 'personality', label: 'personality', values: { butler: ['butler', 'formal'], friendly: ['friendly', 'warm', 'casual'], direct: ['direct', 'brief', 'short', 'concise'] } },
  sounds: { kind: 'choice', key: 'soundStyle', label: 'sounds', values: { chirps: ['chirps', 'chirp'], chimes: ['chimes', 'chime', 'bells'] } },
  muted: { kind: 'toggle', key: 'muted', label: 'muted voice' },
  wake_word: { kind: 'toggle', key: 'wakeWord', label: '"Hey Watson"' },
  click: { kind: 'choice', key: 'clickOpens', label: 'a click on the notch', values: { type: ['type', 'typing', 'box'], talk: ['talk', 'listen', 'mic'] } },
  talk_mode: { kind: 'choice', key: 'inputMode', label: 'the talk shortcut', values: { review: ['review', 'dictate', 'dictation'], live: ['live', 'conversation', 'call'] } },
  music_app: { kind: 'choice', key: 'musicApp', label: 'music app', values: { spotify: ['spotify'], music: ['apple music', 'music'] } },
  hover: { kind: 'choice', key: 'hoverDelay', label: 'hover delay', values: { quick: ['quick', 'fast', 'short'], normal: ['normal', 'default'], relaxed: ['relaxed', 'slow', 'long'] } },
  notifications: { kind: 'choice', key: 'alertMode', label: 'notifications on the notch', values: { on: ['on', 'yes', 'show'], off: ['off', 'no', 'hide', 'quiet'] } },
  surprises: { kind: 'toggle', key: 'delight', label: 'little surprises' },
  quiet_while_dictating: { kind: 'toggle', key: 'muteWhileDictating', label: 'lowering sound while you talk' },
  copy_notes: { kind: 'toggle', key: 'feedbackCopy', label: '"Copied" notes' },
  screenshot_notes: { kind: 'toggle', key: 'feedbackScreenshots', label: '"Screenshot saved" notes' },
  charging_notes: { kind: 'toggle', key: 'feedbackCharging', label: '"Charging" notes' },
  background_handoffs: { kind: 'toggle', key: 'backgroundHandoffs', label: 'background hand-offs' },
  open_on_ok: { kind: 'toggle', key: 'openWindowOnConfirm', label: 'opening the dashboard for OK cards' },
  agent_keys: { kind: 'toggle', key: 'agentKeys', label: 'agent shortcuts (⌥2…)' },
  live_wait: { kind: 'seconds', key: 'liveIdleSeconds', label: 'how long live talk waits', min: 10, max: 600 },
  follow_up: { kind: 'seconds', key: 'followUpSeconds', label: 'follow-up listening', min: 0, max: 60 },
  home_city: { kind: 'choice', key: 'homeCity', label: 'home city', values: {} },
}

/** The names, for the tool's description (one short line). */
export const SELF_SETTING_NAMES = Object.keys(SELF_SETTINGS).join(', ')

const ON = /^(on|yes|true|enable|enabled|show|start)$/i
const OFF = /^(off|no|false|disable|disabled|hide|stop|none)$/i

export type SelfChange = { patch: Partial<Settings>; said: string } | { error: string }

/** What `value` means for setting `name`, and the reply. Unknown names or values = an error naming the choices. */
export function planSelfSetting(name: string, value: string, now: Partial<Settings>): SelfChange {
  const key = name.trim().toLowerCase().replace(/[\s-]+/g, '_')
  const def = SELF_SETTINGS[key]
  if (!def) return { error: `I can't change "${name}" myself. I can change: ${SELF_SETTING_NAMES}. Anything else is in Settings.` }
  const v = value.trim().toLowerCase()
  if (def.kind === 'toggle') {
    const on = ON.test(v) ? true : OFF.test(v) ? false : v === 'toggle' ? !now[def.key] : null
    if (on === null) return { error: `Say on or off for ${def.label}.` }
    return { patch: { [def.key]: on } as Partial<Settings>, said: `Turned ${def.label} ${on ? 'on' : 'off'}.` }
  }
  if (def.kind === 'seconds') {
    const n = Number((v.match(/\d+(?:\.\d+)?/) ?? [])[0])
    if (!Number.isFinite(n)) return { error: `Give a number of seconds for ${def.label}.` }
    const secs = Math.round(/min/.test(v) ? n * 60 : n)
    const clamped = Math.min(def.max, Math.max(def.min, secs))
    return { patch: { [def.key]: clamped } as Partial<Settings>, said: `Set ${def.label} to ${clamped} seconds.` }
  }
  // Home city: free text ('' = follow the Mac's location).
  if (def.key === 'homeCity') {
    const city = /^(auto|automatic|here|my location|location|none|off)$/.test(v) ? '' : value.trim().slice(0, 60)
    return { patch: { homeCity: city }, said: city ? `Your home city is ${city} now.` : 'I’ll use your Mac’s location for your city.' }
  }
  const pick = Object.entries(def.values).find(([id, words]) => id === v || words.includes(v)) ?? Object.entries(def.values).find(([, words]) => words.some((w) => v.includes(w)))
  if (!pick) return { error: `${def.label} can be: ${Object.keys(def.values).join(', ')}.` }
  return { patch: { [def.key]: pick[0] } as Partial<Settings>, said: `Changed ${def.label} to ${pick[0] === 'music' ? 'Apple Music' : pick[0]}.` }
}
