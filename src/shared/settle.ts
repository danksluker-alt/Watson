// Notes on the notch that go away by themselves. "Claude is working" is news for a few seconds; after that the notch rests
// again, with your agents one click away (a small green dot on the one at work). What needs you (a question, an OK) never
// settles. Pure (tests/settle.test.ts): main keeps the clock (`UIState.settled`), so the notch and the dashboard's tab
// always agree.
import { PARTNER_HOME, PARTNERS, type PartnerId } from './partner.ts'
import type { UIState } from './types'

type S = Pick<UIState, 'coding' | 'agentTalk' | 'jobs' | 'partners'>
export type SettleNote = { id: string; ms: number }

/** How long each kind stays before the notch rests again. */
export const SETTLE_MS = { working: 6000, answer: 60_000, unread: 30_000 }

// One coding chat is news once: a new message in the same chat (yours) never brings its note back.
export const codingNote = (id: string) => `coding:${id}`
export const talkNote = (at: number, answered: boolean) => `talk:${at}:${answered ? 'a' : 'w'}`
export const jobNote = (id: string) => `job:${id}`
export const unreadNote = (id: string, n: number) => `unread:${id}:${n}`

const running = (status: string) => ['sending', 'waiting', 'reading'].includes(status)

/** Every note up now that should go away by itself, and after how long. */
export function settling(s: S): SettleNote[] {
  const out: SettleNote[] = []
  for (const c of s.coding?.sessions ?? []) if (c.working && !c.waiting) out.push({ id: codingNote(c.id), ms: SETTLE_MS.working })
  const t = s.agentTalk
  if (t && !t.open && (t.step === 'sending' || t.step === 'working')) out.push({ id: talkNote(t.at, false), ms: SETTLE_MS.working })
  if (t && !t.open && t.step === 'answered') out.push({ id: talkNote(t.at, true), ms: SETTLE_MS.answer })
  for (const j of s.jobs ?? []) if (running(j.status)) out.push({ id: jobNote(j.jobId), ms: SETTLE_MS.working })
  for (const p of s.partners ?? []) if (p.unread && !p.open) out.push({ id: unreadNote(p.id, p.unread), ms: SETTLE_MS.unread })
  return out
}

/** A note leaves once everything it's about has settled (a new chat among old ones shows it again, for its own moment). */
export const isSettled = (ids: string[] | undefined, settled: readonly string[] | undefined) => Boolean(ids?.length && settled?.length && ids.every((i) => settled.includes(i)))

/** Which of your agents are at work now (the green dot on their logo): asked through Watson, or your own coding chats. */
export function busyAgents(s: S): Set<string> {
  const mine = (s.partners ?? []).map((p) => p.id)
  const out = new Set<string>()
  // An app's work shows on that app's agent, else on the one that lives in it (Claude's on Claude Duet).
  const app = (id: string) => {
    const hit = mine.includes(id) ? id : mine.find((m) => PARTNER_HOME[m as PartnerId] === id)
    if (hit) out.add(hit)
  }
  for (const c of s.coding?.sessions ?? []) if (c.working && !c.waiting) app(c.kind === 'codex' ? 'chatgpt' : c.kind === 'claude-code' ? 'claude' : '')
  if (s.agentTalk && ['sending', 'working'].includes(s.agentTalk.step)) app(s.agentTalk.id)
  for (const j of s.jobs ?? []) {
    if (!running(j.status)) continue
    const p = Object.values(PARTNERS).find((x) => x.name === j.agent)
    if (p) app(p.id)
  }
  return out
}
