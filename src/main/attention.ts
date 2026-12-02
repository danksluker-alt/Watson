// One place decides when something Watson wasn't just asked for may speak or take over the panel.
// While the user is talking with Watson (a turn, a live conversation, a draft) and for a while after,
// background things wait in order: scheduled routines, automations that speak, agents' questions,
// other apps' messages, update notices. Answers the user is waiting for (a hand-off they started) wait
// only for the conversation to end. Urgent ones (a timer going off) wait only for Watson to finish
// speaking. Nothing ever talks over Watson. The pill shows how many are waiting.
import type { Panel } from '@shared/types'

export type Priority =
  /** Part of what the user is doing right now ("Which Claude chat?"): after the current answer. */
  | 'turn'
  /** A timer or alarm: after the current answer, even in a live conversation. */
  | 'urgent'
  /** An answer the user asked for (a hand-off, a free answer): once the conversation is over. */
  | 'answer'
  /** Nobody asked just now (routines, automations, agents' questions, notices): after a quiet spell. */
  | 'background'

export type Pending = { spoken: string; panel: Panel | null; priority: Priority; at: number }

/** What Watson is doing. `busy`: a turn is running, it's speaking, words are being said or a box is open. */
export type Now = {
  busy: boolean
  /** A card is put away in the pill, waiting for the user: only timers go ahead of it. */
  held?: boolean
  /** A conversation is on: busy, a live conversation (even a quiet follow-up listen), or any listen. */
  conversing: boolean
}

/** How long after a conversation background things wait. */
export const QUIET_MS = 20_000
/** How long after a conversation an answer the user asked for waits. */
export const ANSWER_QUIET_MS = 4000
const MAX = 20

export class Attention {
  private queue: Pending[] = []
  private lastTalk = -Infinity
  /** Watson is reading one of the queued things: that isn't the user talking. */
  delivering = false
  /** How long background things and answers wait after a conversation (tests shorten them). */
  quietMs = QUIET_MS
  answerQuietMs = ANSWER_QUIET_MS

  private clock: () => number

  constructor(clock: () => number = Date.now) {
    this.clock = clock
  }

  /** The user talked with Watson (or Watson answered them) just now. */
  touch() {
    this.lastTalk = this.clock()
  }

  /** As if no conversation had happened yet (tests). */
  forget() {
    this.lastTalk = -Infinity
  }

  /** Waiting to be said, oldest first. */
  get size(): number {
    return this.queue.length
  }

  list(): readonly Pending[] {
    return this.queue
  }

  push(spoken: string, panel: Panel | null, priority: Priority) {
    this.queue.push({ spoken, panel, priority, at: this.clock() })
    // A pile-up (Watson left talking for an hour) keeps the newest; urgent ones are never dropped.
    while (this.queue.length > MAX) {
      const i = this.queue.findIndex((p) => p.priority !== 'urgent')
      this.queue.splice(i >= 0 ? i : 0, 1)
    }
  }

  /** Something the user just asked to hear (a click): ahead of everything else waiting. */
  pushFirst(spoken: string, panel: Panel | null, priority: Priority) {
    this.queue.unshift({ spoken, panel, priority, at: this.clock() })
  }

  clear() {
    this.queue = []
  }

  /** Lets go of the waiting things that match. */
  drop(match: (p: Pending) => boolean) {
    this.queue = this.queue.filter((p) => !match(p))
  }

  /** May an item of this priority be said now? */
  allowed(priority: Priority, now: Now): boolean {
    if (now.busy) return false
    if (now.held) return priority === 'urgent'
    if (priority === 'turn' || priority === 'urgent') return true
    if (now.conversing) return false
    const quiet = this.clock() - this.lastTalk
    return quiet >= (priority === 'answer' ? this.answerQuietMs : this.quietMs)
  }

  /** Something may speak now (without queueing it): nothing waiting ahead of it, and allowed. */
  free(priority: Priority, now: Now): boolean {
    this.observe(now)
    return this.allowed(priority, now) && !this.queue.some((p) => this.allowed(p.priority, now))
  }

  /** A conversation going on counts as talking (but not Watson reading a queued thing). */
  observe(now: Now) {
    if (now.conversing && !this.delivering) this.touch()
  }

  /** The next thing to say now, oldest allowed first (taken off the queue), or undefined. */
  take(now: Now): Pending | undefined {
    this.observe(now)
    const i = this.queue.findIndex((p) => this.allowed(p.priority, now))
    if (i < 0) return undefined
    return this.queue.splice(i, 1)[0]
  }

  /** The oldest waiting thing whatever the rules (the user asked for it: a click on the pill's count). */
  takeFirst(): Pending | undefined {
    return this.queue.shift()
  }

  /** When something waiting could next become allowed (ms from now), for a timer; null if nothing waits. */
  nextCheck(): number | null {
    if (!this.queue.length) return null
    const quiet = this.clock() - this.lastTalk
    const waits = this.queue.map((p) => (p.priority === 'turn' || p.priority === 'urgent' ? 0 : Math.max(0, (p.priority === 'answer' ? this.answerQuietMs : this.quietMs) - quiet)))
    return Math.max(250, Math.min(...waits))
  }
}
