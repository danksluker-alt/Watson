// Clipboard history as context ("send what I copied earlier to Claude"): text only, local, secrets hidden, kept 24 hours,
// 40 items. Pure rules (tests/clipHistory.test.ts); main/clipHistory.ts keeps the list in clipboard.json (0600).
import { hideSecrets } from './secrets.ts'

export type Clip = { id: string; text: string; at: number; app?: string; chars: number }

export const CLIP_MAX = 40
export const CLIP_KEEP_MS = 24 * 3600_000
const CLIP_CHARS = 20_000

/**
 * A new copy into the list: secrets hidden, a repeat of the newest moves it to the top, old and extra ones dropped.
 * Null when it shouldn't be kept at all (empty, or nothing left once secrets are hidden: a copied password or key).
 */
export function addClip(list: Clip[], raw: string, now: number, app?: string): Clip[] | null {
  const trimmed = raw.replace(/\r\n/g, '\n').trim()
  if (!trimmed) return null
  const { text, hidden } = hideSecrets(trimmed.slice(0, CLIP_CHARS))
  // Mostly a secret (a key on its own): not kept.
  if (Object.keys(hidden).length && text.replace(/\[hidden:[^\]]*\]/g, '').replace(/\s+/g, '').length < 8) return null
  const fresh = list.filter((c) => now - c.at < CLIP_KEEP_MS && c.text !== text)
  const clip: Clip = { id: `c${now.toString(36)}`, text, at: now, chars: trimmed.length, ...(app ? { app } : {}) }
  return [clip, ...fresh].slice(0, CLIP_MAX)
}

export const freshClips = (list: Clip[], now: number) => list.filter((c) => now - c.at < CLIP_KEEP_MS)

const ago = (ms: number) => {
  const m = Math.round(ms / 60_000)
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`
}

/** One line per copy for the model (newest first, numbered from 1), clipped previews. */
export function clipLines(list: Clip[], now: number, query = '', limit = 10): string {
  const q = query.trim().toLowerCase()
  const pick = freshClips(list, now)
    .map((c, i) => ({ c, n: i + 1 }))
    .filter(({ c }) => !q || c.text.toLowerCase().includes(q) || (c.app ?? '').toLowerCase().includes(q))
    .slice(0, limit)
  if (!pick.length) return q ? `Nothing copied in the last day mentions “${query}”.` : 'Nothing copied in the last day.'
  return pick.map(({ c, n }) => `${n}. ${ago(now - c.at)}${c.app ? ` from ${c.app}` : ''} (${c.chars} chars): ${c.text.replace(/\s+/g, ' ').slice(0, 120)}${c.text.length > 120 ? '…' : ''}`).join('\n')
}

/** The copy a request means: its number in the list (1 = newest), or the newest one with those words. */
export function pickClip(list: Clip[], now: number, which: { index?: number; query?: string }): Clip | undefined {
  const fresh = freshClips(list, now)
  if (which.index && which.index >= 1) return fresh[which.index - 1]
  const q = (which.query ?? '').trim().toLowerCase()
  return q ? fresh.find((c) => c.text.toLowerCase().includes(q) || (c.app ?? '').toLowerCase() === q) : fresh[0]
}
