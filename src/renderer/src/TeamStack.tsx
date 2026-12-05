// Today's header, opposite Watson: your personal agents (Claude Duet, Grok Bot…) as one little group. They're the
// supporting cast, so they overlap a little, like coins. Nothing moves out from under the pointer: the one you point at
// simply comes to the front, so each can be hovered and clicked on its own, and a small pencil appears on it that opens
// its look editor (AgentEditor, like Watson's own). A click on the agent opens its chat (the dashboard folds into the
// notch first); the + goes to AI agents → Personal, where agents are added, ordered and removed.
import { useState, type CSSProperties } from 'react'
import type { PartnerDoorState } from '@shared/types'
import { cleanLook } from '@shared/buddy'
import { partnerOf } from '@shared/partner'
import { AgentMark } from './components/AgentMark'
import { Buddy } from './components/Buddy'
import { Plus } from './components/Icons'
import { AgentEditor } from './AgentEditor'

const SIZE = 40
/** A buddy's body fills about 70% of its drawing (the rest is room for hats), so its box is bigger to match a logo. */
const BUDDY_BOX = Math.round(SIZE / 0.7)

export function TeamStack({ agents, onManage }: { agents: PartnerDoorState[]; onManage: () => void }) {
  const [editing, setEditing] = useState<string | null>(null)
  return (
    <div className={`tstack${agents.length ? '' : ' empty'}`}>
      {agents.map((p, i) => {
        const look = p.look ?? cleanLook(undefined, p.id)
        const buddy = look.style === 'buddy'
        return (
          <div
            key={p.id}
            className={`tstack-slot${p.open ? ' on' : ''}`}
            // The first agent sits on top (the order they sit beside Watson in the notch); a hovered one comes forward.
            style={{ zIndex: agents.length - i, '--tint': partnerOf(p.id)?.tint ?? '#fff' } as CSSProperties}
          >
            <button className="tstack-agent" onClick={() => window.watson.partnerToggle(p.id)} aria-label={`Open ${p.name}`} title={`${p.name}${p.unread ? ` · ${p.unread} new` : ''}`}>
              <span className={`tstack-face${buddy ? ' buddy' : ' logo'}`}>{buddy ? <Buddy look={look} size={BUDDY_BOX} /> : <AgentMark name={p.mark} size={SIZE} />}</span>
            </button>
            {Boolean(p.unread) && <span className="tstack-dot" aria-hidden />}
            <button className="tstack-pen" onClick={() => setEditing(p.id)} aria-label={`Edit how ${p.name} looks`} title={`Edit ${p.name}`}>
              <svg viewBox="0 0 16 16" width="10" height="10" aria-hidden>
                <path d="M11.2 2.2a1.6 1.6 0 0 1 2.3 2.3L5.4 12.6l-3 .8.8-3z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
                <path d="M9.6 3.8l2.6 2.6" stroke="currentColor" strokeWidth="1.7" />
              </svg>
            </button>
          </div>
        )
      })}
      <button className="tstack-add" onClick={onManage} aria-label={agents.length ? 'Your agents' : 'Add a personal agent'} title={agents.length ? 'Your agents' : 'Add a personal agent'}>
        <Plus size={11} />
      </button>
      {editing && <AgentEditor agent={editing} onClose={() => setEditing(null)} />}
    </div>
  )
}
