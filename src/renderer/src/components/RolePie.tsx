// The role an AI plays for you (shared/agentRole.ts) as a small badge (icon + title); hovering it shows a pie of what
// you use it for. Also the pie on its own, for the computer's overview.
import type { RoleProfile } from '@shared/agentRole'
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
export function RoleBadge({ p, name, mini }: { p: RoleProfile; name: string; mini?: boolean }) {
  return (
    <span className={`role-badge${mini ? ' mini' : ''}`} tabIndex={0} aria-label={`${name} is your ${p.role}`}>
      <span className="role-icon" aria-hidden>
        {p.icon}
      </span>
      <span className="role-name">{p.role}</span>
      <span className="role-pop" role="tooltip">
        <span className="role-pop-title">
          What you use {name} for <small>from {p.samples} requests and chats</small>
        </span>
        <span className="role-pop-body">
          <Pie p={p} size={84} />
          <PieLegend p={p} />
        </span>
      </span>
    </span>
  )
}
