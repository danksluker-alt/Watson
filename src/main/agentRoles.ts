// How you use each AI (the rules are in shared/agentRole.ts): Watson's hand-offs to it, the titles of its chats it last
// saw in the app's sidebar (titles only, agent-chats.json, 0600), and your coding sessions at its desk. No model call.
import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import type { HistoryData, UIState } from '@shared/types'
import { CODING_DESK } from '@shared/agentRoom'
import { roleOf, rolesLine, themesOf, type AgentRole, type Sample } from '@shared/agentRole'
import { codingHistory } from './codingAgents'
import type { CodingKind } from '@shared/codingAgents'

const MAX_TITLES = 40

export class AgentRoles {
  private titles: Record<string, string[]> = {}
  private file = path.join(app.getPath('userData'), 'agent-chats.json')

  constructor() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8')) as unknown
      if (raw && typeof raw === 'object')
        for (const [k, v] of Object.entries(raw as Record<string, unknown>)) if (Array.isArray(v)) this.titles[k] = v.filter((x): x is string => typeof x === 'string').slice(0, MAX_TITLES)
    } catch {
      /* none yet */
    }
  }

  /** The chats just read from an AI's sidebar (newest first): remembered, so its role holds between reads. */
  noteChats(agentId: string, titles: string[]): void {
    const fresh = titles.map((t) => t.trim()).filter(Boolean)
    if (!fresh.length) return
    const merged = [...new Set([...fresh, ...(this.titles[agentId] ?? [])])].slice(0, MAX_TITLES)
    if (merged.join('\n') === (this.titles[agentId] ?? []).join('\n')) return
    this.titles[agentId] = merged
    try {
      fs.writeFileSync(this.file, JSON.stringify(this.titles), { mode: 0o600 })
    } catch {
      /* best effort */
    }
  }

  /** Each AI's role, themes and its latest chats (Watson's requests and its own sidebar's), by agent id. */
  profiles(h: HistoryData, coding: UIState['coding'] | undefined, agents: { id: string; name: string }[]): Record<string, AgentRole> {
    const out: Record<string, AgentRole> = {}
    const history = codingHistory()
    const ids = new Set([...agents.map((a) => a.id), ...Object.keys(this.titles), ...(coding?.sessions ?? []).map((c) => CODING_DESK[c.kind]?.id).filter(Boolean)])
    for (const id of ids) {
      const jobs = h.jobs.filter((j) => j.agentId === id).slice(0, 200)
      const titles = this.titles[id] ?? []
      const sessions = (coding?.sessions ?? []).filter((c) => CODING_DESK[c.kind]?.id === id)
      // Every coding session in the last 30 days (Claude Code is Claude, Codex is ChatGPT…), not only today's: someone who
      // codes daily with Claude is its coder, whatever a few chat titles say.
      const kinds = (Object.keys(CODING_DESK) as CodingKind[]).filter((k) => CODING_DESK[k].id === id)
      const codingCount = kinds.reduce((n, k) => n + (history[k] ?? 0), 0)
      const todayTasks = sessions.filter((c) => c.task && themesOf(c.task).length)
      const samples: Sample[] = [
        ...jobs.map((j) => ({ text: j.prompt })),
        ...titles.map((t) => ({ text: t })),
        // Today's sessions say what they were about; the rest of the month counts as code.
        ...todayTasks.map((c) => ({ text: c.task! })),
        ...(codingCount > todayTasks.length ? [{ text: '', theme: 'code' as const, weight: codingCount - todayTasks.length }] : []),
      ]
      const p = roleOf(samples)
      if (!p) continue
      const recent = [...new Set([...jobs.map((j) => j.chat).filter((x): x is string => Boolean(x)), ...titles])].slice(0, 6)
      const since = Date.now() - 30 * 86_400_000
      out[id] = { ...p, recent, sources: { coding: codingCount, chats: titles.length, watson: jobs.filter((j) => (j.at ?? 0) >= since).length } }
    }
    return out
  }

  /** The line on Watson's turn note when two or more AIs have a clear use (empty otherwise). */
  line(h: HistoryData, coding: UIState['coding'] | undefined, agents: { id: string; name: string }[]): string {
    const all = this.profiles(h, coding, agents)
    return rolesLine(agents.filter((a) => all[a.id]).map((a) => ({ name: a.name, p: all[a.id] })))
  }
}
