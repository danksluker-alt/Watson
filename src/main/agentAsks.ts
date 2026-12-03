// What your AIs are waiting on you for: a question at the end of an answer, an approval prompt with
// the app's own Allow / Deny buttons, or a native Open dialog. Each becomes a card in Watson (the
// panel, the dashboard's AI agents tab, the tray), the pill turns to its attention tone with a count,
// a notification goes out when you aren't looking, and one short line is spoken when you aren't in
// the middle of something. One reminder at most, after 10 minutes (a notification only). Nothing is ever approved on its
// own: an app's button is pressed only after you picked exactly that button in Watson, and only for
// the version of the card you saw (its hash).
import type { DelegationData, Panel } from '@shared/types'
import { answerText, approvalStillShown, askHeadline, askKey, classifyAsk, needsReminder, REMIND_AFTER_MS, type AgentAsk, type AskAnswer, type AskRead } from '@shared/agentAsk'
import { payloadHash } from './approval'
import { askLine, type AskHooks } from './delegate'
import type { Helper } from './helper'
import type { PickOptions } from './library'
import type { Store } from './store'

const MAX = 12

type Deps = {
  store: Store
  helper: Helper
  /** Delivers words into the same chat of that agent (a reviewed hand-off, chat 'current'). */
  reply: (agentId: string, text: string) => Promise<DelegationData>
  pick: (o: PickOptions) => Promise<string[]>
  /** Speaks a line and shows its panel (or shows it only, when muted). */
  announce: (spoken: string, panel: Panel | null) => void
  /** Shows a panel without a word (Focus is on). */
  show: (panel: Panel) => void
  /** The user is talking with Watson, dictating or answering a card right now: no spoken alert (Watson
   *  merely speaking or thinking isn't this: the line waits for it to finish). */
  busy: () => boolean
  /** A Focus (Do Not Disturb) is on: nothing is spoken. */
  focusOn: () => boolean
  /** Watson's own window is in front: no notification needed. */
  looking: () => boolean
  notify: (title: string, body: string, onClick: () => void) => void
}

export type AskReply = AskAnswer | { type: 'file' } | { type: 'dismiss' }

export class AgentAsks implements AskHooks {
  private seq = 0
  /** Which app each ask lives in (for pressing its button or filling its dialog). */
  private bundles = new Map<string, string>()
  /** Reads in a row without an open approval's buttons: two mean it was answered in the app. */
  private misses = new Map<string, number>()
  /** Questions already raised per job (so the same prompt isn't raised twice). */
  private raised = new Map<string, Set<string>>()
  private timers = new Map<string, NodeJS.Timeout>()
  private picking = new Set<string>()

  constructor(private deps: Deps) {}

  private get list(): AgentAsk[] {
    return this.deps.store.state.asks
  }

  open(): AgentAsk[] {
    return this.list.filter((a) => a.state === 'open' || a.state === 'sending')
  }

  get(id: string): AgentAsk | undefined {
    return this.list.find((a) => a.id === id)
  }

  private set(id: string, patch: Partial<AgentAsk>) {
    const { store } = this.deps
    store.set({ asks: this.list.map((a) => (a.id === id ? { ...a, ...patch } : a)) })
    const next = this.get(id)
    // The card in the panel follows.
    const panel = store.state.panel
    if (next && panel?.blocks.some((b) => b.type === 'agentAsk' && b.data.id === id)) {
      store.set({ panel: { ...panel, blocks: panel.blocks.map((b) => (b.type === 'agentAsk' && b.data.id === id ? { type: 'agentAsk', data: next } : b)) } })
    }
    if (next && next.state !== 'open') {
      clearTimeout(this.timers.get(id))
      this.timers.delete(id)
    }
  }

