// Tapping Watson's face on Today: a small menu under him to put him in a mode (Study, Focus, your own…) or take
// him out of it, and to edit how he looks. The same modes start by voice ("study mode", "switch to Coach").
import { useEffect, useRef, useState } from 'react'
import type { UIState } from '@shared/types'
import type { Mode } from '@shared/modes'
import { Orb } from './components/Orb'

export function FaceMenu({ s, onEdit, onAllModes, onClose }: { s: UIState | null; onEdit: () => void; onAllModes: () => void; onClose: () => void }) {
  const [list, setList] = useState<Mode[] | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  // Your own mode, made right here: a name and what Watson should do; saved, then he goes into it.
  const [making, setMaking] = useState(false)
  const [name, setName] = useState('')
  const [desc, setDesc] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const create = async () => {
    if (!name.trim() || !desc.trim() || busy) return
    setBusy(true)
    const r = await window.watson.saveMode(name.trim(), desc.trim())
    setBusy(false)
    if (!r.ok) return setErr(r.error ?? 'Couldn’t save it.')
    const made = (await window.watson.modes()).modes.filter((m) => m.custom && m.name.toLowerCase() === name.trim().toLowerCase()).at(-1)
    if (made) window.watson.startMode(made.id)
    onClose()
  }
  useEffect(() => {
    const load = () => void window.watson.modes().then((r) => setList(r.modes))
    load()
    return window.watson.onModes(load)
  }, [])
  // A click anywhere else or Esc closes it (the face's own tap toggles it, so it is left out).
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as Element | null
      if (ref.current?.contains(t) || t?.closest?.('.today-face')) return
      onClose()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      onClose()
    }
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('keydown', key, true)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('keydown', key, true)
    }
  }, [onClose])
  const on = s?.mode?.id ?? null
  return (
    <div className="face-menu" ref={ref} role="menu" aria-label="Watson">
      <div className="face-menu-head">
        <b>{on ? `${s?.mode?.name ?? 'A mode'} is on` : 'Put Watson in a mode'}</b>
        <span>Or just say “study mode”.</span>
      </div>
      <div className="face-menu-modes">
        {list === null && <span className="face-menu-empty">…</span>}
        {list?.length === 0 && <span className="face-menu-empty">No modes yet.</span>}
        {list?.map((m) => {
          const isOn = on === m.id
          return (
            <button
              key={m.id}
              role="menuitemradio"
              aria-checked={isOn}
              className={`face-mode${isOn ? ' on' : ''}`}
              data-mode-id={m.id}
              style={{ ['--mode' as string]: m.color }}
              title={m.description}
              onClick={() => {
                if (isOn) window.watson.stopMode()
                else window.watson.startMode(m.id)
                onClose()
              }}
            >
              <span className="face-mode-orb">
                <Orb phase={isOn ? 'speaking' : 'idle'} size={20} area={{ shape: m.shape, color: m.color }} hold />
              </span>
              <span className="face-mode-name">{m.name}</span>
              {isOn && <span className="face-mode-off">Turn off</span>}
            </button>
          )
        })}
      </div>
      {making ? (
        <form
          className="face-mode-new"
          onSubmit={(e) => {
            e.preventDefault()
            void create()
          }}
        >
          <input value={name} onChange={(e) => (setName(e.target.value), setErr(''))} placeholder="Name, like Spanish Coach" maxLength={40} aria-label="Mode name" autoFocus />
          <textarea
            value={desc}
            onChange={(e) => (setDesc(e.target.value), setErr(''))}
            placeholder="What Watson does in it: “Talk to me only in Spanish and correct my mistakes.”"
            rows={3}
            aria-label="What Watson does in this mode"
            onKeyDown={(e) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && (e.preventDefault(), void create())}
          />
          {err && <p className="face-mode-err">{err}</p>}
          <div className="face-mode-new-bar">
            <button type="button" className="glass-btn quiet" onClick={() => setMaking(false)}>
              Cancel
            </button>
            <button className="glass-btn on" disabled={!name.trim() || !desc.trim() || busy}>
              {busy ? 'Saving…' : 'Create and start'}
            </button>
          </div>
        </form>
      ) : (
        <button className="face-mode add" role="menuitem" onClick={() => setMaking(true)}>
          <span className="face-mode-orb plus" aria-hidden>
            +
          </span>
          <span className="face-mode-name">Create your own mode</span>
        </button>
      )}
      <div className="face-menu-foot">
        <button className="glass-btn" role="menuitem" onClick={() => (onClose(), onEdit())}>
          <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden>
            <path d="M11.2 2.2a1.6 1.6 0 0 1 2.3 2.3L5.4 12.6l-3 .8.8-3z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
          </svg>
          Edit Watson
        </button>
        <button className="glass-btn quiet" role="menuitem" onClick={() => (onClose(), onAllModes())}>
          All modes
        </button>
      </div>
    </div>
  )
}
