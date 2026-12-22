// The bell beside the Focus chip on Today: one switch for what pops up on the notch (your agents' notes and Watson's
// reminder heads-ups). Other apps' notifications never pop up there: macOS already shows them (owner, Dec 16).
import { useEffect, useRef } from 'react'
import type { AlertMode } from '@shared/notifyPolicy'

export function NotifyMenu({ mode, onMode, changed, onClose }: { mode: AlertMode; onMode: (m: AlertMode) => void; changed?: number; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  void changed
  // A click anywhere else or Esc closes it (the bell's own click toggles it, so it is left out).
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as Element | null
      if (ref.current?.contains(t) || t?.closest?.('.alerts-chip')) return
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
  const on = mode === 'on'
  return (
    <div className="notify-menu" ref={ref} role="dialog" aria-label="Notifications">
      <div className="notify-head">
        <div>
          <b>Notifications</b>
          <span>{on ? 'Your agents’ answers and questions pop up on Watson.' : 'Nothing pops up. Ask “what did I miss” anytime.'}</span>
        </div>
        <button role="switch" aria-checked={on} aria-label="Notifications on Watson" className={`toggle notify-master${on ? ' on' : ''}`} onClick={() => onMode(on ? 'off' : 'on')} />
      </div>
      <p className="notify-foot">Messages, Mail and other apps show in your Mac’s own notifications, not on Watson.</p>
    </div>
  )
}
