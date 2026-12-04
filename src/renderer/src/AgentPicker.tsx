// "Add a personal agent": the + beside Watson (in the notch, or beside the pill/circle) opens this in the island itself.
// Each agent is a tile with its real logo (or the buddy you gave it); a tap adds it beside Watson or takes it away,
// up to three, in the order you pick them. Nothing else to fill in: signing in happens in its own panel the first time.
import type { CSSProperties } from 'react'
import type { UIState } from '@shared/types'
import { chosenPartners, MAX_PARTNERS, PARTNER_IDS, PARTNERS } from '@shared/partner'
import { cleanLook } from '@shared/buddy'
import { AgentMark } from './components/AgentMark'
import { Buddy } from './components/Buddy'
import { Check } from './components/Icons'
import { Mascot } from './components/Mascot'

export function AgentPicker({ s }: { s: UIState }) {
  const chosen = chosenPartners({ partnerAgents: (s.partners ?? []).map((p) => p.id) })
  const full = chosen.length >= MAX_PARTNERS
  return (
    <div className="agent-picker">
      <header className="ap-head">
        <span className="ap-watson" aria-hidden>
          <Mascot finish={s.faceFinish ?? 'phosphor'} mood="hello" size={22} still={Boolean(s.faceStill)} />
        </span>
        <span className="ap-title">
          <b>Personal agents</b>
          <small>{chosen.length ? `${chosen.length} of ${MAX_PARTNERS} beside Watson` : `Up to ${MAX_PARTNERS}, beside Watson`}</small>
        </span>
        <button className="ap-done" onClick={() => window.watson.agentPicker(false)}>
          Done
        </button>
      </header>
      <div className="ap-grid" role="group" aria-label="Personal agents">
        {PARTNER_IDS.map((id, i) => {
          const p = PARTNERS[id]
          const at = chosen.indexOf(id)
          const on = at >= 0
          const look = (s.partners ?? []).find((x) => x.id === id)?.look ?? cleanLook(undefined, id)
          return (
            <button
              key={id}
              role="checkbox"
              aria-checked={on}
              disabled={!on && full}
              className={`ap-tile${on ? ' on' : ''}`}
              style={{ '--tint': p.tint, '--i': i } as CSSProperties}
              title={!on && full ? 'Three is the most: take one away first' : p.pitch}
              onClick={() => window.watson.pickAgent(id)}
            >
              <span className="ap-mark">
                {look.style === 'buddy' ? <Buddy look={look} size={40} /> : <AgentMark name={p.mark} size={34} />}
                {on && (
                  <span className="ap-check" key={`on${at}`}>
                    <Check size={9} />
                  </span>
                )}
              </span>
              <span className="ap-name">{p.name}</span>
              <span className="ap-maker">{p.maker}</span>
            </button>
          )
        })}
      </div>
      <footer className="ap-foot">
        <button
          className="ap-link"
          onClick={() => {
            window.watson.agentPicker(false)
            window.watson.openWindow('partners')
          }}
        >
          Talk to them and change their look
        </button>
      </footer>
    </div>
  )
}