  /** The card's panel: the hand-off and the question. */
  panelFor(a: AgentAsk, job?: DelegationData): Panel {
    const j = job ?? this.deps.store.state.jobs.find((x) => x.jobId === a.jobId)
    return { title: askHeadline(a), subtitle: a.kind === 'approval' ? undefined : a.question, blocks: [...(j ? [{ type: 'delegation' as const, data: j }] : []), { type: 'agentAsk', data: a }] }
  }

  raise(job: DelegationData, read: AskRead, spoken: string, panel: Panel, bundleId?: string) {
    const key = askKey(read)
    const seen = this.raised.get(job.jobId) ?? new Set<string>()
    if (seen.has(key)) return
    seen.add(key)
    this.raised.set(job.jobId, seen)
    const id = `q${Date.now().toString(36)}${++this.seq}`
    const ask: AgentAsk = {
      id,
      jobId: job.jobId,
      agentId: job.agentId,
      agent: job.agent,
      kind: read.kind,
      question: read.question,
      ...(read.options ? { options: read.options } : {}),
      ...(read.multiple ? { multiple: true } : {}),
      ...(read.buttons ? { buttons: read.buttons } : {}),
      ...(read.command ? { command: read.command } : {}),
      // What it's working on: the chat's title (a follow-up's own words are often just "2"), else the request's first line.
      ...((job.chat || job.prompt).trim() ? { task: (job.chat || job.prompt).trim().split('\n')[0].replace(/\s+/g, ' ').slice(0, 90) } : {}),
      hash: payloadHash({ jobId: job.jobId, kind: read.kind, question: read.question, options: read.options ?? null, buttons: read.buttons ?? null }),
      at: Date.now(),
      ...(job.chat ? { chat: job.chat } : {}),
      state: 'open',
    }
    if (bundleId) this.bundles.set(id, bundleId)
    // Open ones stay; answered ones make room.
    const kept = [...this.list, ask]
    while (kept.length > MAX) {
      const i = kept.findIndex((a) => a.state !== 'open' && a.state !== 'sending')
      kept.splice(i >= 0 ? i : 0, 1)
    }
    this.deps.store.set({ asks: kept })
    // What belonged to asks that made room (and to jobs no longer listed) goes too.
    const ids = new Set(kept.map((x) => x.id))
    for (const m of [this.bundles, this.misses]) for (const k of m.keys()) if (!ids.has(k)) m.delete(k)
    for (const [k, t] of this.timers) {
      if (ids.has(k)) continue
      clearTimeout(t)
      this.timers.delete(k)
    }
    const jobs = new Set(this.deps.store.state.jobs.map((j) => j.jobId))
    for (const k of this.raised.keys()) if (!jobs.has(k) && k !== job.jobId) this.raised.delete(k)
    console.log(`[watson] ${job.agent} is waiting on the user (${read.kind})`)
    const shown: Panel = { ...panel, blocks: [...panel.blocks.filter((b) => b.type !== 'choices'), { type: 'agentAsk', data: ask }] }
    this.alert(ask, spoken, shown)
    this.timers.set(
      id,
      setTimeout(() => this.remind(id), REMIND_AFTER_MS),
    )
  }

  /** Pill (through state), a notification when you aren't looking, one spoken line when you're free. */
  private alert(a: AgentAsk, spoken: string, panel: Panel, reminder = false) {
    const { deps } = this
    const headline = reminder ? `${a.agent} is still waiting on you` : askHeadline(a)
    if (!deps.looking()) deps.notify(headline, a.question, () => this.showAsk(a.id))
    // The reminder is the notification alone (the pill still shows it): nothing spoken twice.
    if (reminder || deps.busy()) return // the card waits in the pill; nothing said over the conversation
    if (deps.focusOn()) return deps.show(panel)
    deps.announce(spoken, panel)
  }

  private remind(id: string) {
    this.timers.delete(id)
    const a = this.get(id)
    if (!a || !needsReminder(a, Date.now())) return
    this.set(id, { reminded: true })
    this.alert({ ...a, reminded: true }, '', this.panelFor({ ...a, reminded: true }), true)
  }

