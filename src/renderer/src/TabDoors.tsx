// The personal agents in the dashboard's notch tab: the same logos, size and order as in the overlay's resting notch, so
// when the dashboard grows out of the notch (and folds back) they simply stay where they were. A click opens that agent's
// chat (the dashboard folds away first). Spans, not buttons: the tab itself is the talk button.
import type { CSSProperties } from 'react'
import type { PartnerDoorState } from '@shared/types'
import { partnerOf } from '@shared/partner'
import { AgentMark } from './components/AgentMark'
import { Buddy } from './components/Buddy'

export function TabDoors({ agents, size }: { agents: PartnerDoorState[]; size: number }) {
  return (
    <span className="tab-doors">
      {agents.map((p) => (
        <span
          key={p.id}
          role="button"
          tabIndex={0}
          className={`tab-door${p.open ? ' open' : ''}`}
          style={{ '--tint': partnerOf(p.id)?.tint ?? '#fff' } as CSSProperties}
          aria-label={`Open ${p.name}`}
          title={p.name}
          onClick={(e) => {
            e.stopPropagation()
            window.watson.partnerToggle(p.id)
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return
            e.preventDefault()
            e.stopPropagation()
            window.watson.partnerToggle(p.id)
          }}
        >
          {p.look?.style === 'buddy' ? <Buddy look={p.look} size={Math.round(size / 0.7)} /> : <AgentMark name={p.mark} size={size} />}
          {Boolean(p.unread) && !p.open && <span className="door-dot" aria-hidden />}
        </span>
      ))}
    </span>
  )
}
