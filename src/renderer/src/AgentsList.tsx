// Your agents: the one list (Settings → Your agents, and the AI agents page's "Choose AIs"). Every agent, each with what it
// is (ChatGPT the chat vs Dots its agent; Claude vs Claude Duet), a switch, its key, and its look. The ones that are on sit
// at the top in your order: drag the handle to reorder (the keys follow: Option+2 is the first). The same list feeds
// Today's row, the typing box, the notch and the AI agents page.
import { useEffect, useState, type CSSProperties } from 'react'
import { Reorder, useDragControls } from 'motion/react'
import { agentKeyLabel, HUB_AGENTS, PARTNER_KIND, PARTNERS, type PartnerId } from '@shared/partner'
import { AgentMark } from './components/AgentMark'
import { AgentEditor } from './AgentEditor'

function Handle({ start }: { start: (e: React.PointerEvent) => void }) {
  return (
    <span className="al-grip" onPointerDown={start} aria-hidden title="Drag to reorder">
      <svg viewBox="0 0 10 16" width="8" height="13">
        {[3, 8, 13].flatMap((y) => [2.5, 7.5].map((x) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.3" fill="currentColor" />))}
      </svg>
    </span>
  )
}

function Row({ id, index, on, onToggle, onLook, onDragEnd }: { id: PartnerId; index: number; on: boolean; onToggle: () => void; onLook: () => void; onDragEnd?: () => void }) {
  const controls = useDragControls()
  const p = PARTNERS[id]
  const body = (
    <>
      {on ? <Handle start={(e) => controls.start(e)} /> : <span className="al-grip off" />}
      <span className="al-mark">
        <AgentMark name={p.mark} size={30} />
      </span>
      <span className="al-name">
        <b>{p.name}</b>
        <small>{PARTNER_KIND[id]}</small>
      </span>
      {on && <span className="al-key" title={`${agentKeyLabel(index)} calls ${p.name}`}>{agentKeyLabel(index)}</span>}
      {on && (
        <button className="al-look" onClick={onLook} aria-label={`Edit how ${p.name} looks`} title="Look">
          <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden>
            <path d="M11.2 2.2a1.6 1.6 0 0 1 2.3 2.3L5.4 12.6l-3 .8.8-3z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
          </svg>
        </button>
      )}
      <label className="switch-row al-switch" title={on ? `Take ${p.name} off your agents` : `Add ${p.name} to your agents`}>
        <input type="checkbox" role="switch" checked={on} onChange={onToggle} aria-label={`${p.name} is one of your agents`} />
        <i aria-hidden />
      </label>
    </>
  )
  if (!on) return <li className="al-row off">{body}</li>
  return (
    <Reorder.Item as="li" value={id} dragListener={false} dragControls={controls} className="al-row" style={{ '--tint': p.tint } as CSSProperties} whileDrag={{ scale: 1.03, boxShadow: '0 12px 28px rgba(0,0,0,.45)' }} onDragEnd={onDragEnd}>
      {body}
    </Reorder.Item>
  )
}

export function AgentsList({ list }: { list: string[] }) {
  const [order, setOrder] = useState(list)
  const [look, setLook] = useState<string | null>(null)
  useEffect(() => setOrder(list), [list.join()]) // eslint-disable-line react-hooks/exhaustive-deps
  const on = order.filter((id): id is PartnerId => id in PARTNERS)
  const off = HUB_AGENTS.filter((id) => !on.includes(id))
  const save = (next: string[]) => {
    setOrder(next)
    void window.watson.setAgents(next)
  }
  return (
    <div className="agents-list">
      <Reorder.Group as="ul" axis="y" values={on} onReorder={setOrder} className="al-on">
        {on.map((id, i) => (
          <Row key={id} id={id} index={i} on onToggle={() => save(on.filter((x) => x !== id))} onLook={() => setLook(id)} onDragEnd={() => order.join() !== list.join() && void window.watson.setAgents(order)} />
        ))}
      </Reorder.Group>
      {off.length > 0 && (
        <ul className="al-off">
          {off.map((id) => (
            <Row key={id} id={id} index={0} on={false} onToggle={() => save([...on, id])} onLook={() => undefined} />
          ))}
        </ul>
      )}
      {look && <AgentEditor agent={look} onClose={() => setLook(null)} />}
    </div>
  )
}