  /** Tests: as if 10 minutes had passed for every open ask. */
  remindNow() {
    for (const a of this.open()) {
      this.set(a.id, { at: a.at - REMIND_AFTER_MS })
      clearTimeout(this.timers.get(a.id))
      this.remind(a.id)
    }
  }

  /** Brings a waiting question's card up in the panel (a notification click, the tray, the dashboard). */
  showAsk(id: string) {
    const a = this.get(id)
    if (!a) return
    this.deps.store.set({ panel: this.panelFor(a), expanded: true, tucked: false })
  }

  observe(job: DelegationData, bundleId: string, read: { reply: string; buttons: string[]; dialog: { kind: 'file'; title?: string } | null }) {
    const r = classifyAsk({ lines: read.reply.split('\n').slice(-12), buttons: read.buttons, dialog: read.dialog })
    const live = r && (r.kind === 'approval' || r.kind === 'file') ? r : null
    // An open approval whose buttons are gone (twice in a row): it was answered in the app itself.
    for (const a of this.open().filter((x) => x.jobId === job.jobId && (x.kind === 'approval' || x.kind === 'file') && x.state === 'open')) {
      if (live && askKey(live) === askKey(a)) {
        this.misses.delete(a.id)
        continue
      }
      const n = (this.misses.get(a.id) ?? 0) + 1
      this.misses.set(a.id, n)
      if (n >= 2) {
        this.misses.delete(a.id)
        this.set(a.id, { state: 'done', note: `Answered in ${a.agent}.` })
      }
    }
    if (!live) return
    const panel: Panel = { title: askHeadline({ agent: job.agent, kind: live.kind }), blocks: [{ type: 'delegation', data: job }] }
    this.raise(job, live, askLine(job.agent, live), panel, bundleId)
  }

  hasOpen(jobId: string): boolean {
    return this.list.some((a) => a.jobId === jobId && (a.state === 'open' || a.state === 'sending') && (a.kind === 'approval' || a.kind === 'file'))
  }

  moveOn(agentId: string) {
    for (const a of this.open().filter((x) => x.agentId === agentId && x.state === 'open' && x.kind !== 'approval' && x.kind !== 'file')) this.set(a.id, { state: 'done', note: 'You moved on.' })
  }

  finished(job: DelegationData, headline: string, spoken: string) {
    if (job.free || this.deps.looking()) return
    this.deps.notify(headline, spoken.slice(0, 180), () => {
      const panel = this.deps.store.state.panel
      if (!panel?.blocks.some((b) => b.type === 'delegation' && b.data.jobId === job.jobId)) {
        const j = this.deps.store.state.jobs.find((x) => x.jobId === job.jobId) ?? job
        this.deps.store.set({ panel: { title: `From ${j.agent}`, blocks: [{ type: 'delegation', data: j }] }, expanded: true, tucked: false })
      } else this.deps.store.set({ expanded: true, tucked: false })
    })
  }

