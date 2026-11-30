// Free answers: an easy, low-stakes question (homework, a definition, "explain…", summarizing the
// screen's text) is typed into a free AI chat website the user has turned on (ChatGPT, Gemini,
// Perplexity, Copilot) instead of going to Watson's own model. A site that shows its free limit,
// a sign-in wall or an error is set aside for a while and the next one is tried (at most three);
// if none can answer, Watson's own model does. The answer is shown as the site wrote it (copied
// with the site's own Copy button when it has one, so math keeps its LaTeX); Watson speaks its
// first sentence itself, so a free answer costs no API call at all.
import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import type { AgentTarget, DelegationData, Panel, SheetItem } from '@shared/types'
import { FREE_PROVIDERS, FREE_URLS, freePrompt, sheetKind, sheetRoute, spokenLead, type SheetRoute } from '@shared/freeAnswer'
import type { Delegations } from './delegate'
import { copiedMatches, detectLimit, ERROR_COOLDOWN } from './freeLimits'
import type { Helper } from './helper'
import { getSettings } from './settings'

type Deps = {
  delegations: Delegations
  helper: Helper
  /** Says the answer and shows its panel (or queues it while Watson is busy). */
  announce: (spoken: string, panel: Panel | null) => void
  /** Slides an answer into the side sheet; returns its id. */
  openSheet: (item: Omit<SheetItem, 'id' | 'at'>) => string
  /** Keeps the answer in the history and in Watson's short memory. */
  answered: (a: { provider: string; question: string; markdown: string; spoken: string; panel: Panel }) => void
  /** No free site could answer: Watson's own model takes the question. */
  fallback: (question: string, why: string) => void
}

export type FreeAsk = {
  /** What the user asked (shown as the sheet's title, and typed into the site). */
  question: string
  /** The screen's text, when the question is about it ("summarize what's on my screen"). */
  screen?: { text: string; of: string }
  /** "Show it on the side" / "keep it in the panel". */
  hint?: SheetRoute | null
}

type Cooldowns = Record<string, { until: number; reason: string }>

const MAX_TRIES = 3
/** A free site that hasn't answered by then is set aside (it's an easy question). */
const ANSWER_TIMEOUT = 150_000

/** The enabled agents that are free chat sites, in the user's order (Settings → Advanced). */
export function freeAgents(): AgentTarget[] {
  const s = getSettings()
  const order = [...new Set([...(s.freeProviders ?? []), ...FREE_PROVIDERS])].filter((id) => (FREE_PROVIDERS as readonly string[]).includes(id))
  return order.map((id) => s.agents.find((a) => a.id === id && a.enabled)).filter((a): a is AgentTarget => Boolean(a))
}

export class FreeAnswers {
  private cool: Cooldowns = {}
  private loaded = false

  constructor(private deps: Deps) {}

  private file() {
    return path.join(app.getPath('userData'), 'free-cooldowns.json')
  }

  private load() {
    if (this.loaded) return
    this.loaded = true
    try {
      this.cool = JSON.parse(fs.readFileSync(this.file(), 'utf8')) as Cooldowns
    } catch {
      this.cool = {}
    }
  }

  private save() {
    try {
      fs.writeFileSync(this.file(), JSON.stringify(this.cool, null, 2), { mode: 0o600 })
    } catch (e) {
      console.warn('[watson] could not save free-site cooldowns:', e instanceof Error ? e.message : e)
    }
  }

  private setAside(agent: AgentTarget, until: number, reason: string) {
    this.cool[agent.id] = { until, reason }
    this.save()
    console.log(`[watson] free answers: ${agent.name} ${reason}; set aside until ${new Date(until).toLocaleTimeString()}`)
  }

  /** Free sites that can be tried now (turned on, not cooling down). */
  providers(now = Date.now()): AgentTarget[] {
    this.load()
    return freeAgents().filter((a) => (this.cool[a.id]?.until ?? 0) <= now)
  }

  /** On in Settings, the helper is running, and at least one site isn't set aside. */
  available(): boolean {
    return getSettings().freeAnswers && this.deps.helper.ready && this.providers().length > 0
  }

  /** Starts asking in the background. Returns the first site tried and its hand-off card. */
  ask(q: FreeAsk): { provider: AgentTarget; job: DelegationData } {
    const sites = this.providers().slice(0, MAX_TRIES)
    if (!sites.length) throw new Error('No free AI website is available right now.')
    const job = this.deps.delegations.freeJob(sites[0], q.question)
    void this.run(job.jobId, sites, q)
    return { provider: sites[0], job }
  }

