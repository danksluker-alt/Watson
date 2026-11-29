// Hand-offs that survive the Mac sleeping and Watson restarting. A request typed into one of your
// AIs is written down (handoffs.json) until its answer is read; after a restart Watson goes back to
// reading that agent's window for up to MAX_AGE_MS. It never types a request again on its own.
// Waiting counts awake time only, so a night's sleep doesn't make a hand-off "time out".
import fs from 'node:fs'
import path from 'node:path'
import { payloadHash } from './approval.ts'

export type PendingHandoff = {
  jobId: string
  agentId: string
  agent: string
  /** The request as shown on the card. */
  prompt: string
  /** The exact text that was typed (finds where the answer starts in the window). */
  typed: string
  /** Hash of what was typed: a resume only ever reads, and this says what it is reading for. */
  promptHash: string
  /** The app the text went into (the browser for a website agent). */
  bundleId: string
  sentAt: number
  chat?: string
}

/** Picked up after a restart only if sent within this long. */
export const MAX_AGE_MS = 6 * 3600_000

export class PendingHandoffs {
  private file: string
  constructor(file: string) {
    this.file = file
  }

  list(now = Date.now(), maxAge = MAX_AGE_MS): PendingHandoff[] {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8')) as PendingHandoff[]
      return Array.isArray(raw) ? raw.filter((r) => r && typeof r.jobId === 'string' && typeof r.bundleId === 'string' && now - r.sentAt < maxAge && r.sentAt <= now + 60_000) : []
    } catch {
      return []
    }
  }

  private write(list: PendingHandoff[]) {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true })
      fs.writeFileSync(this.file, JSON.stringify(list), { mode: 0o600 })
    } catch {
      /* not critical: the hand-off still runs, it just won't survive a restart */
    }
  }

  add(r: Omit<PendingHandoff, 'promptHash'>) {
    this.write([...this.list().filter((x) => x.jobId !== r.jobId), { ...r, promptHash: payloadHash(r.typed) }])
  }

  remove(jobId: string) {
    const list = this.list()
    if (list.some((x) => x.jobId === jobId)) this.write(list.filter((x) => x.jobId !== jobId))
  }

  clear() {
    this.write([])
  }
}

/**
 * Time that passes only while the Mac is awake. `suspend`/`resume` come from powerMonitor; right
 * after waking, apps and Accessibility can be slow to answer, so a grace period is reported too.
 */
export class AwakeClock {
  private slept = 0
  private since: number | null = null
  private wokeAt = -Infinity

  suspend(at = Date.now()) {
    if (this.since === null) this.since = at
  }

  resume(at = Date.now()) {
    if (this.since !== null) this.slept += Math.max(0, at - this.since)
    this.since = null
    this.wokeAt = at
  }

  get asleep(): boolean {
    return this.since !== null
  }

  /** Awake milliseconds on a clock that stops while the Mac sleeps. */
  now(at = Date.now()): number {
    return at - this.slept - (this.since !== null ? at - this.since : 0)
  }

  /** Just woke up: failures to read a window don't count yet. */
  waking(at = Date.now(), graceMs = 60_000): boolean {
    return this.asleep || at - this.wokeAt < graceMs
  }
}