  /**
   * An answer from the card or by voice. Counts only for the version on screen (`hash`). Returns a
   * short line saying what happened (for speech), honest about what couldn't be confirmed.
   */
  async respond(id: string, hash: string, answer: AskReply): Promise<string> {
    const a = this.get(id)
    if (!a || a.state !== 'open') return ''
    if (hash !== a.hash) {
      console.log('[watson] an answer for an older version of a question was refused')
      return ''
    }
    if (answer.type === 'dismiss') {
      this.set(id, { state: 'done', note: 'Dismissed. Answer it in the app when you like.' })
      return ''
    }
    const bundleId = this.bundles.get(id)
    if (answer.type === 'button') {
      // Only one of the agent's own buttons, exactly as shown on the card.
      if (a.kind !== 'approval' || !a.buttons?.includes(answer.label) || !bundleId) return ''
      this.set(id, { state: 'sending', note: `Pressing “${answer.label}” in ${a.agent}…` })
      try {
        // The prompt on screen must still be this one: a newer approval with the same buttons is not approved by this pick.
        const seen = await this.deps.helper.request<{ windows: { lines: string[]; buttons?: string[] }[] }>('ax.snapshot', { bundleId }, 12_000)
        if (!approvalStillShown(seen.windows ?? [], a, answer.label)) {
          const note = `${a.agent}'s approval isn't on screen as it was, so nothing was pressed. Answer it in ${a.agent}.`
          this.set(id, { state: 'failed', note })
          console.log('[watson] an approval button was not pressed: the prompt had changed')
          return note
        }
        const r = await this.deps.helper.request<{ pressed: boolean; gone: boolean }>('ax.press', { bundleId, label: answer.label }, 15_000)
        const note = r.gone ? `Pressed “${answer.label}” in ${a.agent}.` : `Pressed “${answer.label}” in ${a.agent}, but couldn't confirm it took.`
        this.set(id, { state: 'done', note })
        console.log(`[watson] pressed an approval button (${r.gone ? 'verified' : 'unverified'})`)
        return note
      } catch (e) {
        const note = e instanceof Error ? e.message : String(e)
        this.set(id, { state: 'failed', note })
        return note
      }
    }
    if (answer.type === 'file') {
      if (a.kind !== 'file' || !bundleId || this.picking.has(id)) return ''
      // One picker per card (a second click while it's open does nothing).
      this.picking.add(id)
      const [p] = await this.deps.pick({ title: `Choose the file for ${a.agent}` }).finally(() => this.picking.delete(id))
      // Answered in the app (or dismissed) while the picker was open: nothing is put in.
      if (!p || this.get(id)?.state !== 'open') return ''
      this.set(id, { state: 'sending', note: `Putting it into ${a.agent}'s dialog…` })
      try {
        const r = await this.deps.helper.request<{ done: boolean }>('ax.fileDialog', { bundleId, path: p }, 30_000)
        const name = p.split('/').pop()
        const note = r.done ? `Chose ${name} in ${a.agent}'s dialog.` : `Typed ${name} into ${a.agent}'s dialog, but couldn't confirm it was taken.`
        this.set(id, { state: 'done', note })
        return note
      } catch (e) {
        const note = e instanceof Error ? e.message : String(e)
        this.set(id, { state: 'failed', note })
        return note
      }
    }
    if (a.kind === 'approval' || a.kind === 'file') return ''
    const text = answerText(a, answer).trim()
    if (!text) return ''
    this.set(id, { state: 'sending', note: `Sending to ${a.agent}…` })
    try {
      await this.deps.reply(a.agentId, text)
      const note = `Sent “${text.length > 80 ? `${text.slice(0, 79)}…` : text}” to ${a.agent}.`
      this.set(id, { state: 'done', note })
      return `Okay, I told ${a.agent}.`
    } catch (e) {
      const note = e instanceof Error ? e.message : String(e)
      this.set(id, { state: 'failed', note })
      return note
    }
  }

  /**
   * The ask an answer is for: the one on screen, else the newest open one. For a spoken answer
   * (`recentOnly`) an older one off screen doesn't count: a "yes" an hour later is about something else.
   */
  target(recentOnly = false): AgentAsk | undefined {
    const panel = this.deps.store.state.panel
    const shown = panel?.blocks.find((b) => b.type === 'agentAsk' && b.data.state === 'open')
    if (shown?.type === 'agentAsk') return this.get(shown.data.id)
    const newest = [...this.open()].reverse().find((a) => a.state === 'open')
    return newest && (!recentOnly || Date.now() - newest.at < 15 * 60_000) ? newest : undefined
  }

  /** Between end-to-end scenarios: nothing carries over. */
  clear() {
    for (const t of this.timers.values()) clearTimeout(t)
    this.timers.clear()
    this.bundles.clear()
    this.misses.clear()
    this.raised.clear()
    this.deps.store.set({ asks: [] })
  }
}
