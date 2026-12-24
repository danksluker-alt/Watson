// Claude Duet's Mac app, kept in the background and used from the notch: your words go into its message box, its answers,
// questions and approvals come back to the island, and a live call runs in the app (so it can use this Mac: reminders,
// notes, apps). Watson only fills the box when it's empty, presses only the buttons you pressed in the notch, and reads
// only the open chat. Pure rules in shared/duetApp.ts; the helper does the reading (`duet.*`). Never logs any words.
import type { AskRead } from '../shared/agentAsk'
import { duetAsk, duetMessages, duetReply, type DuetRaw } from '../shared/duetApp'
import { looksInterim } from '../shared/handoffReport'

type Request = <T>(cmd: string, args?: Record<string, unknown>, ms?: number) => Promise<T>
export type DuetAskResult = { ok: true; reply: string } | { ok: false; why: 'notsent' | 'noanswer' | 'gone' | 'nosend' }
export type DuetCallView = { live: boolean; muted: boolean; said: string; ask: AskRead | null }

const ASK_MS = 15 * 60_000
/** Its last words were only a plan ("I'll check your calendar…"): the answer is still on its way, up to this long. */
const PLAN_MS = 90_000
const IDLE_MS = Number(process.env.WATSON_DUET_POLL_MS) || 5000
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export class DuetApp {
  private asking = 0
  private calling: { on: (v: DuetCallView | null) => void; base: number; live: boolean; t0: number; gone: number } | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private askKey = ''
  /** The newest message already known (its place in the chat), so only later ones are news. */
  private seen: number | null = null
  private fresh = ''
  private ticking = false

  constructor(
    private request: Request,
    /** Whether Duet runs through its app now. */
    private on: () => boolean,
    private hooks: { ask: (read: AskRead | null) => void; news: (text: string) => void },
  ) {}

  read(): Promise<DuetRaw | null> {
    return this.request<DuetRaw>('duet.read', {}, 6000).catch(() => null)
  }

  /** The app open (started in the background if needed) with its message box there. */
  private async ready(alive: () => boolean): Promise<DuetRaw | null> {
    let r = await this.read()
    if (r?.running && r.box) return r
    // The first look at an app can come back short: once more before opening anything.
    if (r?.running) {
      await wait(400)
      r = await this.read()
      if (r?.running && r.box) return r
    }
    await this.request('duet.open', {}, 8000).catch(() => null)
    for (let i = 0; i < 30 && alive(); i++) {
      await wait(500)
      r = await this.read()
      if (r?.running && r.box) return r
    }
    return null
  }

  async ask(text: string, onStep: (s: 'sending' | 'working') => void, signal?: AbortSignal): Promise<DuetAskResult> {
    const alive = () => !signal?.aborted && this.on()
    this.asking++
    try {
      onStep('sending')
      const r = await this.ready(alive)
      if (!alive()) return { ok: false, why: 'gone' }
      // Signed out, another chat open, or words of yours already in its box: nothing is typed over.
      if (!r || !/claude/i.test(r.box) || r.empty === false) return { ok: false, why: 'notsent' }
      const sent = await this.request<{ sent: boolean; typed?: boolean }>('duet.send', { text }, 12_000).catch(() => ({ sent: false, typed: true }))
      if (!sent.sent) return { ok: false, why: sent.typed ? 'nosend' : 'notsent' }
      onStep('working')
      const t0 = Date.now()
      let last = ''
      let changed = Date.now()
      let seenMine = false
      while (alive() && Date.now() - t0 < ASK_MS) {
        await wait(900)
        const now = await this.read()
        if (!now) continue
        if (!now.running) return { ok: false, why: 'gone' }
        const reply = duetReply(duetMessages(now.items), text)
        if (reply !== null) seenMine = true
        const waiting = Boolean(duetAsk(now.ask))
        if (reply && reply !== last) {
          last = reply
          changed = Date.now()
        }
        if (now.typing || waiting) changed = Date.now()
        const still = Date.now() - changed
        if (last && still > (looksInterim(last) ? PLAN_MS : 3000)) return { ok: true, reply: last }
        if (!seenMine && Date.now() - t0 > 30_000) return { ok: false, why: 'nosend' }
      }
      return last && alive() ? { ok: true, reply: last } : { ok: false, why: alive() ? 'noanswer' : 'gone' }
    } finally {
      this.asking--
      // What was just read as the answer isn't news again.
      this.seen = null
    }
  }

  /** Starts a voice call in the app; `on` hears how it goes (null = it's over). */
  async startCall(on: (v: DuetCallView | null) => void): Promise<boolean> {
    const mine = { on, base: 0, live: false, t0: Date.now(), gone: 0 }
    this.calling = mine
    const r = await this.ready(() => this.calling === mine)
    if (this.calling !== mine) return false
    if (!r) {
      this.calling = null
      return false
    }
    mine.base = Math.max(0, ...duetMessages(r.items).map((m) => m.n ?? 0))
    if (!r.call) {
      const ok = await this.request<{ pressed: boolean }>('duet.call', { on: true }, 8000).catch(() => ({ pressed: false }))
      if (this.calling !== mine) {
        if (ok.pressed) void this.request('duet.call', { on: false }, 8000).catch(() => null)
        return false
      }
      if (!ok.pressed) {
        this.calling = null
        return false
      }
    }
    mine.t0 = Date.now()
    this.kick()
    return true
  }

  async endCall(): Promise<void> {
    if (!this.calling) return
    this.calling = null
    this.seen = null
    await this.request('duet.call', { on: false }, 8000).catch(() => null)
  }

  mute(on: boolean): Promise<unknown> {
    return this.request('duet.mute', { on }, 5000).catch(() => null)
  }

  /** One of its own buttons, for exactly the card you saw (the helper checks its headline and words again first). */
  async press(label: string, headline: string, proof = ''): Promise<'pressed' | 'gone'> {
    const r = await this.request<{ pressed: boolean }>('duet.press', { label, headline, proof }, 6000).catch(() => ({ pressed: false }))
    // Still there a moment later (it wants a fingerprint, say): asked again rather than forgotten.
    setTimeout(() => (this.askKey = ''), 3000).unref?.()
    return r.pressed ? 'pressed' : 'gone'
  }

  /** Looks at the app: every second during a call or an ask, else every 5 s. */
  kick(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.tick().finally(() => this.kick()), this.calling || this.asking ? 1100 : IDLE_MS)
    this.timer.unref?.()
  }

  private async tick(): Promise<void> {
    if (this.ticking || (!this.on() && !this.calling)) return
    this.ticking = true
    try {
      const r = await this.read()
      const call = this.calling
      if (call) return this.callTick(call, r)
      if (!r) return
      const ask = r.running ? duetAsk(r.ask) : null
      const key = ask ? `${ask.question}|${ask.proof}|${ask.buttons?.join('|')}` : ''
      // In the app itself you're looking at the card: the notch doesn't ask as well.
      if (key !== this.askKey && !(ask && r.front && !this.asking)) {
        this.askKey = key
        this.hooks.ask(ask)
      }
      this.news(r)
    } finally {
      this.ticking = false
    }
  }

  private callTick(call: NonNullable<DuetApp['calling']>, r: DuetRaw | null) {
    if (this.calling !== call) return
    if (r?.call) {
      call.live = true
      call.gone = 0
    } else {
      call.gone++
      // Two looks in a row without the call's End button (or 20 s without it ever coming up): it's over.
      if ((call.live && call.gone >= 2) || (!call.live && Date.now() - call.t0 > 20_000)) {
        this.calling = null
        this.seen = null
        call.on(null)
      }
      return
    }
    const later = duetMessages(r.items).filter((m) => !m.mine && (m.n ?? 0) > call.base)
    call.on({ live: true, muted: Boolean(r.muted), said: later.at(-1)?.text ?? '', ask: duetAsk(r.ask) })
  }

  /** Something Claude posted on its own (a job finished, a scheduled task): told once, never what you're reading there. */
  private news(r: DuetRaw) {
    if (this.asking || !r.running) return
    const list = duetMessages(r.items)
    const top = Math.max(0, ...list.map((m) => m.n ?? 0))
    if (!top) return
    // First look, you're in the app, or older messages were loaded (the places jump): just remember where the chat is.
    if (this.seen === null || r.front || top < this.seen || top - this.seen > 20) {
      this.seen = top
      this.fresh = ''
      return
    }
    if (top === this.seen || r.typing) return
    const text = list.filter((m) => !m.mine && (m.n ?? 0) > this.seen!).map((m) => m.text).join('\n\n')
    // Still being written: told once two looks agree.
    if (text !== this.fresh) return void (this.fresh = text)
    this.seen = top
    this.fresh = ''
    if (text && !looksInterim(text)) this.hooks.news(text)
  }
}
