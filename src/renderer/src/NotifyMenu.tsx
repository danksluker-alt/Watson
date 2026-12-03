// The bell beside the Focus chip on Today: one switch for notifications on the pill/notch, and a switch per app (the apps
// that have sent something, plus Messages, Mail and Calendar to start). The rules for what pops up are in
// shared/notifyPolicy.ts; macOS still shows its own banners.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { AlertMode } from '@shared/notifyPolicy'
import { AgentMark } from './components/AgentMark'
import { useReload } from './TodayCards'

type Data = Awaited<ReturnType<typeof window.watson.alerts>>

export function NotifyMenu({ mode, onMode, changed, onClose }: { mode: AlertMode; onMode: (m: AlertMode) => void; changed?: number; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [d, setD] = useState<Data | null>(null)
  const load = useCallback(() => void window.watson.alerts().then(setD).catch(() => setD({ sources: [], recent: [] })), [])
  useReload(load, [changed])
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
  // A switch shows at once; the main process saves it and the next load agrees.
  const setApp = (id: string, allowed: boolean) => {
    window.watson.muteAlerts(id, !allowed)
    setD((v) => v && { ...v, sources: v.sources.map((x) => (x.id === id ? { ...x, muted: !allowed } : x)) })
  }
  return (
    <div className="notify-menu" ref={ref} role="dialog" aria-label="Notifications">
      <div className="notify-head">
        <div>
          <b>Notifications</b>
          <span>{on ? 'Messages from people pop up on Watson for a moment.' : 'Nothing pops up. Ask “what did I miss” anytime.'}</span>
        </div>
        <button role="switch" aria-checked={on} aria-label="Notifications on Watson" className={`toggle notify-master${on ? ' on' : ''}`} onClick={() => onMode(on ? 'off' : 'on')} />
      </div>
      <div className={`notify-apps${on ? '' : ' off'}`} aria-disabled={!on}>
        <div className="notify-label">Apps</div>
        {d === null ? (
          <div className="card-skeleton" aria-hidden />
        ) : (
          <ul>
            {d.sources.map((x) => (
              <li key={x.id} data-source={x.id}>
                <AgentMark name={`src:${x.id}|${x.label}`} size={22} />
                <span className="notify-app">
                  <b>{x.label}</b>
                  {x.count > 0 && <span>{x.count === 1 ? '1 recently' : `${x.count} recently`}</span>}
                </span>
                <button
                  role="switch"
                  aria-checked={!x.muted}
                  aria-label={`${x.label} notifications`}
                  className={`toggle small${x.muted ? '' : ' on'}`}
                  disabled={!on}
                  onClick={() => setApp(x.id, x.muted)}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="notify-foot">Ads, system alerts and other websites stay quiet. Apps appear here once they send something.</p>
    </div>
  )
}
