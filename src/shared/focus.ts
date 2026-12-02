// The Mac's current Focus ("Work", "School"…), read from the files Focus keeps in ~/Library/DoNotDisturb/DB
// (Assertions.json: what is on; ModeConfigurations.json: each mode's name). Pure, so it's tested with the
// shape macOS 12–26 writes. Reading the folder needs Full Disk Access; without it a Shortcuts automation
// opens watson://focus?name=Work instead (see `focusFromUrl`). A Focus turned on by a schedule may not
// show in Assertions.json: the Shortcuts route covers those too.

type Json = Record<string, unknown>
const obj = (v: unknown): Json | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : null)
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

/** The identifier of the Focus switched on most recently, from Assertions.json; null = none on. */
export function activeModeId(assertions: unknown): string | null {
  let best: { id: string; at: number } | null = null
  for (const d of arr(obj(assertions)?.data)) {
    for (const rec of arr(obj(d)?.storeAssertionRecords)) {
      const r = obj(rec)
      const details = obj(r?.assertionDetails)
      const id = details?.assertionDetailsModeIdentifier
      if (typeof id !== 'string' || !id) continue
      const at = typeof r?.assertionStartDateTimestamp === 'number' ? r.assertionStartDateTimestamp : 0
      if (!best || at >= best.at) best = { id, at }
    }
  }
  return best?.id ?? null
}

/** A mode identifier's name, from ModeConfigurations.json ("com.apple.focus.work" → "Work"). */
export function modeName(configs: unknown, id: string): string | null {
  for (const d of arr(obj(configs)?.data)) {
    const all = obj(obj(d)?.modeConfigurations)
    const mode = obj(obj(all?.[id])?.mode)
    if (typeof mode?.name === 'string' && mode.name.trim()) return mode.name.trim()
  }
  return null
}

/** Every Focus set up on the Mac, by name (for "which Focus opens this view"); Sleep and Driving left out. */
export function modeNames(configs: unknown): string[] {
  const names = new Set<string>()
  for (const d of arr(obj(configs)?.data))
    for (const [id, v] of Object.entries(obj(obj(d)?.modeConfigurations) ?? {})) {
      const n = obj(obj(v)?.mode)?.name
      const name = typeof n === 'string' && n.trim() ? n.trim() : BUILT_IN[id]
      if (name && name !== 'Sleep' && name !== 'Driving') names.add(name.slice(0, 40))
    }
  return [...names].slice(0, 20)
}

/** Built-in modes, named even without ModeConfigurations.json. */
const BUILT_IN: Record<string, string> = {
  'com.apple.focus.work': 'Work',
  'com.apple.focus.personal-time': 'Personal',
  'com.apple.focus.sleep-mode': 'Sleep',
  'com.apple.sleep.sleep-mode': 'Sleep',
  'com.apple.focus.reading': 'Reading',
  'com.apple.focus.fitness': 'Fitness',
  'com.apple.focus.gaming': 'Gaming',
  'com.apple.focus.mindfulness': 'Mindfulness',
  'com.apple.focus.driving': 'Driving',
  'com.apple.donotdisturb.mode.default': 'Do Not Disturb',
}

/** The name of the Focus that is on, or null. */
export function parseFocus(assertions: unknown, configs: unknown): string | null {
  const id = activeModeId(assertions)
  if (!id) return null
  return modeName(configs, id) ?? BUILT_IN[id] ?? null
}

/** watson://focus?name=Work → "Work"; watson://focus?off (or name empty) → null; anything else → undefined. */
export function focusFromUrl(url: string): string | null | undefined {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return undefined
  }
  if (u.protocol !== 'watson:' || (u.hostname || u.pathname.replace(/^\/+/, '')) !== 'focus') return undefined
  if (u.searchParams.has('off')) return null
  const name = (u.searchParams.get('name') ?? '').trim().slice(0, 60)
  return name || null
}
