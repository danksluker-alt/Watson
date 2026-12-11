// Hand-offs: Watson types your request into another AI — a Mac app (Claude,
// ChatGPT) or a chat website in your browser (Grok, Gemini, Perplexity…) —
// the way a dictation tool would. It watches that window until the answer
// stops changing, then summarizes it for you. The work runs on that service's
// own account, plan and connectors, so a hand-off costs Watson only the summary.
//
// Every hand-off starts with something you said. Watson never loops on its own.
import type { AgentTarget, Block, CompareData, DelegationData, Panel } from '@shared/types'
import { classifyAsk, type AskRead } from '@shared/agentAsk'
import { SIZE_WARN, sizeLabel, type AttachedFile } from '@shared/files'
import fs from 'node:fs'
import { chatOptions, currentChat, decideAuto, RECENT_CHAT_MS, type ChatMode, type ChatRead, type RememberedChat } from './chats'
import { newText, replyFromWindows, type WindowRead, type WindowSnapshot } from './extract'
import { joinNames, withAttachment, type Attachment } from './handoffText'
import { handoffLooksRisky } from '@shared/handoffRisk'
import { clipSpoken, gist, isFiller, looksInterim, mentionsVisual } from '@shared/handoffReport'

export { joinNames }
import type { Helper } from './helper'
import { getSettings } from './settings'
import { askAgentCli } from './backgroundAi'
import { chromeAsk } from './chromeChat'
import { matchAgent, modesOf, withModes } from '@shared/aiApps'
import type { Store } from './store'
import { AwakeClock, type PendingHandoff, type PendingHandoffs } from './durableHandoffs'

/** What your AIs are waiting on you for (agentAsks.ts): questions, approvals, file dialogs, and alerts. */
export type AskHooks = {
  /** Every read of a watched agent's window: approval prompts and file dialogs show up here. */
  observe: (job: DelegationData, bundleId: string, read: WindowRead) => void
  /** The agent's answer asks the user something: the card, an alert and one spoken line. */
  raise: (job: DelegationData, ask: AskRead, spoken: string, panel: Panel) => void
  /** An answer or a new message that needs nothing from the user: a notification if they aren't looking. */
  finished: (job: DelegationData, headline: string, spoken: string) => void
  /** An approval or file dialog of this job is still waiting for the user. */
  hasOpen: (jobId: string) => boolean
  /** A new request went to this agent: what it asked before is moot. */
  moveOn: (agentId: string) => void
}

type Deps = {
  helper: Helper
  store: Store
  confirm: (title: string, body: string, actionLabel: string) => Promise<boolean>
  summarize: (agentName: string, prompt: string, reply: string) => Promise<{ spoken: string; panel: Panel | null }>
  compare: (prompt: string, answers: { agent: string; reply: string }[]) => Promise<{ spoken: string; takeaways: { agent: string; text: string }[] }>
  /** A finished comparison, for the history. */
  compared: (c: CompareData) => void
  announce: (spoken: string, panel: Panel | null) => void
  /** Something the user didn't ask Watson for (more posted later in a chat Watson used): the AI's logo for a moment,
   *  said only if they click it. Falls back to `announce`. */
  quiet?: (from: string, spoken: string, panel: Panel | null) => void
  /** An AI's answer came back: kept in the chat history and in Watson's short memory. */
  answered: (a: { agent: string; prompt: string; reply: string; spoken: string; panel: Panel | null }) => void
  /** A hand-off that failed (so a plain "try again" can run exactly it again). */
  failed?: (f: { agentId: string; prompt: string }) => void
  /** A job started for a purpose of its own (a recording's notes): it takes the answer as written,
   *  with no summary call, and says what to show and say. null = the usual summary. */
  takeAnswer?: (jobId: string, agent: string, reply: string) => Promise<{ spoken: string; panel: Panel } | null>
  /** Shows the "which chat?" card; resolves with the option picked, or null when it was dismissed. */
  chooseChat: (job: DelegationData, question: string, options: { title: string; detail?: string }[], speak: boolean, signal?: AbortSignal) => Promise<number | null>
  /** A request that wasn't sent stays in the pill as unsent words. */
  keepUnsent: (text: string) => void
  /**
   * An OK bound to the exact payload: resolves with the approved, frozen copy (an edit on the card
   * needs a new OK), or null. What is typed is that copy, never the text from before the edit.
   */
  approve?: <T extends { text: string }>(title: string, body: string, actionLabel: string, payload: T, extra?: { files?: AttachedFile[]; warning?: string; signal?: AbortSignal }) => Promise<T | null>
  /** Questions and approvals from the agent, and the alerts (optional: older callers and tests). */
  asks?: AskHooks
  /** Hand-offs waiting for an answer, written down so they survive a restart (durableHandoffs.ts). */
  pending?: PendingHandoffs
  /** Time that stops while the Mac sleeps. */
  clock?: AwakeClock
}

export type StartOptions = {
  /** The user read the exact text and pressed Send, so no second confirmation. */
  reviewed?: boolean
  /** Which chat: a new one, the current one, ask the user, or the dictation box's rule. */
  chat?: ChatMode
  /** Older callers: true = 'new', false = 'current'. */
  newChat?: boolean
  /** An earlier answer to pass along ("send that to Claude and…"). */
  attach?: Attachment
  /** A screenshot (JPEG, base64) of the window the user was looking at, pasted before the text. */
  screenshot?: { image: string; of: string }
  /** "Context about me: …" from Watson's Brain, added after the request (shown on the card as "+ context"). */
  context?: string
  /** Files pasted into the message box before the text. Personal files: always confirmed first. */
  files?: AttachedFile[]
  /** A chat picked by name on the dashboard (a Mac app's sidebar entry): opened and checked before typing. */
  chatTitle?: string
}

/** How long the helper may take to get an agent's box ready (a closed app is launched first). */
const SEND_DEADLINE_MS = 120_000

/** How long a plan-only reply ("I'll research this…") may sit still before Watson reports it anyway. */
const INTERIM_MS = Number(process.env.WATSON_INTERIM_MS) || 15 * 60_000
/** For a plain chat: its turn ended with a plan ("I will set that up now"); a moment more in case text follows. */
const INTERIM_CHAT_MS = 10_000

/** How long Watson keeps an eye on a chat after its answer (long agentic work, later questions). */
const WATCH_MS = 2 * 3600_000

/** "Send this to Claude with Resume.pdf?" */
const withFiles = (title: string, files?: AttachedFile[]) => (files?.length ? title.replace(/\?$/, ` with ${joinNames(files.map((f) => f.name))}?`) : title)
const bigFiles = (files?: AttachedFile[]) => {
  const big = (files ?? []).filter((f) => f.size > SIZE_WARN)
  return big.length ? `${joinNames(big.map((f) => `${f.name} (${sizeLabel(f.size)})`))} ${big.length > 1 ? 'are' : 'is'} over 25 MB: the app may not take ${big.length > 1 ? 'them' : 'it'}.` : undefined
}

/** One spoken line for a question an agent asked (the options themselves are on the card). */
export function askLine(agent: string, ask: AskRead): string {
  const q = ask.question.length <= 140 ? ask.question.replace(/[.?!]*$/, '?') : ''
  if (ask.kind === 'approval') {
    const said = ask.question.length <= 140 ? ask.question.replace(/([^.?!])$/, '$1.') : ''
    return `${agent} needs your approval${said ? `: ${said}` : '.'} Tap the button you want or say it.`
  }
  if (ask.kind === 'file') return `${agent} is asking for a file. I can pick it for you.`
  if (ask.kind === 'options') return `${agent} asks${q ? `: ${q}` : ' you to choose.'} Tap an option or say it.`
  return `${agent} asks: ${q || 'a question.'}`
}

/** The text typed into the agent: the request, an earlier answer passed along, then the context paragraph. */
const fullPrompt = (prompt: string, opts: StartOptions) => [withAttachment(prompt, opts.attach), opts.context].filter(Boolean).join('\n\n')

