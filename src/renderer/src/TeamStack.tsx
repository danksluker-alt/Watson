// Today's header, opposite Watson: your agents, in your order (the same list as the typing box, Settings and the keys:
// Option+2 is the first, Option+3 the next…). They overlap a little, like coins. A click opens that agent's chat (the
// dashboard folds into the notch first); the pencil opens its look editor.
// Hold one (a moment) and drag it sideways to reorder: it lifts with a little wiggle, the others slide over to make room,
// every face shows its key as it would be, and letting go drops it in with a squish. The order (and the keys) save at once.
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as RPointerEvent } from 'react'
import { Reorder, useDragControls, useReducedMotion } from 'motion/react'
import type { PartnerDoorState } from '@shared/types'
import { cleanLook } from '@shared/buddy'
import { agentKeyLabel, partnerOf } from '@shared/partner'
import { AgentMark } from './components/AgentMark'
import { Buddy } from './components/Buddy'
import { Plus } from './components/Icons'
import { AgentEditor } from './AgentEditor'

const SIZE = 34
/** A buddy's body fills about 70% of its drawing (the rest is room for hats), so its box is bigger to match a logo. */
const BUDDY_BOX = Math.round(SIZE / 0.7)
/** How long a press is held before the face lifts to be dragged (shorter = a click). */
const HOLD_MS = 260

function Slot({ p, i, count, arranging, dropped, onHold, onDrop, onEdit }: { p: PartnerDoorState; i: number; count: number; arranging: boolean; dropped: boolean; onHold: () => void; onDrop: () => void; onEdit: () => void }) {
  const controls = useDragControls()
  const reduce = useReducedMotion()
  const hold = useRef<{ t: ReturnType<typeof setTimeout>; lifted: boolean } | null>(null)
  const [lifted, setLifted] = useState(false)
  const look = p.look ?? cleanLook(undefined, p.id)
  const buddy = look.style === 'buddy'
  const down = (e: RPointerEvent) => {
    if (e.button !== 0) return
    const ev = e.nativeEvent
    hold.current = {
      lifted: false,
      t: setTimeout(() => {
        if (!hold.current) return
        hold.current.lifted = true
        setLifted(true)
        onHold()
        controls.start(ev)
      }, HOLD_MS),
    }
  }
  const up = () => {
    if (!hold.current) return
    clearTimeout(hold.current.t)
    const wasLifted = hold.current.lifted
    hold.current = null
    if (!wasLifted) window.watson.partnerToggle(p.id)
  }
  useEffect(() => () => void (hold.current && clearTimeout(hold.current.t)), [])
  return (
    <Reorder.Item
      as="div"
      value={p.id}
      dragListener={false}
      dragControls={controls}
      className={`tstack-slot${p.open ? ' on' : ''}${lifted ? ' lifted' : ''}`}
      // The first agent sits on top; a lifted one is above them all.
      style={{ zIndex: lifted ? 50 : count - i, '--tint': partnerOf(p.id)?.tint ?? '#fff' } as CSSProperties}
      whileDrag={reduce ? { scale: 1.1 } : { scale: 1.22, rotate: [0, -7, 6, -4, 3, 0], y: -6, transition: { rotate: { duration: 0.55, repeat: Infinity, ease: 'easeInOut' } } }}
      animate={dropped && !reduce ? { scale: [1.18, 0.88, 1.06, 1], rotate: 0, y: 0 } : { scale: 1, rotate: 0, y: 0 }}
      transition={{ type: 'spring', stiffness: 480, damping: 30 }}
      onDragEnd={() => {
        setLifted(false)
        onDrop()
      }}
    >
      <button
        className="tstack-agent"
        onPointerDown={down}
        onPointerUp={up}
        onPointerCancel={() => hold.current && clearTimeout(hold.current.t)}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && window.watson.partnerToggle(p.id)}
        aria-label={`Open ${p.name}${p.key ? ` (${p.key})` : ''}. Hold and drag to reorder`}
        title={`${p.name}${p.key ? ` · ${p.key}` : ''}${p.unread ? ` · ${p.unread} new` : ''}`}
      >
        <span className={`tstack-face${buddy ? ' buddy' : ' logo'}`}>{buddy ? <Buddy look={look} size={BUDDY_BOX} /> : <AgentMark name={p.mark} size={SIZE} />}</span>
      </button>
      {/* While you arrange them, each face shows the key it will have. */}
      {arranging && <span className="tstack-key">{agentKeyLabel(i)}</span>}
      {Boolean(p.unread) && <span className="tstack-dot" aria-hidden />}
      {!arranging && (
        <button className="tstack-pen" onClick={onEdit} aria-label={`Edit how ${p.name} looks`} title={`Edit ${p.name}`}>
          <svg viewBox="0 0 16 16" width="10" height="10" aria-hidden>
            <path d="M11.2 2.2a1.6 1.6 0 0 1 2.3 2.3L5.4 12.6l-3 .8.8-3z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
            <path d="M9.6 3.8l2.6 2.6" stroke="currentColor" strokeWidth="1.7" />
          </svg>
        </button>
      )}
    </Reorder.Item>
  )
}

export function TeamStack({ agents, onManage }: { agents: PartnerDoorState[]; onManage: () => void }) {
  const [editing, setEditing] = useState<string | null>(null)
  // The order while you drag (saved when you let go); follows the saved list otherwise.
  const [order, setOrder] = useState(agents.map((a) => a.id))
  const [arranging, setArranging] = useState(false)
  const [dropped, setDropped] = useState<string | null>(null)
  const key = agents.map((a) => a.id).join()
  useEffect(() => {
    if (!arranging) setOrder(agents.map((a) => a.id))
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  const byId = new Map(agents.map((a) => [a.id, a]))
  const shown = order.map((id) => byId.get(id)).filter((a): a is PartnerDoorState => Boolean(a))
  return (
    <div className={`tstack${agents.length ? '' : ' empty'}${arranging ? ' arranging' : ''}`}>
      <Reorder.Group as="div" axis="x" values={order} onReorder={setOrder} className="tstack-row">
        {shown.map((p, i) => (
          <Slot
            key={p.id}
            p={p}
            i={i}
            count={shown.length}
            arranging={arranging}
            dropped={dropped === p.id}
            onHold={() => setArranging(true)}
            onDrop={() => {
              setArranging(false)
              setDropped(p.id)
              setTimeout(() => setDropped((d) => (d === p.id ? null : d)), 600)
              if (order.join() !== key) void window.watson.setAgents(order)
            }}
            onEdit={() => setEditing(p.id)}
          />
        ))}
      </Reorder.Group>
      <button className="tstack-add" onClick={onManage} aria-label={agents.length ? 'Your agents' : 'Add an agent'} title={agents.length ? 'Your agents' : 'Add an agent'}>
        <Plus size={11} />
      </button>
      {editing && <AgentEditor agent={editing} onClose={() => setEditing(null)} />}
    </div>
  )
}
