// The personal agents in the dashboard's notch tab: the same logos, size and order as in the overlay's resting notch, so
// when the dashboard grows out of the notch (and folds back) they simply stay where they were. A click opens that agent's
// chat (the dashboard folds away first); hold one and slide it to reorder them (and their keys). Spans, not buttons: the
// tab itself is the talk button.
import type { CSSProperties } from 'react'
import { motion } from 'motion/react'
import type { PartnerDoorState } from '@shared/types'
import { partnerOf } from '@shared/partner'
import { AgentMark } from './components/AgentMark'
import { Buddy } from './components/Buddy'
import { useArrange } from './useArrange'

export function TabDoors({ agents, all, size, busy }: { busy?: Set<string>; agents: PartnerDoorState[]; all: string[]; size: number }) {
  const arrange = useArrange(
    agents.map((a) => a.id),
    (doors) => void window.watson.setAgents([...doors, ...all.filter((id) => !doors.includes(id))]),
  )
  const shown = arrange.order.map((id) => agents.find((a) => a.id === id)).filter((a): a is PartnerDoorState => Boolean(a))
  return (
    <span className={`tab-doors${arrange.lifted ? ' arranging' : ''}`} data-door-row>
      {shown.map((p, i) => (
        <motion.span
          key={p.id}
          layout="position"
          transition={{ type: 'spring', stiffness: 520, damping: 30 }}
          data-door
          role="button"
          tabIndex={0}
          className={`tab-door${p.open ? ' open' : ''}${arrange.lifted === p.id ? ' lifted' : ''}`}
          style={{ '--tint': partnerOf(p.id)?.tint ?? '#fff' } as CSSProperties}
          aria-label={`Open ${p.name}${p.key ? ` (${p.key})` : ''}`}
          title={`${p.name}${p.key ? ` · ${p.key}` : ''}`}
          onPointerDown={arrange.press(p.id)}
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
          {p.look?.style === 'buddy' ? <Buddy look={p.look} size={Math.round(size / 0.7)} agent={p.id} /> : <AgentMark name={p.mark} size={size} />}
          {Boolean(p.unread) && !p.open && <span className="door-dot" aria-hidden />}
          {busy?.has(p.id) && !(p.unread && !p.open) && <span className="door-dot busy" aria-hidden />}
          {arrange.lifted && <span className="door-key">{i + 2}</span>}
        </motion.span>
      ))}
    </span>
  )
}