/** Where the text goes: a new chat, or the chat with this title (checked before anything is pasted). */
/** `url`: open this address (a website's remembered conversation) instead of the agent's start page. */
type ChatTarget = { newChat: boolean; openChat?: string; url?: string }

type HandOffOptions = {
  /** Opens this page instead of the agent's own (a website agent only). */
  url?: string
  /** Remember the chat for a follow-up (default true). */
  noteChat?: boolean
  /** Give up after this long (default 20 minutes). */
  timeoutMs?: number
  /** Return as soon as the reply so far satisfies this (a wall to skip, not an answer to wait for). */
  stopWhen?: (reply: string) => boolean
  /** The app the text went into. */
  sent?: (bundleId: string) => void
  /** How long a plan-only reply ("I'll search…") may sit still before it counts as the answer. */
  interimMs?: number
}

const hostOf = (url?: string) => {
  try {
    return url ? new URL(url).hostname.replace(/^www\./, '') : ''
  } catch {
    return ''
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
/** How long (awake) a request may stay unseen, with no answer and no sign of work, before Watson says it didn't go through. */
const NOT_SEEN_MS = Number(process.env.WATSON_NOT_SEEN_MS) || 75_000

/** An enabled agent (or a mode of one, like Claude Duet) by id, name or another name people say. */
export function findAgent(idOrName: string): AgentTarget | undefined {
  return matchAgent(withModes(getSettings().agents), idOrName)
}

export class Delegations {
  private seq = 0
  /** Typing goes into one app at a time; waiting for answers happens side by side. */
  private sending: Promise<unknown> = Promise.resolve()
  /** The chat Watson last used with each agent (title read after its answer), in memory only. */
  private lastChat = new Map<string, RememberedChat>()
  /** The last answer each AI gave through its command-line tool (memory only): a follow-up carries it along. */
  private background = new Map<string, { prompt: string; reply: string; at: number }>()
  /** Jobs whose request already went to an AI in the background (not called off by stopping Watson's turn). */
  private asking = new Set<string>()
  /** Screenshots waiting to be pasted, by job. Never in the store, history or log. */
  private images = new Map<string, string>()

  /** Bumped by `cancelAll`: work started before it stops quietly (nothing more is typed or announced). */
  private gen = 0
  /** Jobs called off before they were typed ("stop", Esc during the turn that started them). */
  private called = new Set<string>()
  /** Jobs whose text is being typed into the app right now (ax.send in flight). */
  private typing = new Set<string>()
  /** Which app each job's text went into (for watching it after the answer). */
  private sentTo = new Map<string, string>()
  /** The chat Watson keeps an eye on per agent after an answer (one per agent; a new request replaces it). */
  private watchers = new Map<string, { jobId: string; stop: () => void }>()
  /** Cards (the Send confirmation, the chat picker) a job is waiting on: aborted when it's called off, so the card goes too. */
  private cards = new Map<string, AbortController>()
  private clock: AwakeClock

  constructor(private deps: Deps) {
    this.clock = deps.clock ?? new AwakeClock()
  }

  /** An OK for exactly this text; without `approve` (older callers), the plain confirm. */
  private async approveText<T extends { text: string }>(title: string, body: string, label: string, payload: T, extra?: { files?: AttachedFile[]; warning?: string; signal?: AbortSignal }): Promise<T | null> {
    if (this.deps.approve) return this.deps.approve(title, body, label, payload, extra)
    return (await this.deps.confirm(title, body, label)) ? payload : null
  }

  /** One controller for the cards of these jobs (a group shares one Send card). */
  private cardSignal(jobIds: string[]): AbortSignal {
    const ac = new AbortController()
    for (const id of jobIds) this.cards.set(id, ac)
    return ac.signal
  }

  private dropCards(jobIds: string[]) {
    for (const id of jobIds) this.cards.delete(id)
  }

  /** Stops keeping an eye on an agent's chat (a new request to it, or everything stopping). */
  private stopWatching(agentId?: string) {
    for (const [id, w] of [...this.watchers]) {
      if (agentId && id !== agentId) continue
      this.watchers.delete(id)
      w.stop()
    }
  }

  /**
   * Calls off a hand-off that hasn't been typed yet (the turn that started it was stopped). One
   * that is already in the agent's window keeps going: its answer is still read.
   */
  cancelJob(jobId: string): boolean {
    const j = this.job(jobId)
    // Being typed right now: too late to call off (it would come back as "waiting" anyway).
    // Asked in the background already: like a typed one, it carries on (Esc on Watson's voice mustn't lose it).
    if (!j || !['confirming', 'choosing', 'sending'].includes(j.status) || this.typing.has(jobId) || this.asking.has(jobId)) return false
    this.called.add(jobId)
    this.update(jobId, { status: 'failed', error: 'Cancelled' })
    // Its Send card or chat picker goes away too (nothing left to answer).
    this.cards.get(jobId)?.abort()
    return true
  }

  /**
   * The toolbox's Stop: calls off a hand-off not yet typed (cancelJob), or stops waiting for one that was (its answer is
   * no longer read or announced; nothing is typed into the AI's window). Never touches the user's own coding agents.
   */
  stopJob(jobId: string): boolean {
    if (this.cancelJob(jobId)) return true
    const j = this.job(jobId)
    if (!j || !['sending', 'waiting', 'reading'].includes(j.status) || this.typing.has(jobId)) return false
    this.called.add(jobId)
    this.asking.delete(jobId)
    // A background CLI (claude -p, codex exec…) or an API call answering it runs on this signal: stop it too, else it
    // went on for up to 5 minutes after Stop.
    // (Only its own signal: a group's jobs share one, and the others keep going.)
    const ac = this.cards.get(jobId)
    if (ac && ![...this.cards].some(([id, c]) => id !== jobId && c === ac)) ac.abort()
    this.update(jobId, { status: 'failed', error: 'Stopped' })
    this.stopWatching(j.agentId)
    return true
  }

  /**
   * Stops every hand-off still running: queued ones are never typed, waiting ones stop reading and
   * nothing more is announced. `forget` also drops the remembered chats (finished jobs stay listed).
   * (Used between end-to-end scenarios.)
   */
  cancelAll(forget: boolean, opts: { keepPending?: boolean } = {}) {
    this.gen++
    this.sending = Promise.resolve()
    this.images.clear()
    for (const ac of new Set(this.cards.values())) ac.abort()
    this.cards.clear()
    const jobs = this.deps.store.state.jobs.map((j) => (j.status === 'done' || j.status === 'failed' ? j : { ...j, status: 'failed' as const, error: 'Cancelled', endedAt: Date.now() }))
    this.deps.store.set({ jobs })
    if (forget) this.lastChat.clear()
    if (!opts.keepPending) this.deps.pending?.clear()
    this.stopWatching()
  }

  private stale(gen: number) {
    return gen !== this.gen
  }

  private oneAtATime<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.sending.then(fn, fn)
    this.sending = run.catch(() => undefined)
    return run
  }

  private update(jobId: string, patch: Partial<DelegationData>) {
    const { store } = this.deps
    if (patch.status === 'done' || patch.status === 'failed') {
      patch = { endedAt: Date.now(), ...patch }
      this.deps.pending?.remove(jobId)
    }
    store.set({ jobs: store.state.jobs.map((j) => (j.jobId === jobId ? { ...j, ...patch } : j)) })
    // Keep a delegation card in the panel in sync too.
    const panel = store.state.panel
    if (panel?.blocks.some((b) => b.type === 'delegation' && b.data.jobId === jobId)) {
      const job = store.state.jobs.find((j) => j.jobId === jobId)
      if (job) {
        store.set({
          panel: { ...panel, blocks: panel.blocks.map((b) => (b.type === 'delegation' && b.data.jobId === jobId ? { type: 'delegation', data: job } : b)) },
        })
      }
    }
  }

  private job(id: string) {
    return this.deps.store.state.jobs.find((j) => j.jobId === id)
  }

  private newJobs(agents: AgentTarget[], prompt: string, needsConfirm: boolean, extra: Partial<DelegationData>): DelegationData[] {
    const jobs = agents.map(
      (agent): DelegationData => ({
        jobId: `job${Date.now().toString(36)}${++this.seq}`,
        agentId: agent.id,
        agent: agent.name,
        prompt,
        status: needsConfirm ? 'confirming' : 'sending',
        startedAt: Date.now(),
        ...extra,
      }),
    )
    // Only finished jobs are trimmed: one still working (Claude Duet browsing for 15 minutes) is never dropped from the
    // list, or its updates, approvals and Stop would have nowhere to go.
    const keep = Math.max(5, jobs.length + 2)
    const all = [...this.deps.store.state.jobs, ...jobs]
    const over = all.length - keep
    let dropped = 0
    const kept = over > 0 ? all.filter((j) => !(dropped < over && (j.status === 'done' || j.status === 'failed') && ++dropped)) : all
    this.deps.store.set({ jobs: kept })
    return jobs
  }

  private preflight(agentId: string): AgentTarget {
    const agent = findAgent(agentId)
    if (!agent) throw new Error(`No enabled agent called ${agentId}. Turn it on in Settings → Agents.`)
    if (!this.deps.helper.ready) throw new Error('Hand-offs need the voice helper running (npm run helper).')
    return agent
  }

  /** Returns a short note for the model; the job continues in the background. */
  async start(agentId: string, prompt: string, sensitive: boolean, opts: StartOptions = {}): Promise<{ note: string; job: DelegationData }> {
    const agent = this.preflight(agentId)
    // Only the user's own words decide whether to ask first, not the answer passed along. Personal
    // files going to an AI app are always shown first.
    const needsConfirm = Boolean(opts.files?.length) || (!opts.reviewed && (sensitive || handoffLooksRisky(prompt) || getSettings().confirmHandoffs))
    const chat: ChatMode = opts.chat ?? (opts.newChat === false ? 'current' : 'new')
    this.stopWatching(agent.id)
    this.deps.asks?.moveOn(agent.id)
    const [job] = this.newJobs([agent], prompt, needsConfirm, {
      ...(opts.attach ? { attachedFrom: opts.attach.from } : {}),
      ...(opts.screenshot ? { screenshot: { of: opts.screenshot.of } } : {}),
      ...(opts.context ? { context: opts.context } : {}),
      ...(opts.files?.length ? { files: opts.files.map((f) => ({ ...f })) } : {}),
    })
    if (opts.screenshot) this.images.set(job.jobId, opts.screenshot.image)
    void this.runOne(job.jobId, agent, fullPrompt(prompt, opts), needsConfirm, chat, { shown: prompt, speakPick: !opts.reviewed, chatTitle: opts.chatTitle })
    const extra = [opts.attach ? `together with ${opts.attach.from}'s earlier answer` : '', opts.screenshot ? `with a screenshot of ${opts.screenshot.of}` : '', opts.files?.length ? `with ${joinNames(opts.files.map((f) => f.name))} attached` : ''].filter(Boolean).join(' and ')
    const note = needsConfirm
      ? `Not sent yet: nothing has been typed into ${agent.name}. Watson is showing the request${opts.files?.length ? ` and the file${opts.files.length > 1 ? 's' : ''} (${joinNames(opts.files.map((f) => f.name))})` : ''} with a Send button in its own panel. Ask the user to say "send" or press Send there.`
      : chat === 'ask'
        ? `Not typed yet: if ${agent.name} has chats to choose from, Watson shows them and asks the user which one (a new chat, the open one, or a recent one); nothing is sent until they pick. Just say you'll hand it to ${agent.name}${extra ? ` ${extra}` : ''}; Watson asks about the chat itself.`
        : `Sent to ${agent.name}${extra ? ` ${extra}` : ''}${chat === 'current' ? ', in the same chat' : ''}. Its answer will be summarized for the user when it arrives. Just tell them you've handed it to ${agent.name}.`
    return { note, job }
  }

  /** The same request to several AIs at once; their answers are compared when all are in. */
  async startGroup(agentIds: string[], prompt: string, sensitive: boolean, opts: StartOptions = {}): Promise<{ note: string; jobs: DelegationData[] }> {
    const agents = [...new Map(agentIds.map((id) => this.preflight(id)).map((a) => [a.id, a])).values()]
    if (agents.length < 2) {
      const { note, job } = await this.start(agents[0]?.id ?? agentIds[0], prompt, sensitive, opts)
      return { note, jobs: [job] }
    }
    const needsConfirm = Boolean(opts.files?.length) || (!opts.reviewed && (sensitive || handoffLooksRisky(prompt) || getSettings().confirmHandoffs))
    const groupId = `grp${Date.now().toString(36)}${++this.seq}`
    for (const a of agents) {
      this.stopWatching(a.id)
      this.deps.asks?.moveOn(a.id)
    }
    const jobs = this.newJobs(agents, prompt, needsConfirm, { groupId, ...(opts.attach ? { attachedFrom: opts.attach.from } : {}), ...(opts.context ? { context: opts.context } : {}), ...(opts.files?.length ? { files: opts.files.map((f) => ({ ...f })) } : {}) })
    void this.runGroup(groupId, jobs, agents, prompt, fullPrompt(prompt, opts), needsConfirm)
    const names = joinNames(agents.map((a) => a.name))
    const note = needsConfirm
      ? `Not sent yet: Watson is showing the request with a Send button. Ask the user to say "send" or press Send.`
      : `Sent to ${names}. When they've all answered, Watson compares the answers for the user. Just tell them you've asked ${names} and will compare.`
    return { note, jobs }
  }

  /** Hand-offs in the last half hour, for the model to choose between the same chat and a new one. */
  recentContext(now = Date.now()): string {
    const seen = new Map<string, string>()
    for (const j of [...this.deps.store.state.jobs].reverse()) {
      if (j.status === 'failed' || !j.startedAt || now - j.startedAt > RECENT_CHAT_MS || seen.has(j.agentId) || j.groupId) continue
      const mins = Math.max(1, Math.round((now - j.startedAt) / 60_000))
      const title = this.lastChat.get(j.agentId)?.title
      seen.set(j.agentId, `${j.agent} ${mins} min ago${title ? `, chat “${title.replace(/[()“”]/g, '').slice(0, 60)}”` : ''}`)
    }
    return seen.size ? `Recent hand-offs: ${[...seen.values()].join('; ')}.` : ''
  }

  /** The browser a web agent lives in. */
  private async browser(): Promise<string> {
    return getSettings().browserBundleId || (await this.deps.helper.request<{ bundleId: string }>('browser.default').then((r) => r.bundleId).catch(() => ''))
  }

  /** A picture of the AI's window (Screen Recording; nothing comes forward), or null when it can't be taken. */
  private async windowPicture(agent: AgentTarget): Promise<Block | null> {
    try {
      const bundleId = agent.kind === 'web' ? await this.browser() : agent.bundleId
      if (!bundleId) return null
      const r = await this.deps.helper.request<{ image?: string }>('screen.capture', { bundleId, maxSide: 1600, quality: 0.8 }, 15_000)
      return r.image ? { type: 'image', data: { src: `data:image/jpeg;base64,${r.image}`, caption: `${agent.name}’s window` } } : null
    } catch (e) {
      console.log(`[watson] no picture of ${agent.name}'s window: ${e instanceof Error ? e.message.slice(0, 80) : e}`)
      return null
    }
  }

  /** The dashboard's list of an AI's chats (read-only; nothing comes forward or is pressed). */
  async chatsOf(agentId: string): Promise<{ chats: { title: string; current?: boolean }[]; note?: string }> {
    const agent = findAgent(agentId)
    if (!agent) return { chats: [], note: 'This AI is turned off in Settings.' }
    if (agent.mode) return { chats: [], note: `${agent.name} works in one place of its own: there are no chats to pick.` }
    if (!this.deps.helper.ready) return { chats: [], note: 'Reading chats needs the voice helper running.' }
    const read = await this.readChats(agent).catch(() => null)
    if (!read) return { chats: [], note: agent.kind === 'web' ? `Open ${agent.name} in your browser to see its chats here.` : `Open the ${agent.name} app to see its chats here.` }
    const titles = new Map<string, { title: string; current?: boolean }>()
    for (const c of read.chats) if (c.title.trim() && !titles.has(c.title)) titles.set(c.title, { title: c.title, ...(c.current ? { current: true } : {}) })
    if (read.current && !titles.has(read.current)) titles.set(read.current, { title: read.current, current: true })
    return { chats: [...titles.values()].slice(0, 40) }
  }

  /** The agent's open chat and recent chats (read-only). For a website, only if its page is in front. */
  private async readChats(agent: AgentTarget): Promise<ChatRead | null> {
    const bundleId = agent.kind === 'web' ? await this.browser() : agent.bundleId
    if (!bundleId) return null
    const r = await this.deps.helper.request<{ current: string | null; chats?: { title: string; current?: boolean }[]; mode?: string | null; url?: string }>('ax.chats', { bundleId }, 12_000)
    if (agent.kind === 'web') {
      const host = hostOf(agent.url)
      if (!host || !hostOf(r.url).endsWith(host)) return null
    }
    return { current: r.current ?? null, chats: r.chats ?? [], mode: r.mode ?? null, ...(agent.kind === 'web' && r.url ? { url: r.url } : {}) }
  }

  /** Decides the chat, asking the user when needed. Null: nothing is to be sent. */
  private async resolveChat(jobId: string, agent: AgentTarget, mode: ChatMode, shown: string, speakPick: boolean, gen = this.gen): Promise<ChatTarget | null> {
    const remembered = this.lastChat.get(agent.id)
    const chatMode = agent.chatMenu?.[agent.chatMenu.length - 1]
    // A place inside the app (Claude Duet) has one box of its own: no chats to pick from.
    if (agent.mode) return { newChat: true }
    if (mode === 'new') return { newChat: true }
    // The same conversation: the one Watson used last (opened again if the user moved on), else whatever is open.
    if (mode === 'current' && agent.kind === 'app') return { newChat: false, openChat: remembered && Date.now() - remembered.at < 12 * 3600_000 ? remembered.title : undefined }
    const read = await this.readChats(agent).catch(() => null)
    // Cancelled while reading the chats: no picker, nothing kept or sent.
    if (this.stale(gen)) return null
    if (mode === 'current') return this.sameWebChat(read, remembered)
    if (mode === 'auto') {
      const d = decideAuto(remembered, read, Date.now(), chatMode)
      if (d === 'current' && remembered) return agent.kind === 'web' ? this.sameWebChat(read, remembered) : { newChat: false, openChat: remembered.title }
      if (d === 'new') return { newChat: true }
    }
    // A website's remembered chat can only be opened while its page is in front.
    const { options, picks } = chatOptions(read, { chatMode, remembered: agent.kind === 'web' && !read ? undefined : remembered?.title })
    if (options.length < 2) return { newChat: true }
    this.update(jobId, { status: 'choosing' })
    const job = this.job(jobId)
    const i = job ? await this.deps.chooseChat(job, `Which ${agent.name} chat?`, options, speakPick, this.cards.get(jobId)?.signal) : null
    // Everything stopped while the picker was up: nothing is kept or sent. (A job called off with
    // its turn comes back as no pick: its words wait in the pill, and runOne sends nothing.)
    if (this.stale(gen)) return null
    const pick = i === null ? undefined : picks[i]
    if (!pick) {
      this.update(jobId, { status: 'failed', error: 'Not sent: no chat was picked. Your words are kept in the pill.' })
      this.deps.keepUnsent(shown)
      return null
    }
    return pick.kind === 'new' ? { newChat: true } : { newChat: false, openChat: pick.title }
  }

  /**
   * A website's same conversation. Typed into the front tab only when that tab is the agent's own site
   * (`read` is null otherwise); else its remembered address is opened again; else a new chat. Never
   * into whatever page happens to be in front (a Slack or Gmail tab would get the words and the Return).
   */
  private sameWebChat(read: ChatRead | null, remembered: RememberedChat | undefined): ChatTarget {
    if (read) return { newChat: false }
    if (remembered?.url && Date.now() - remembered.at < 12 * 3600_000) return { newChat: true, url: remembered.url }
    return { newChat: true }
  }

  /** After an answer: remember which chat it was, so a follow-up can go back to it. */
  private async noteChat(agent: AgentTarget, target: ChatTarget, at: number, retry = true, gen = this.gen, jobId?: string) {
    if (this.stale(gen)) return
    const read = await this.readChats(agent).catch(() => null)
    if (this.stale(gen)) return
    const title = currentChat(read, agent.chatMenu?.[agent.chatMenu.length - 1]) ?? target.openChat
    const newer = (this.lastChat.get(agent.id)?.at ?? 0) > at
    if (newer) return // a later hand-off to this agent already noted its chat
    // A website: its address is what opens that conversation again (the title may not be readable).
    // The request is filed under the chat it ended up in (the dashboard groups an AI's requests by chat).
    if (title && jobId && !this.job(jobId)?.chat) this.update(jobId, { chat: title })
    if (agent.kind === 'web' && read?.url) return void this.lastChat.set(agent.id, { title: title ?? '', at, url: read.url })
    if (title) return void this.lastChat.set(agent.id, { title, at })
    // A new chat may get its title a moment after the answer; until then don't point at an older chat.
    this.lastChat.delete(agent.id)
    if (retry) setTimeout(() => void this.noteChat(agent, target, at, false, gen, jobId), 3000)
  }

  private async snapshot(bundleId: string): Promise<WindowSnapshot[]> {
    const r = await this.deps.helper.request<{ windows: WindowSnapshot[] }>('ax.snapshot', { bundleId }, 12_000)
    return r.windows ?? []
  }

  /** Types the request into the agent and waits for its whole answer. */
  private async handOff(jobId: string, agent: AgentTarget, prompt: string, target: ChatTarget, opts: HandOffOptions = {}, gen = this.gen): Promise<string> {
    const { helper, store } = this.deps
    const sentAt = Date.now()
    const { sentTo, before } = await this.oneAtATime(async () => {
      // Cancelled while waiting its turn: never typed.
      if (this.stale(gen) || this.called.has(jobId)) throw new Error('Cancelled')
      const settings = getSettings()
      this.update(jobId, { status: 'sending' })
      const act = store.activity(agent.kind === 'web' ? `Opening ${agent.name} in your browser` : `Opening ${agent.name} and typing your request`)
      try {
        // What was on screen before, so the reply can be told apart from old text.
        const readFrom = agent.kind === 'web' ? await this.browser() : (agent.bundleId ?? '')
        const before = readFrom ? await this.snapshot(readFrom).catch(() => [] as WindowSnapshot[]) : []
        let sentTo: string
        // Re-checked here: cancelled during the snapshot above means it's never typed.
        if (this.stale(gen) || this.called.has(jobId)) throw new Error('Cancelled')
        this.typing.add(jobId)
        try {
          const image = this.images.get(jobId)
          const files = this.job(jobId)?.files ?? []
          // Checked right before pasting: a file moved or deleted since the OK is never replaced by another.
          const gone = files.filter((f) => !fs.existsSync(f.path))
          if (gone.length) throw new Error(`${joinNames(gone.map((f) => f.name))} isn't there any more, so nothing was sent.`)
          const r = await helper.request<{ bundleId: string; imageAttached?: boolean; filesAttached?: number }>(
            'ax.send',
            {
              bundleId: agent.kind === 'app' ? agent.bundleId : undefined,
              url: agent.kind === 'web' ? (target.url ?? opts.url ?? agent.url) : undefined,
              browser: settings.browserBundleId,
              newChat: target.newChat,
              openChat: target.newChat ? undefined : target.openChat,
              chatMenu: agent.kind === 'app' ? agent.chatMenu : undefined,
              // Claude Duet: switched to (and checked) before anything is typed. A plain Claude hand-off
              // goes out of it first, so it never lands there by mistake.
              ...(agent.kind === 'app' && agent.mode ? { mode: agent.mode } : {}),
              ...(modesOf(agent).length ? { avoidPlaces: modesOf(agent).map((m) => m.place) } : {}),
              text: prompt,
              ...(image ? { image } : {}),
              ...(files.length ? { files: files.map((f) => f.path) } : {}),
              submit: true,
              returnFocus: settings.returnFocusAfterHandoff,
              // Past this the helper types nothing; Watson waits a little longer than that, so it
              // never reports a failure for text that then arrives anyway.
              deadlineMs: Date.now() + SEND_DEADLINE_MS,
            },
            SEND_DEADLINE_MS + 25_000, // a closed app is launched first
          )
          this.images.delete(jobId)
          sentTo = r.bundleId || readFrom
          this.sentTo.set(jobId, sentTo)
          const shot = this.job(jobId)?.screenshot
          this.update(jobId, {
            ...(target.openChat && !target.newChat ? { chat: target.openChat } : {}),
            ...(shot ? { screenshot: { ...shot, attached: r.imageAttached !== false } } : {}),
            // The helper sends nothing unless every file showed up in the box.
            ...(files.length ? { files: files.map((f) => ({ ...f, attached: (r.filesAttached ?? 0) >= files.length })) } : {}),
          })
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e)
          throw new Error(/front/i.test(msg) && agent.kind === 'app' ? `Couldn't open ${agent.name}. Is the app installed?` : msg)
        } finally {
          this.typing.delete(jobId)
        }
        store.finishActivity(act, 'done', `Sent to ${agent.name}`)
        return { sentTo, before }
      } catch (e) {
        store.finishActivity(act, 'error')
        throw e
      }
    })
    if (this.stale(gen)) throw new Error('Cancelled')
    this.update(jobId, { status: 'waiting' })
    // Written down until the answer is read, so it survives the Mac sleeping or Watson restarting.
    const j = this.job(jobId)
    if (j && !j.free && opts.noteChat !== false) this.deps.pending?.add({ jobId, agentId: agent.id, agent: agent.name, prompt: j.prompt, typed: prompt, bundleId: sentTo, sentAt, ...(j.chat ? { chat: j.chat } : {}) })
    opts.sent?.(sentTo)
    // Agent modes (Claude Duet) post a plan, go quiet without a Stop button while they browse, then answer: a
    // plan-only reply waits up to 15 minutes. A chat's finished message is its turn: only a short grace.
    const reply = await this.waitForReply(jobId, sentTo, before, prompt, agent.name, { interimMs: agent.mode ? INTERIM_MS : INTERIM_CHAT_MS, ...opts }, gen)
    this.update(jobId, { status: 'reading', reply })
    if (opts.noteChat !== false) await this.noteChat(agent, target, sentAt, true, gen, jobId)
    return reply
  }

  // ---- Free answers (freeAnswers.ts): a simple question typed into a free AI website ----

  /** A hand-off card for a free question (no confirmation: it only asks a public chat site something). */
  freeJob(agent: AgentTarget, shown: string): DelegationData {
    return this.newJobs([agent], shown, false, { free: true })[0]
  }

  /** The same job, now trying another site. */
  retarget(jobId: string, agent: AgentTarget) {
    this.update(jobId, { agentId: agent.id, agent: agent.name, status: 'sending', reply: undefined, error: undefined })
  }

  finishJob(jobId: string, patch: Partial<DelegationData>) {
    this.update(jobId, patch)
  }

  jobById(jobId: string): DelegationData | undefined {
    return this.job(jobId)
  }

  /** Types into a new chat and waits for the answer; also says which app it went to (for its Copy button). */
  async askOnce(jobId: string, agent: AgentTarget, prompt: string, opts: Omit<HandOffOptions, 'sent' | 'noteChat'> = {}): Promise<{ reply: string; sentTo: string }> {
    if (!this.deps.helper.ready) throw new Error('Free answers need the voice helper running.')
    let sentTo = ''
    const reply = await this.handOff(jobId, agent, prompt, { newChat: true }, { ...opts, noteChat: false, sent: (b) => (sentTo = b) })
    return { reply, sentTo }
  }

  private async runOne(jobId: string, agent: AgentTarget, prompt: string, needsConfirm: boolean, chat: ChatMode, opts: { shown: string; speakPick: boolean; chatTitle?: string }) {
    const gen = this.gen
    const signal = this.cardSignal([jobId])
    try {
      if (needsConfirm) {
        const shot = this.job(jobId)?.screenshot
        // The OK is for exactly this text; an edit on the card needs a new OK, and the edited text is what's typed.
        const files = this.job(jobId)?.files
        const approved = await this.approveText(
          withFiles(shot ? `Send this to ${agent.name} with a screenshot of ${shot.of}?` : `Send this to ${agent.name}?`, files),
          prompt,
          'Send',
          { agent: agent.id, text: prompt, ...(files?.length ? { files: files.map((f) => f.path) } : {}) },
          { ...(files?.length ? { files, warning: bigFiles(files) } : {}), signal },
        )
        if (!approved || this.called.has(jobId)) {
          // A No on the Send card (or the turn was stopped): nothing was typed.
          this.update(jobId, { status: 'failed', error: 'Cancelled: nothing was typed.' })
          console.log(`[watson] outcome: hand-off to ${agent.name} not sent (${this.called.has(jobId) ? 'the turn was stopped' : 'the Send card was declined'})`)
          return
        }
        if (approved.text !== prompt) this.update(jobId, { prompt: approved.text })
        prompt = approved.text
      }
      // In the background when the AI has its own command-line tool here (Claude Code, Codex, Gemini CLI): nothing opens
      // and nothing is typed into an app or a browser you may be using. A plain request (no screenshot, no files, no chat
      // picked by name, not an agent mode) goes there when it starts something new, or follows up on an earlier background
      // answer from the same AI (that exchange goes along, since the CLI keeps no chat). A failure says so and opens
      // nothing: the app is never taken over behind your back ("try again" runs it again).
      const named = opts.chatTitle?.trim()
      // A second account of an AI website ("ChatGPT (work)"): in Chrome, in the tab signed in with that account, in the
      // background (chromeChat.ts). It opens a window only to sign in; a failure says what to do and types nothing else.
      if (agent.kind === 'web' && agent.account && !this.stale(gen) && !this.called.has(jobId)) {
        const act = this.deps.store.activity(`Asking ${agent.name} in the background`)
        this.update(jobId, { status: 'sending', via: 'in Chrome, in the background' })
        this.asking.add(jobId)
        try {
          const text = await chromeAsk(agent.account, prompt, named ?? this.lastChat.get(agent.id)?.title, signal)
          this.asking.delete(jobId)
          this.deps.store.finishActivity(act, 'done', `${agent.name} answered`)
          if (this.stale(gen) || this.called.has(jobId)) return
          this.update(jobId, { status: 'reading', reply: text, via: 'in Chrome, in the background' })
          console.log(`[watson] hand-off to ${agent.name} answered in Chrome in the background`)
          await this.finish(jobId, agent, prompt, text, gen)
        } catch (e) {
          this.asking.delete(jobId)
          this.deps.store.finishActivity(act, 'error')
          if (this.stale(gen) || this.called.has(jobId)) return
          const why = (e instanceof Error ? e.message : String(e)).slice(0, 400)
          console.warn(`[watson] ${agent.name} in Chrome: ${why.slice(0, 120)}`)
          this.update(jobId, { status: 'failed', error: why })
          this.deps.failed?.({ agentId: agent.id, prompt })
          this.deps.announce(why, null)
        }
        return
      }
      const prior = this.background.get(agent.id)
      const followUp = Boolean(prior && Date.now() - prior.at < 30 * 60_000 && (chat === 'current' || chat === 'auto'))
      const plain = !this.images.has(jobId) && !this.job(jobId)?.files?.length && !named && !agent.mode && (chat === 'new' || (chat === 'auto' && !this.lastChat.get(agent.id)) || followUp)
      if (plain && getSettings().backgroundHandoffs !== false && !this.stale(gen) && !this.called.has(jobId)) {
        const act = this.deps.store.activity(`Asking ${agent.name} in the background`)
        // "sending" until it answers; already asked, so stopping Watson's own turn doesn't call it off (cancelJob).
        this.update(jobId, { status: 'sending', via: 'in the background' })
        this.asking.add(jobId)
        const asked = followUp && prior ? `Earlier you were asked:\n${prior.prompt.slice(0, 2000)}\n\nYou answered:\n${prior.reply.slice(0, 6000)}\n\nNow: ${prompt}` : prompt
        let r: Awaited<ReturnType<typeof askAgentCli>> = null
        try {
          r = await askAgentCli(agent.id, asked, signal)
          // No CLI or API here after all: the app hand-off below, which a stop can still call off.
          if (!r) this.asking.delete(jobId)
        } catch (e) {
          this.asking.delete(jobId)
          this.deps.store.finishActivity(act, 'error')
          if (this.stale(gen) || this.called.has(jobId)) return
          const why = (e instanceof Error ? e.message : String(e)).slice(0, 200)
          console.warn(`[watson] background hand-off to ${agent.name} failed: ${why}`)
          this.update(jobId, { status: 'failed', error: why })
          this.deps.failed?.({ agentId: agent.id, prompt })
          this.deps.announce(`${agent.name} didn't answer in the background (${why.replace(/[.\s]+$/, '')}). Nothing was opened on your screen. Say try again, or ask me to use the ${agent.name} app.`, null)
          return
        }
        if (r) {
          this.asking.delete(jobId)
          this.deps.store.finishActivity(act, 'done', `${agent.name} answered`)
          if (this.stale(gen) || this.called.has(jobId)) return
          this.background.set(agent.id, { prompt, reply: r.text, at: Date.now() })
          this.update(jobId, { status: 'reading', reply: r.text, via: r.via })
          console.log(`[watson] hand-off to ${agent.name} answered in the background (${r.via})`)
          await this.finish(jobId, agent, prompt, r.text, gen)
          return
        }
        // No command-line tool for this AI here: the usual hand-off.
        this.update(jobId, { via: undefined })
        this.deps.store.finishActivity(act, 'done')
      }
      // A chat in the app is used now: later follow-ups go there, not to an old background exchange.
      this.background.delete(agent.id)
      // A chat picked by name (a Mac app's sidebar entry): the helper opens it and checks its title, or types nothing.
      const target = named && agent.kind === 'app' && !agent.mode ? { newChat: false, openChat: named } : await this.resolveChat(jobId, agent, chat, opts.shown, opts.speakPick, gen)
      if (!target || this.stale(gen) || this.called.has(jobId)) return
      const reply = await this.handOff(jobId, agent, prompt, target, {}, gen)
      await this.finish(jobId, agent, prompt, reply, gen)
      // Stopped meanwhile: its chat isn't watched either.
      if (!this.called.has(jobId)) this.watch(jobId, agent, prompt, reply, gen)
    } catch (e) {
      if (this.stale(gen)) return
      const message = e instanceof Error ? e.message : String(e)
      if (message === 'Cancelled' && this.called.has(jobId)) return
      this.update(jobId, { status: 'failed', error: message })
      if (message !== 'Cancelled') this.deps.failed?.({ agentId: agent.id, prompt })
      this.deps.announce(`The hand-off to ${agent.name} didn't work. ${message}`, null)
    } finally {
      this.images.delete(jobId)
      this.called.delete(jobId)
      this.dropCards([jobId])
    }
  }

  /**
   * After a restart: a hand-off that was typed but not yet answered. Watson only reads the agent's
   * window again (the answer may already be there); it never types the request a second time.
   */
  resume(r: PendingHandoff) {
    const agent = findAgent(r.agentId)
    if (this.job(r.jobId)) return
    // The agent was turned off since: let the note go instead of reading it on every start.
    if (!agent) return void this.deps.pending?.remove(r.jobId)
    const job: DelegationData = { jobId: r.jobId, agentId: r.agentId, agent: r.agent, prompt: r.prompt, status: 'waiting', startedAt: r.sentAt, resumed: true, ...(r.chat ? { chat: r.chat } : {}) }
    this.deps.store.set({ jobs: [...this.deps.store.state.jobs, job].slice(-Math.max(5, this.deps.store.state.jobs.length + 1)) })
    const gen = this.gen
    void (async () => {
      try {
        const reply = await this.waitForReply(r.jobId, r.bundleId, [], r.typed, r.agent, { requireFound: true }, gen)
        if (this.stale(gen)) return
        this.update(r.jobId, { status: 'reading', reply })
        await this.finish(r.jobId, agent, r.typed, reply, gen)
      } catch (e) {
        if (this.stale(gen)) return
        // Stopped from the toolbox: nothing to say.
        if (this.called.delete(r.jobId)) return
        const message = e instanceof Error ? e.message : String(e)
        this.update(r.jobId, { status: 'failed', error: message })
        this.deps.announce(`I couldn't read ${r.agent}'s answer after the restart. Open ${r.agent} to see it.`, null)
      } finally {
        this.called.delete(r.jobId)
      }
    })()
  }

  /** Marks a job resumed (shown again as "Waiting for …" after the Mac woke up). */
  markResumed() {
    const { store } = this.deps
    if (!store.state.jobs.some((j) => j.status === 'waiting')) return
    store.set({ jobs: store.state.jobs.map((j) => (j.status === 'waiting' ? { ...j, resumed: true } : j)) })
  }

  /**
   * The answer asks the user something it can answer on a card without a model call: a numbered
   * choice, or a short question. Then that card, one spoken line and an alert (true); otherwise the
   * usual summary (false).
   */
  private askLocally(jobId: string, agent: AgentTarget, prompt: string, reply: string, gen: number): boolean {
    const hooks = this.deps.asks
    const ask = hooks ? classifyAsk({ lines: reply.split('\n') }) : null
    if (!hooks || !ask || this.stale(gen)) return false
    if (ask.kind !== 'options' && reply.length > 700) return false
    const spoken = askLine(agent.name, ask)
    this.update(jobId, { status: 'done', summary: spoken })
    const job = this.job(jobId)
    if (!job) return false
    const panel: Panel = { title: `${agent.name} asks`, subtitle: ask.question, blocks: [{ type: 'delegation', data: job }] }
    this.deps.answered({ agent: agent.name, prompt, reply, spoken, panel })
    hooks.raise(job, ask, spoken, panel)
    return true
  }

  /** The answer is in: summarize it, show it and say it. */
  private async finish(jobId: string, agent: AgentTarget, prompt: string, reply: string, gen: number) {
    const { store } = this.deps
    // Stopped (the toolbox's Stop, or everything called off) while the answer was being read: nothing is announced and
    // the job keeps its "Stopped" (a late "done" used to overwrite it and Watson said the answer anyway).
    const off = () => this.stale(gen) || this.called.has(jobId)
    if (off()) return
    const taken = this.deps.takeAnswer ? await this.deps.takeAnswer(jobId, agent.name, reply).catch((e) => {
      console.warn('[watson] taking the answer failed:', e instanceof Error ? e.message.slice(0, 160) : e)
      return null
    }) : null
    if (taken) {
      if (off()) return
      this.update(jobId, { status: 'done', summary: taken.spoken })
      this.deps.answered({ agent: agent.name, prompt, reply, spoken: taken.spoken, panel: taken.panel })
      const job = this.job(jobId)
      if (job) this.deps.asks?.finished(job, `${agent.name} finished`, taken.spoken)
      this.deps.announce(taken.spoken, taken.panel)
      return
    }
    if (this.askLocally(jobId, agent, prompt, reply, gen)) return
    let read: string | null = store.activity(`Reading ${agent.name}'s answer`)
    try {
      const r = await this.deps.summarize(agent.name, prompt, reply)
      // Only the important part is said; the whole answer is on the panel and the dashboard.
      const spoken = clipSpoken(r.spoken)
      const panel = r.panel
      store.finishActivity(read, 'done')
      read = null
      if (off()) return
      this.update(jobId, { status: 'done', summary: spoken })
      const job = this.job(jobId)
      // Options to tap go back to this agent, in the same conversation.
      const extra = (panel?.blocks ?? []).map((b) => (b.type === 'choices' ? { ...b, data: { ...b.data, agentId: agent.id, agent: agent.name } } : b))
      // A chart, screenshot or picture in the answer: a picture of the AI's window to look at (shown only).
      const picture = agent.kind === 'app' && mentionsVisual(reply) ? await this.windowPicture(agent) : null
      if (off()) return
      const blocks: Block[] = [...(job ? [{ type: 'delegation' as const, data: job }] : []), ...extra, ...(picture ? [picture] : [])]
      const shown: Panel = { title: panel?.title ?? `From ${agent.name}`, subtitle: panel?.subtitle, blocks }
      this.deps.answered({ agent: agent.name, prompt, reply, spoken, panel: shown })
      const noShot = job?.screenshot?.attached === false ? `I couldn't attach the screenshot, so ${agent.name} only got the text. ` : ''
      // A long answer that ends in a question the summary didn't turn into options: a card for it too.
      const ask = this.deps.asks && !extra.some((b) => b.type === 'choices') ? classifyAsk({ lines: reply.split('\n') }) : null
      if (ask && job && this.deps.asks) return this.deps.asks.raise(job, ask, `${noShot}${agent.name} answered. ${spoken}`, shown)
      if (job) this.deps.asks?.finished(job, `${agent.name} finished`, spoken)
      this.deps.announce(`${noShot}${agent.name} answered. ${spoken}`, shown)
    } catch (e) {
      if (read) store.finishActivity(read, 'error')
      if (this.stale(gen) || read === null) throw e
      if (this.called.has(jobId)) return
      // Only the summary failed (the budget, the network): the answer itself is in, so show it as it is.
      console.warn('[watson] summary failed; showing the answer as written:', e instanceof Error ? e.message.slice(0, 160) : e)
      this.update(jobId, { status: 'done' })
      const job = this.job(jobId)
      const shown: Panel = { title: `From ${agent.name}`, blocks: [...(job ? [{ type: 'delegation' as const, data: job }] : []), { type: 'text', markdown: reply }] }
      const spoken = `${agent.name} answered. I couldn't summarize it, so it's on screen as written.`
      this.deps.answered({ agent: agent.name, prompt, reply, spoken, panel: shown })
      this.deps.announce(spoken, shown)
    }
  }

  private async runGroup(groupId: string, jobs: DelegationData[], agents: AgentTarget[], shownPrompt: string, prompt: string, needsConfirm: boolean) {
    const { store } = this.deps
    const gen = this.gen
    const names = joinNames(agents.map((a) => a.name))
    if (needsConfirm) {
      const files = jobs[0]?.files
      const ids = jobs.map((j) => j.jobId)
      const signal = this.cardSignal(ids)
      const approved = await this.approveText(withFiles(`Send this to ${names}?`, files), prompt, 'Send to all', { agents: agents.map((a) => a.id), text: prompt, ...(files?.length ? { files: files.map((f) => f.path) } : {}) }, { ...(files?.length ? { files, warning: bigFiles(files) } : {}), signal }).finally(() => this.dropCards(ids))
      if (!approved || jobs.some((j) => this.called.has(j.jobId))) {
        for (const j of jobs) this.update(j.jobId, { status: 'failed', error: 'Cancelled' })
        return
      }
      prompt = approved.text
      // An edit on the shared card is what each job sent (their own pages show it).
      for (const j of jobs) this.update(j.jobId, { prompt })
    }
    const run = (j: DelegationData, i: number) =>
      this.handOff(j.jobId, agents[i], prompt, { newChat: true }, {}, gen).then(
        (reply) => ({ agent: agents[i].name, jobId: j.jobId, reply }),
        (e: unknown) => {
          // Called off (the turn was stopped, or Stop on this one): not a failure to report, and its "Stopped" stays.
          if (this.called.has(j.jobId)) return { agent: agents[i].name, jobId: j.jobId, reply: '', cancelled: true }
          this.update(j.jobId, { status: 'failed', error: e instanceof Error ? e.message : String(e) })
          return null
        },
      )
    // Apps answer side by side. Websites share one browser whose front tab is the only one Watson can read, so they go
    // one after another (two at once both read the last tab opened: one AI's answer twice, the other's never).
    let webChain: Promise<unknown> = Promise.resolve()
    const results = await Promise.all(
      jobs.map((j, i) => {
        if (agents[i].kind !== 'web') return run(j, i)
        const p = webChain.then(() => run(j, i))
        webChain = p
        return p
      }),
    )
    for (const j of jobs) this.called.delete(j.jobId)
    if (this.stale(gen)) return
    const answered = results.filter((r): r is NonNullable<typeof r> => Boolean(r?.reply.trim()))
    const cancelled = new Set(results.filter((r) => r && 'cancelled' in r).map((r) => r!.agent))
    // Everything was called off: say nothing (never "None of them answered" right after you said stop).
    if (!answered.length && cancelled.size) return
    const failed = agents.filter((a) => !answered.some((r) => r.agent === a.name) && !cancelled.has(a.name)).map((a) => a.name)
    const missing = failed.length ? ` ${joinNames(failed)} didn't answer.` : ''
    let read: string | null = null
    try {
      if (!answered.length) {
        this.deps.announce(`None of ${names} answered.${failed.length ? ' Check that the apps are open and signed in.' : ''}`, null)
        return
      }
      read = store.activity(answered.length > 1 ? `Comparing ${joinNames(answered.map((r) => r.agent))}` : `Reading ${answered[0].agent}'s answer`)
      const { spoken: said, takeaways } =
        answered.length > 1
          ? await this.deps.compare(shownPrompt, answered.map(({ agent, reply }) => ({ agent, reply })))
          : await this.deps.summarize(answered[0].agent, shownPrompt, answered[0].reply).then((r) => ({ spoken: r.spoken, takeaways: [{ agent: answered[0].agent, text: r.spoken }] }))
      const spoken = clipSpoken(said, 50, 3)
      store.finishActivity(read, 'done')
      read = null
      for (const r of answered) this.update(r.jobId, { status: 'done', summary: takeaways.find((t) => t.agent === r.agent)?.text })
      const data: CompareData = {
        groupId,
        prompt: shownPrompt,
        jobs: jobs.map((j) => this.job(j.jobId) ?? j),
        verdict: spoken,
        takeaways,
      }
      this.deps.compared(data)
      const panel: Panel = { title: `${joinNames(answered.map((r) => r.agent))} compared`, subtitle: shownPrompt, blocks: [{ type: 'compare', data }] }
      this.deps.answered({ agent: joinNames(answered.map((r) => r.agent)), prompt: shownPrompt, reply: answered.map((r) => `${r.agent}: ${r.reply.slice(0, 700)}`).join('\n\n'), spoken, panel })
      this.deps.announce(`${spoken}${missing}`, { title: `${joinNames(answered.map((r) => r.agent))} compared`, subtitle: shownPrompt, blocks: [{ type: 'compare', data }] })
    } catch (e) {
      if (read) store.finishActivity(read, 'error')
      const message = e instanceof Error ? e.message : String(e)
      for (const r of answered) this.update(r.jobId, { status: 'done' })
      this.deps.announce(`The answers are in, but I couldn't compare them. ${message}`, null)
    }
  }

  /**
   * After an answer, Watson keeps an eye on that chat (cheap window reads, slower and slower while
   * nothing changes; no model calls): long agentic work can ask for approval or post more later.
   * Something new that settles is read like an answer. Ends after WATCH_MS of awake time, when a new
   * request goes to the agent, or when everything stops.
   */
  private watch(jobId: string, agent: AgentTarget, typed: string, delivered: string, gen: number) {
    const bundleId = this.sentTo.get(jobId)
    const job = this.job(jobId)
    if (!bundleId || !job || job.free || job.groupId || !this.deps.asks || this.stale(gen)) return
    this.stopWatching(agent.id)
    let stopped = false
    const stop = () => {
      stopped = true
      if (this.job(jobId)?.watchingUntil) this.update(jobId, { watchingUntil: undefined })
    }
    this.watchers.set(agent.id, { jobId, stop })
    this.update(jobId, { watchingUntil: Date.now() + WATCH_MS })
    const clock = this.clock
    const poll = Number(process.env.WATSON_POLL_MS) || 2000
    const base = Math.max(poll, Number(process.env.WATSON_POLL_MS) ? poll : 3000)
    const max = Math.max(base, Number(process.env.WATSON_POLL_MS) ? poll * 4 : 30_000)
    void (async () => {
      const started = clock.now()
      let wait = base
      let last = delivered
      let candidate = ''
      let since = 0
      while (!stopped && !this.stale(gen) && clock.now() - started < WATCH_MS) {
        await sleep(wait)
        if (stopped || this.stale(gen)) break
        if (clock.asleep || this.typing.size) continue
        let windows: WindowSnapshot[]
        try {
          windows = await this.snapshot(bundleId)
        } catch {
          wait = Math.min(max, wait * 2)
          continue
        }
        const read = replyFromWindows([], windows, typed)
        // The chat isn't on screen (the user opened another one): look less often.
        if (!read.found) {
          wait = Math.min(max, wait * 2)
          continue
        }
        const j = this.job(jobId)
        if (j) this.deps.asks?.observe(j, bundleId, read)
        const fresh = newText(last, read.reply)
        if (!fresh) {
          wait = Math.min(max, Math.round(wait * 1.6))
          continue
        }
        // Something new: read again soon, until it stops changing.
        wait = base
        if (read.reply !== candidate) {
          candidate = read.reply
          since = clock.now()
          continue
        }
        if (read.busy || clock.now() - since < Math.max(2.5 * poll, 4000) || this.deps.asks?.hasOpen(jobId)) continue
        last = read.reply
        candidate = ''
        await this.deliverNew(jobId, agent, typed, read.reply, fresh, gen).catch((e) => console.warn('[watson] a new message could not be read:', e instanceof Error ? e.message.slice(0, 120) : e))
      }
      if (this.watchers.get(agent.id)?.jobId === jobId) this.watchers.delete(agent.id)
      if (!stopped) stop()
    })()
  }

  /** A new message in a watched chat: a question gets its card; anything else is told like an answer. */
  private async deliverNew(jobId: string, agent: AgentTarget, typed: string, whole: string, fresh: string, gen: number) {
    if (this.stale(gen)) return
    this.update(jobId, { reply: whole })
    if (this.askLocally(jobId, agent, typed, fresh, gen)) return
    // Progress chatter ("Searching the web…") stays on the dashboard: nothing is said or shown.
    if (isFiller(fresh)) return
    // You're in that AI's app yourself (carrying on the chat there): you can see it; Watson stays out of it.
    if (agent.kind === 'app' && agent.bundleId && this.deps.helper.ready) {
      const front = await this.deps.helper.request<{ bundleId?: string }>('frontmost', {}, 3000).catch(() => null)
      if (front?.bundleId === agent.bundleId) return
    }
    // Not something the user just asked for: a short gist (no model call); the whole message is on the panel.
    const spoken = gist(fresh)
    const panel: Panel = { blocks: [{ type: 'text', markdown: fresh }] }
    if (this.stale(gen)) return
    this.update(jobId, { summary: spoken })
    const job = this.job(jobId)
    if (!job) return
    const extra = (panel?.blocks ?? []).map((b) => (b.type === 'choices' ? { ...b, data: { ...b.data, agentId: agent.id, agent: agent.name } } : b))
    const shown: Panel = { title: `New from ${agent.name}`, subtitle: panel?.subtitle, blocks: [{ type: 'delegation', data: job }, ...extra] }
    this.deps.answered({ agent: agent.name, prompt: typed, reply: fresh, spoken, panel: shown })
    // Quiet news is the AI's logo in the pill, nothing more (no notification on top of it).
    if (!this.deps.quiet) this.deps.asks?.finished(job, `${agent.name} sent you a message`, spoken)
    if (this.deps.quiet) this.deps.quiet(agent.name, `${agent.name} sent a new message. ${spoken}`, shown)
    else this.deps.announce(`${agent.name} sent a new message. ${spoken}`, shown)
  }

  private async waitForReply(jobId: string, bundleId: string, before: WindowSnapshot[], prompt: string, agentName: string, opts: HandOffOptions & { requireFound?: boolean } = {}, gen = this.gen): Promise<string> {
    const clock = this.clock
    // Awake time: a night's sleep doesn't use up the 20 minutes.
    const started = clock.now()
    let last = ''
    let stableSince = clock.now()
    let failures = 0
    let polls = 0
    let seen = false
    const poll = Number(process.env.WATSON_POLL_MS) || 2000
    const limit = opts.timeoutMs ?? 20 * 60_000
    while (clock.now() - started < limit) {
      await sleep(poll)
      if (this.stale(gen) || this.called.has(jobId)) throw new Error('Cancelled')
      // Asleep: nothing to read. Just after waking, windows can be slow to answer: don't count that.
      if (clock.asleep) continue
      // Another job is typing (the helper reads and types one at a time): wait instead of queueing
      // reads that would time out behind it and be counted as this job failing.
      if (this.typing.size) continue
      let windows: WindowSnapshot[]
      try {
        windows = await this.snapshot(bundleId)
        failures = 0
      } catch (e) {
        if (!clock.waking() && !this.typing.size && ++failures > 5) throw e
        continue
      }
      polls++
      const read = replyFromWindows(before, windows, prompt)
      const { reply, busy, found } = read
      // An approval prompt or a file dialog while it works: a card for the user right away.
      const watched = this.job(jobId)
      if (found && watched && !watched.free) this.deps.asks?.observe(watched, bundleId, read)
      // Waiting on the user (an approval): not finished, however long it sits still.
      const held = this.deps.asks?.hasOpen(jobId) ?? false
      // Verified: the request itself is on screen in the agent's window.
      if (found && !seen) {
        seen = true
        this.update(jobId, { verified: true })
        console.log(`[watson] outcome: hand-off to ${agentName} done (verified: the request is in its window)`)
      } else if (!seen && polls === 6) {
        this.update(jobId, { verified: false })
        console.log(`[watson] outcome: hand-off to ${agentName} unverified (the request wasn't seen in its window yet)`)
      }
      // Nothing at all after a while awake: the request isn't in its window, no answer has started and the
      // agent isn't working (no Stop button). It most likely never went out: say so now, not in 20 minutes.
      if (!seen && !reply && !busy && !held && !opts.requireFound && clock.now() - started >= NOT_SEEN_MS) {
        throw new Error(`I typed it into ${agentName}, but the request doesn't show there and nothing has started, so it probably wasn't sent. Check ${agentName}, or ask me to try again.`)
      }
      // After a restart only a reply under our own request counts (the window has other chats too). Once the request
      // has been seen, a read without it is another tab or app (the user switched away): never taken as the answer.
      if ((opts.requireFound || seen) && !found) continue
      // A free site's "limit reached" or "sign in" wall: no need to wait for it to settle.
      if (reply && !busy && opts.stopWhen?.(reply)) return reply
      if (reply !== last) {
        last = reply
        stableSince = clock.now()
        if (reply) this.update(jobId, { status: 'waiting', reply: reply.slice(-600) })
        continue
      }
      const stableFor = clock.now() - stableSince
      if (held) continue
      // Only a plan or a progress note so far ("Okay, I'll search for the deals…"): agent modes say that, go
      // quiet while they browse, then answer. That's not the answer: keep waiting (nothing is said meanwhile).
      const interim = Boolean(reply) && looksInterim(reply)
      if (interim && stableFor < (opts.interimMs ?? INTERIM_MS)) continue
      if (reply && !busy && stableFor >= Math.max(2.5 * poll, 4000)) return reply
      // Still "busy" with nothing new for a long while: the Stop button may be stuck on screen. A
      // minute was too short for agents running tools quietly (coding tasks).
      if (reply && stableFor >= 4 * 60_000) return reply
    }
    if (last) return last
    // Never seen in the window and no answer: say so honestly instead of "it didn't answer".
    if (!seen) throw new Error(`I typed it into ${agentName}, but couldn't confirm it went through, and no answer came.`)
    throw new Error(`${agentName} didn't answer within ${Math.round(limit / 60_000)} minutes.`)
  }
}