  private async run(jobId: string, sites: AgentTarget[], q: FreeAsk) {
    const { delegations, helper } = this.deps
    const prompt = freePrompt(q.question, q.screen)
    const skipped: { agent: AgentTarget; why: string }[] = []
    for (const [i, agent] of sites.entries()) {
      if (i > 0) delegations.retarget(jobId, agent)
      try {
        const { reply, sentTo } = await delegations.askOnce(jobId, agent, prompt, {
          url: agent.kind === 'web' ? FREE_URLS[agent.id] : undefined,
          timeoutMs: ANSWER_TIMEOUT,
          stopWhen: (r) => Boolean(detectLimit(r)),
        })
        const wall = detectLimit(reply)
        if (wall) {
          this.setAside(agent, wall.until, wall.reason)
          skipped.push({ agent, why: wall.reason })
          continue
        }
        if (!reply.trim()) {
          this.setAside(agent, Date.now() + ERROR_COOLDOWN, 'gave no answer')
          skipped.push({ agent, why: 'gave no answer' })
          continue
        }
        const markdown = await this.copied(sentTo, reply)
        return this.present(jobId, agent, q, markdown, skipped)
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e)
        // Called off (Esc, a test reset): not the site's fault, and nothing more is tried or paid for.
        if (msg === 'Cancelled') return console.log('[watson] free answers: cancelled')
        console.warn(`[watson] free answers: ${agent.name} failed: ${msg.slice(0, 200)}`)
        // Couldn't type (no message box: a sign-in page, a closed browser) or it never answered.
        // Its Mac app isn't there (uninstalled since setup): its website instead, once.
        if (agent.kind === 'app' && /couldn.t open|installed/i.test(msg) && FREE_URLS[agent.id] && !sites.some((x) => x.kind === 'web' && x.id === agent.id)) {
          sites.splice(i + 1, 0, { ...agent, kind: 'web', url: FREE_URLS[agent.id], bundleId: undefined })
          continue
        }
        const why = /message box|signed in/i.test(msg) ? 'wants you to sign in' : /didn't answer/i.test(msg) ? 'took too long' : "couldn't be reached"
        this.setAside(agent, Date.now() + ERROR_COOLDOWN, why)
        skipped.push({ agent, why })
        if (!helper.ready) break
      }
    }
    const names = skipped.map((s) => s.agent.name)
    const why = skipped.length === 1 ? `${names[0]} ${skipped[0].why}.` : `The free AI websites couldn't answer (${skipped.map((s) => `${s.agent.name} ${s.why}`).join('; ')}).`
    delegations.finishJob(jobId, { status: 'failed', error: why })
    this.deps.fallback(q.question, why)
  }

  /**
   * The answer as the site wrote it: its Copy button puts Markdown (with LaTeX) on the clipboard,
   * which the helper reads and then puts the user's own clipboard back. The window's text is used
   * when there's no such button or the copy doesn't look like the answer on screen.
   */
  private async copied(bundleId: string, onScreen: string): Promise<string> {
    if (!bundleId) return onScreen
    try {
      const r = await this.deps.helper.request<{ text?: string | null; label?: string }>('ax.copyLast', { bundleId, front: true, returnFocus: getSettings().returnFocusAfterHandoff }, 12_000)
      const text = (r.text ?? '').replace(/\r/g, '').trim()
      if (text && copiedMatches(onScreen, text)) return text
      if (text) console.log('[watson] free answers: the copied text did not match the answer on screen; using the window text')
    } catch (e) {
      console.log(`[watson] free answers: no copy button (${(e instanceof Error ? e.message : String(e)).slice(0, 80)}); using the window text`)
    }
    return onScreen
  }

  private present(jobId: string, agent: AgentTarget, q: FreeAsk, markdown: string, skipped: { agent: AgentTarget; why: string }[]) {
    const { delegations } = this.deps
    const route = sheetRoute(markdown, q.hint)
    const title = q.question.length > 90 ? `${q.question.slice(0, 88).replace(/\s+\S*$/, '')}…` : q.question
    const lead = spokenLead(markdown)
    const before = skipped.length ? `${skipped[skipped.length - 1].agent.name} ${skipped[skipped.length - 1].why}, so I asked ${agent.name}. ` : ''
    let panel: Panel
    let spoken: string
    if (route === 'side') {
      const kind = sheetKind(markdown)
      const id = this.deps.openSheet({ title, provider: agent.name, markdown, kind })
      panel = { title, subtitle: `${agent.name} · free`, blocks: [{ type: 'sheet', data: { id, title, provider: agent.name, kind } }] }
      spoken = `${before}${lead || `${agent.name} answered.`} The ${kind.toLowerCase()} is on the right.`
    } else {
      panel = { title, subtitle: `${agent.name} · free`, blocks: [{ type: 'text', markdown }] }
      spoken = `${before}${spokenLead(markdown, 320) || `${agent.name} answered.`}`
    }
    delegations.finishJob(jobId, { status: 'done', reply: markdown, summary: lead })
    console.log(`[watson] free answer from ${agent.name}: ${markdown.length} characters, shown ${route === 'side' ? 'on the side' : 'in the panel'}`)
    this.deps.answered({ provider: agent.name, question: q.question, markdown, spoken, panel })
    this.deps.announce(spoken, panel)
  }
}
