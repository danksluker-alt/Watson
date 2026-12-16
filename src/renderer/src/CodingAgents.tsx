// AI agents → under Your AI team: the coding agents you run yourself (Claude Code, Codex, Cursor, Copilot), read from
// their own session files: what each works on, how long, tokens (as they log them), and how much plan is left.
import { useEffect } from 'react'
import type { CodingView, UIState } from '@shared/types'
import type { PlanLimit } from '@shared/codingAgents'
import { AgentMark } from './components/AgentMark'
import { ServiceMark } from './components/ServiceMark'

const ago = (ms: number) => {
  const m = Math.round(ms / 60_000)
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`
}
const tokens = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n))

function Mark({ kind, name }: { kind: CodingView['sessions'][number]['kind']; name: string }) {
  if (kind === 'claude-code') return <AgentMark name="Claude" size={30} />
  if (kind === 'codex') return <AgentMark name="ChatGPT" size={30} />
  return <ServiceMark name={name} site={kind === 'cursor' ? 'cursor.com' : 'github.com'} size={30} />
}

function Limit({ who, l, now }: { who: string; l: PlanLimit; now: number }) {
  const tone = l.usedPercent >= 90 ? 'high' : l.usedPercent >= 70 ? 'mid' : 'low'
  const reset =
    l.resetsAt && l.resetsAt > now ? new Date(l.resetsAt).toLocaleString([], l.resetsAt - now < 20 * 3600_000 ? { hour: 'numeric', minute: '2-digit' } : { weekday: 'short', hour: 'numeric' }) : ''
  return (
    <div className="cg-limit" data-tone={tone}>
      <span className="cg-limit-name">
        {who} · {l.label}
      </span>
      <span className="cg-bar" aria-hidden>
        <i style={{ width: `${Math.min(100, Math.max(2, l.usedPercent))}%` }} />
      </span>
      <span className="cg-limit-val">
        {l.usedPercent}%{reset ? ` · resets ${reset}` : ''}
      </span>
    </div>
  )
}

export function CodingAgents({ s }: { s: UIState | null }) {
  const v = s?.coding
  // Fresh plan usage when this is on screen (main asks Claude Code at most every 5 minutes).
  useEffect(() => {
    void window.watson.refreshCodingLimits().catch(() => {})
  }, [])
  if (!v || (!v.sessions.length && !v.limits.claude?.length && !v.limits.codex?.length)) return null
  const now = Date.now()
  return (
    <section className="coding-agents" aria-label="Coding agents">
      <h3 className="agents-title">Coding agents</h3>
      {v.sessions.length > 0 && (
        <div className="cg-list">
          {v.sessions.map((x) => (
            <div key={`${x.kind}:${x.id}`} className={`cg-row${x.working ? ' working' : ''}`} data-kind={x.kind}>
              <Mark kind={x.kind} name={x.name} />
              <div className="cg-text">
                <b>
                  {x.name} <span>· {x.project}</span>
                </b>
                {x.task && <span className="cg-task">{x.task}</span>}
              </div>
              <div className="cg-meta">
                <span className="cg-state">
                  <i className="cg-dot" />
                  {x.working ? `Working${x.startedAt ? ` · ${Math.max(1, Math.round((now - x.startedAt) / 60_000))} min` : ''}` : `Done ${ago(now - x.lastAt)}`}
                </span>
                {x.tokens > 0 && <span className="cg-tokens">{tokens(x.tokens)} tokens</span>}
              </div>
            </div>
          ))}
        </div>
      )}
      {Boolean(v.limits.claude?.length || v.limits.codex?.length) && (
        <div className="cg-limits">
          {(v.limits.claude ?? []).map((l) => (
            <Limit key={`c${l.label}`} who="Claude" l={l} now={now} />
          ))}
          {(v.limits.codex ?? []).map((l) => (
            <Limit key={`x${l.label}`} who="Codex" l={l} now={now} />
          ))}
        </div>
      )}
    </section>
  )
}
