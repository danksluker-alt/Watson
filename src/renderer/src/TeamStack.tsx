// Today's header, opposite Watson: your personal agents (Claude Duet, Grok Bot…) as one little group. They're the
// supporting cast, so they overlap like a stack of coins and spread apart when you point at them. A click opens that
// agent's chat (the dashboard folds into the notch first); the small + goes to AI agents → Personal, where agents are
// added, ordered, restyled and removed. Nothing here talks to the agents' pages.
import { useState, type CSSProperties } from 'react'
import type { PartnerDoorState } from '@shared/types'
import { cleanLook } from '@shared/buddy'
import { partnerOf } from '@shared/partner'
import { AgentMark } from './components/AgentMark'
import { Buddy } from './components/Buddy'
import { Plus } from './components/Icons'

const SIZE = 40

export function TeamStack({ agents, onManage }: { agents: PartnerDoorState[]; onManage: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <div
      className={`tstack${open ? ' open' : ''}${agents.length ? '' : ' empty'}`}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOpen(false)}
      style={{ '--n': agents.length } as CSSProperties}
    >
      {agents.map((p, i) => {
        const look = p.look ?? cleanLook(undefined, p.id)
        return (
          <button
            key={p.id}
            className={`tstack-agent${p.open ? ' on' : ''}`}
            // The first agent sits on top (the order they sit beside Watson in the notch).
            style={{ '--i': i, zIndex: agents.length - i, '--tint': partnerOf(p.id)?.tint ?? '#fff' } as CSSProperties}
            onClick={() => window.watson.partnerToggle(p.id)}
            aria-label={`Open ${p.name}`}
            title={`${p.name}${p.unread ? ` · ${p.unread} new` : ''}`}
          >
            <span className="tstack-face">{look.style === 'buddy' ? <Buddy look={look} size={SIZE + 6} /> : <AgentMark name={p.mark} size={SIZE} />}</span>
            {Boolean(p.unread) && <span className="tstack-dot" aria-hidden />}
          </button>
        )
      })}
      <button className="tstack-add glass-btn round" onClick={onManage} aria-label={agents.length ? 'Your agents' : 'Add a personal agent'} title={agents.length ? 'Your agents' : 'Add a personal agent'}>
        <Plus size={12} />
      </button>
    </div>
  )
}
