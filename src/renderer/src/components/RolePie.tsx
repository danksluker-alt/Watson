// The role an AI plays for you (shared/agentRole.ts) as a small badge (icon + title); hovering it shows a pie of what
// you use it for. Also the pie on its own, for the computer's overview.
import type { AgentRole, RoleProfile } from '@shared/agentRole'
import { pieSlices } from '@shared/agentRole'

/** A donut: each theme's share of the circle, biggest first from the top, clockwise. */
export function Pie({ p, size = 88 }: { p: RoleProfile; size?: number }) {
  const slices = pieSlices(p)
  const r = 15.9155 // a circumference of 100, so a share is its dash length
  let at = 0
  return (
    <svg className="role-pie" viewBox="0 0 42 42" width={size} height={size} role="img" aria-label={slices.map((s) => `${s.label} ${Math.round(s.share * 100)}%`).join(', ')}>
      <circle cx="21" cy="21" r={r} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="6" />
      {slices.map((s) => {
        const len = s.share * 100
        const el = <circle key={s.label} cx="21" cy="21" r={r} fill="none" stroke={s.color} strokeWidth="6" strokeDasharray={`${Math.max(0, len - 0.8)} ${100 - Math.max(0, len - 0.8)}`} strokeDashoffset={25 - at} />
        at += len
        return el
      })}
    </svg>
  )
}

export function PieLegend({ p }: { p: RoleProfile }) {
  return (
    <span className="role-legend">
      {pieSlices(p).map((s) => (
        <span key={s.label} className="role-legend-row">
          <i style={{ background: s.color }} />
          <span>{s.label}</span>
          <b>{Math.round(s.share * 100)}%</b>
        </span>
      ))}
    </span>
  )
}

/** "💻 Coder": hover (or focus) for the pie of what it's used for. */
export function RoleBadge({ p, name, mini }: { p: RoleProfile & Partial<Pick<AgentRole, 'sources'>>; name: string; mini?: boolean }) {
  return (
    <span className={`role-badge${mini ? ' mini' : ''}`} tabIndex={0} aria-label={`${name} is your ${p.role}`}>
      <span className="role-icon" aria-hidden>
        {p.icon}
      </span>
      <span className="role-name">{p.role}</span>
      <span className="role-pop" role="tooltip">
        <span className="role-pop-title">
          What you use {name} for <small>{sourcesLine(p.sources) ?? `from ${p.samples} requests and chats`}</small>
        </span>
        <span className="role-pop-body">
          <Pie p={p} size={84} />
          <PieLegend p={p} />
        </span>
      </span>
    </span>
  )
}

/** "Last 30 days: 75 coding sessions · 3 chats · 2 through Watson" (only the parts there are). */
export function sourcesLine(src?: AgentRole['sources']): string | null {
  if (!src) return null
  const n = (k: number, one: string, many: string) => (k ? `${k} ${k === 1 ? one : many}` : '')
  const parts = [n(src.coding, 'coding session', 'coding sessions'), n(src.chats, 'chat', 'chats'), n(src.watson, 'request through Watson', 'through Watson')].filter(Boolean)
  return parts.length ? `Last 30 days: ${parts.join(' · ')}` : null
}

/** Where an AI's use comes from, as one bar in three parts (coding, its own chats, through Watson) with the counts. */
export function SourcesBar({ src }: { src: NonNullable<AgentRole['sources']> }) {
  const total = src.coding + src.chats + src.watson
  if (!total) return null
  const parts = [
    { key: 'coding', label: 'Coding sessions', n: src.coding, color: '#64d2ff' },
    { key: 'chats', label: 'Its own chats', n: src.chats, color: '#bf5af2' },
    { key: 'watson', label: 'Through Watson', n: src.watson, color: '#ff9f0a' },
  ].filter((x) => x.n)
  return (
    <span className="src-bar">
      <span className="src-track">
        {parts.map((x) => (
          <i key={x.key} style={{ flexGrow: x.n, background: x.color }} title={`${x.label}: ${x.n}`} />
        ))}
      </span>
      <span className="src-legend">
        {parts.map((x) => (
          <span key={x.key}>
            <i style={{ background: x.color }} />
            {x.label} <b>{x.n}</b>
          </span>
        ))}
      </span>
    </span>
  )
}
