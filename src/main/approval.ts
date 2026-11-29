// Approval bound to the exact payload. A confirmation card carries a hash of what it will do
// (recipient, text, date…); an OK counts only for that hash. If the payload changes while the card
// is up (the user edits it, the model sends a new version), the old OK no longer matches and the
// card must be approved again. What runs is the frozen copy that was approved, never a
// regenerated one. Pure (node:crypto only), so it can be unit-tested.
import { createHash } from 'node:crypto'

/** JSON with keys sorted at every level, so the same payload always gives the same text. */
export function stableJson(v: unknown): string {
  if (v === undefined) return 'null'
  if (v === null || typeof v !== 'object') return JSON.stringify(v)
  if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`
  const o = v as Record<string, unknown>
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableJson(o[k])}`)
    .join(',')}}`
}

export const payloadHash = (payload: unknown): string => createHash('sha256').update(stableJson(payload)).digest('hex').slice(0, 16)

function deepFreeze<T>(v: T): T {
  if (v && typeof v === 'object') {
    for (const x of Object.values(v as object)) deepFreeze(x)
    Object.freeze(v)
  }
  return v
}

/** A frozen deep copy: what was approved can't be changed afterwards. */
export const snapshot = <T>(v: T): T => deepFreeze(JSON.parse(JSON.stringify(v ?? null)) as T)

type Entry = { payload: unknown; hash: string; version: number }

export type ApprovalAnswer = { ok: true; payload: unknown } | { ok: false; reason: 'declined' | 'stale' | 'unknown' }

/** The payloads waiting for an OK, by confirmation id. */
export class Approvals {
  private items = new Map<string, Entry>()

  bind(id: string, payload: unknown): string {
    const p = snapshot(payload)
    const hash = payloadHash(p)
    this.items.set(id, { payload: p, hash, version: 1 })
    return hash
  }

  /** The payload changed (an edit): a new hash, and any OK for the old one is refused. */
  update(id: string, payload: unknown): string | null {
    const e = this.items.get(id)
    if (!e) return null
    const p = snapshot(payload)
    const hash = payloadHash(p)
    this.items.set(id, { payload: p, hash, version: hash === e.hash ? e.version : e.version + 1 })
    return hash
  }

  hash(id: string): string | null {
    return this.items.get(id)?.hash ?? null
  }

  payload<T = unknown>(id: string): T | undefined {
    return this.items.get(id)?.payload as T | undefined
  }

  /** How many times the payload changed since the card appeared (1 = never). */
  version(id: string): number {
    return this.items.get(id)?.version ?? 0
  }

  /**
   * The user answered. An OK is accepted only for the hash on screen; then the approved, frozen
   * payload is handed back and the entry is gone (one approval, one run).
   */
  answer(id: string, ok: boolean, hashSeen: string | undefined): ApprovalAnswer {
    const e = this.items.get(id)
    if (!e) return { ok: false, reason: 'unknown' }
    if (!ok) {
      this.items.delete(id)
      return { ok: false, reason: 'declined' }
    }
    if (!hashSeen || hashSeen !== e.hash) return { ok: false, reason: 'stale' }
    this.items.delete(id)
    return { ok: true, payload: e.payload }
  }

  drop(id: string) {
    this.items.delete(id)
  }
}
