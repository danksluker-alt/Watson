// The menu bar popover: Watson's status, five round actions, an "Ask Watson…" box and a few
// suggestions, Settings and Quit. Follows the system's light or dark look, like Apple's menus.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { UIState } from '@shared/types'
import { prettyAccel, trayChips, trayStatus, type TrayAction, type TrayInfo } from '@shared/tray'
import { Orb } from './components/Orb'
import { ArrowUp, Calendar, Grid, Mic, Pencil, Speaker, Wave, WeatherIcon } from './components/Icons'
import { useLive } from './pill'
import './tray.css'

const Eye = ({ off, size = 20 }: { off?: boolean; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
    <circle cx="12" cy="12" r="3" />
    {off && <path d="M4 4l16 16" />}
  </svg>
)

/** Record: a ring with a dot; while recording, a stop square. */
const RecordIcon = ({ on, size = 20 }: { on?: boolean; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden stroke="currentColor" strokeWidth={1.9}>
    <circle cx="12" cy="12" r="8.5" />
    {on ? <rect x="9" y="9" width="6" height="6" rx="1.2" fill="currentColor" stroke="none" /> : <circle cx="12" cy="12" r="3.6" fill="currentColor" stroke="none" />}
  </svg>
)

type ActionDef = { id: TrayAction; label: string; icon: React.ReactNode; on?: boolean; keys?: string; title: string }

/** Arrow keys move between buttons: left/right within a row, up/down between rows. */
function onNavKey(e: React.KeyboardEvent<HTMLDivElement>) {
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
  const target = e.target as HTMLElement
  const inInput = target.tagName === 'INPUT'
  if (inInput && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return // move the caret
  const root = e.currentTarget
  const groups = [...root.querySelectorAll<HTMLElement>('[data-nav-group]')]
  const gi = groups.findIndex((g) => g.contains(target))
  if (gi < 0) return
  const items = (g: HTMLElement) => [...g.querySelectorAll<HTMLElement>('[data-nav]')]
  const row = items(groups[gi])
  const i = row.indexOf(target)
  let next: HTMLElement | undefined
  if (e.key === 'ArrowLeft') next = row[Math.max(0, i - 1)]
  else if (e.key === 'ArrowRight') next = row[Math.min(row.length - 1, i + 1)]
  else {
    const g = groups[gi + (e.key === 'ArrowDown' ? 1 : -1)]
    if (g) {
      const r = items(g)
      // Keep roughly the same column when moving between rows of the same kind.
      next = r[Math.min(r.length - 1, Math.max(0, g.dataset.navGroup === groups[gi].dataset.navGroup ? i : 0))]
    }
  }
  if (next) {
    e.preventDefault()
    next.focus()
  }
}

export function TrayPage() {
  const [s, setS] = useState<UIState | null>(null)
  const [info, setInfo] = useState<TrayInfo | null>(null)
  const [text, setText] = useState('')
  const rootRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const live = useLive(s).item
  const solid = location.hash.includes('solid')

  useEffect(() => {
    void window.watson.getState().then(setS)
    void window.watson.trayInfo().then(setInfo)
    const offs = [window.watson.onState(setS), window.watson.onTrayInfo(setInfo)]
    return () => offs.forEach((f) => f())
  }, [])

  // Each time the popover opens: fresh state, the box focused and empty of stale text.
  const shown = info?.shown ?? 0
  useEffect(() => {
    if (!shown) return
    void window.watson.getState().then(setS)
    setText('')
    const root = rootRef.current
    if (root) {
      root.classList.remove('enter')
      void root.offsetWidth // restart the entrance
      root.classList.add('enter')
    }
    setTimeout(() => inputRef.current?.focus(), 20)
  }, [shown])

  // The window is as tall as the content.
  useLayoutEffect(() => {
    const el = rootRef.current
    if (!el) return
    const report = () => window.watson.traySize(el.offsetHeight) // layout height: the entrance scale must not shrink the window
    report()
    const ro = new ResizeObserver(report)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        window.watson.trayAction('close')
      } else if (e.metaKey && e.key === ',') {
        e.preventDefault()
        window.watson.trayAction('settings')
      } else if (e.metaKey && e.key.toLowerCase() === 'q') {
        e.preventDefault()
        window.watson.trayAction('quit')
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  const muted = info?.muted ?? s?.muted ?? false
  const hidden = info?.hidden ?? false
  const recording = Boolean(s?.recording)
  const phase = s?.phase ?? 'idle'
  const listening = phase === 'listening'
  const status = trayStatus({ phase, muted, hidden, live: live?.text, helperReady: s?.helperReady })
  const waiting = (s?.asks ?? []).filter((a) => a.state === 'open').slice(-3)
  const chips = s ? trayChips({ parked: s.draft ? null : s.parked?.text, nextEvent: s.glance.nextEvent, now: Date.now() }) : []
  const dictateKeys = prettyAccel(info?.dictateKey)
  const liveKeys = prettyAccel(info?.liveKey)

  const actions: ActionDef[] = [
    { id: 'dictate', label: 'Dictate', icon: <Mic size={20} />, on: listening && s?.capture === 'review', keys: dictateKeys, title: 'Dictate' },
    { id: 'live', label: 'Talk live', icon: <Wave size={20} />, on: listening && s?.capture === 'live', keys: liveKeys, title: 'Talk live' },
    { id: 'dashboard', label: 'Dashboard', icon: <Grid size={19} />, title: 'Open the dashboard' },
    { id: 'mute', label: muted ? 'Muted' : 'Mute', icon: <Speaker size={20} off={muted} />, on: muted, title: muted ? 'Unmute Watson' : 'Mute Watson' },
    // Hide Watson lives in the right-click menu; this spot records a lecture or a call.
    hidden
      ? { id: 'hide', label: 'Hidden', icon: <Eye off />, on: true, title: 'Show Watson' }
      : { id: 'record', label: recording ? 'Finish' : 'Record', icon: <RecordIcon on={recording} />, on: recording, title: recording ? 'Finish recording' : 'Record a lecture or a call' },
  ]

  const send = () => {
    const t = text.trim()
    if (!t) return
    window.watson.trayAsk(t)
    setText('')
  }

  return (
    <div ref={rootRef} className="tray enter" data-material={solid ? 'solid' : 'native'} onKeyDown={onNavKey}>
      <header className="tray-head">
        <Orb phase={phase} size={34} />
        <div className="tray-head-text">
          <div className="tray-title">Watson</div>
          <div className="tray-status" aria-live="polite" data-tone={live && !['listening', 'thinking', 'speaking'].includes(phase) ? live.tone : undefined}>
            {status}
          </div>
        </div>
      </header>

      <div className="tray-actions" role="toolbar" aria-label="Watson" data-nav-group="actions">
        {actions.map((a) => (
          <button
            key={a.id}
            type="button"
            className="tray-action"
            data-nav
            data-action={a.id}
            data-on={a.on ? 'true' : undefined}
            aria-pressed={a.id === 'mute' || a.id === 'hide' ? Boolean(a.on) : undefined}
            aria-label={a.title}
            aria-keyshortcuts={a.keys || undefined}
            title={a.keys ? `${a.title}  ${a.keys}` : a.title}
            onClick={() => window.watson.trayAction(a.id)}
          >
            <span className="tray-badge">{a.icon}</span>
            <span className="tray-action-label">{a.label}</span>
          </button>
        ))}
      </div>

      <form
        className="tray-ask"
        data-nav-group="ask"
        onSubmit={(e) => {
          e.preventDefault()
          send()
        }}
      >
        <input
          ref={inputRef}
          data-nav
          className="tray-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Ask Watson…"
          aria-label="Ask Watson"
          spellCheck={false}
          autoComplete="off"
        />
        {text.trim() ? (
          <button type="submit" className="tray-round send" data-nav aria-label="Send">
            <ArrowUp size={15} />
          </button>
        ) : (
          <button type="button" className="tray-round mic" data-nav aria-label="Dictate" onClick={() => window.watson.trayAction('dictate')}>
            <Mic size={15} />
          </button>
        )}
      </form>

      {waiting.length > 0 && (
        <div className="tray-waiting" data-nav-group="waiting">
          <div className="tray-waiting-title">Waiting on you</div>
          {waiting.map((a) => (
            <button
              key={a.id}
              type="button"
              className="tray-wait"
              data-nav
              data-ask={a.id}
              onClick={() => {
                window.watson.showAsk(a.id)
                window.watson.trayAction('close')
              }}
            >
              <span className="tray-wait-mark">{a.agent.slice(0, 1)}</span>
              <span className="tray-wait-text">
                <span className="tray-wait-agent">{a.agent}</span>
                <span className="tray-wait-q">{a.question}</span>
              </span>
            </button>
          ))}
        </div>
      )}

      {chips.length > 0 && (
        <div className="tray-chips" data-nav-group="chips">
          {chips.map((c) => (
            <button
              key={c.key}
              type="button"
              className="tray-chip"
              data-nav
              data-chip={c.key}
              onClick={() => (c.action ? window.watson.trayAction(c.action) : c.ask && window.watson.trayAsk(c.ask))}
            >
              <span className="tray-chip-icon">
                {c.key === 'draft' ? <Pencil size={12} /> : c.key === 'weather' ? <WeatherIcon code={1} size={13} /> : <Calendar size={12} />}
              </span>
              <span className="tray-chip-label">{c.label}</span>
            </button>
          ))}
        </div>
      )}

      <footer className="tray-foot">
        <div data-nav-group="foot">
          <button type="button" className="tray-row" data-nav onClick={() => window.watson.trayAction('settings')}>
            <span>Settings…</span>
            <kbd>⌘,</kbd>
          </button>
        </div>
        <div data-nav-group="foot">
          <button type="button" className="tray-row" data-nav onClick={() => window.watson.trayAction('quit')}>
            <span>Quit Watson</span>
            <kbd>⌘Q</kbd>
          </button>
        </div>
      </footer>
    </div>
  )
}
