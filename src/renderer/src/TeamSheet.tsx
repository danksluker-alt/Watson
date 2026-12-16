// Your AI team (AI agents page → the team button): every AI Watson knows, with two switches each. "Watson uses it":
// Watson may hand work to it (and it shows wherever you pick an AI). "On this page": its desk shows here (a hidden
// desk still shows while it works or needs you). Rules in src/shared/team.ts; saved by main.
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { TeamRow } from '@shared/team'
import { DESK_OF } from '@shared/partner'
import { AgentsList } from './AgentsList'
import { AgentMark } from './components/AgentMark'
import { Close } from './components/Icons'

function Switch({ on, label, disabled, title, onChange }: { on: boolean; label: string; disabled?: boolean; title?: string; onChange: (v: boolean) => void }) {
  return (
    <label className={`switch-row team-switch${disabled ? ' off' : ''}`} title={title}>
      <input type="checkbox" role="switch" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} aria-label={label} />
      <i aria-hidden />
    </label>
  )
}

export function TeamSheet({ onClose }: { onClose: () => void }) {
  const [rows, setRows] = useState<TeamRow[] | null>(null)
  const [filter, setFilter] = useState<'all' | 'used' | 'shown'>('all')
  // Your agents (the same list as Settings, Today and the typing box), and the AIs it covers so they aren't listed twice.
  const [mine, setMine] = useState<string[]>([])
  useEffect(() => {
    const take = (s: { partners?: { id: string }[] }) => setMine((s.partners ?? []).map((p) => p.id))
    void window.watson.getState().then(take)
    const off = window.watson.onState(take)
    void window.watson.teamGet().then(setRows)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => {
      off()
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])
  const covered = new Set([...Object.values(DESK_OF), 'claude-duet'])
  const list = (rows ?? []).filter((r) => !covered.has(r.id)).filter((r) => (filter === 'used' ? r.enabled : filter === 'shown' ? r.shown && r.enabled : true))
  const parentName = (id: string) => rows?.find((r) => r.id === id)?.name ?? id
  return createPortal(
    <div className="team-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <section className="team-sheet" role="dialog" aria-label="Your AI team">
        <header className="team-head">
          <div>
            <h2>Your agents</h2>
            <p className="team-count">
              <b>{mine.length}</b> on · drag to change their order and keys
            </p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close" title="Close (Esc)">
            <Close size={13} />
          </button>
        </header>
        <div className="team-agents">
          <AgentsList list={mine} />
        </div>
        <h3 className="team-sub">Other AI apps</h3>
        <div className="team-filters" role="tablist" aria-label="Show">
          {(
            [
              ['all', 'All'],
              ['used', 'Watson uses'],
              ['shown', 'On this page'],
            ] as const
          ).map(([k, label]) => (
            <button key={k} role="tab" aria-selected={filter === k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>
              {label}
            </button>
          ))}
        </div>
        <div className="team-cols" aria-hidden>
          <span />
          <span />
          <span title="Watson may hand work to it">Watson uses</span>
          <span title="Its desk shows on this page">On this page</span>
        </div>
        <ul className="team-list">
          {list.map((r) => (
            <li key={r.id} className={`team-row${r.enabled ? '' : ' unused'}${r.modeOf ? ' mode' : ''}`} data-agent={r.id}>
              <span className="team-mark">
                <AgentMark name={r.name} size={22} />
              </span>
              <span className="team-name">
                <b>{r.name}</b>
                <small>{r.modeOf ? `Part of ${parentName(r.modeOf)}` : r.kind === 'app' ? 'Mac app' : 'Website'}</small>
              </span>
              <Switch
                on={r.enabled}
                label={`Watson uses ${r.name}`}
                disabled={Boolean(r.modeOf)}
                title={r.modeOf ? `Comes with ${parentName(r.modeOf)}` : r.enabled ? `Watson hands work to ${r.name}` : `Let Watson use ${r.name}`}
                onChange={(v) => void window.watson.teamUse(r.id, v).then(setRows)}
              />
              <Switch on={r.shown && r.enabled} label={`Show ${r.name} on this page`} disabled={!r.enabled} title={r.enabled ? (r.shown ? 'Its desk shows here' : 'Hidden here (it still shows while it works or needs you)') : 'Turn it on first'} onChange={(v) => void window.watson.teamShow(r.id, v).then(setRows)} />
            </li>
          ))}
          {rows && !list.length && <li className="team-empty">None yet</li>}
        </ul>
        <footer className="team-foot">
          <button className="link" onClick={() => window.watson.openSettings()} title="Other AI apps on this Mac (Codex, Cursor…) are added in Settings → Advanced → Other AI apps">
            Add another AI app…
          </button>
        </footer>
      </section>
    </div>,
    document.body,
  )
}
