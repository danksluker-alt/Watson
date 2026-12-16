// AI agents → Connections: everything Watson can reach, in the order it reaches for it.
//   1. Your AIs' connections: what Claude / ChatGPT reach through their own connectors (hover one for the account).
//   2. Watson's own connections: apps Watson uses itself (MCP servers): status, sign-in, key, on/off.
//   3. Copy from your other apps: servers Claude, Claude Code, Cursor, Windsurf or Codex already use.
//   4. Built into your Mac: the apps Watson uses with no connection at all.
//   5. Let other AI apps use Watson.
// "Add a connection" opens one sheet: ready-made apps (one click, or a key), "through your AI", or any address/command.
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { SERVICES } from '@shared/connectors'
import type { AgentLink, ConnectionsView, Preset } from '@shared/connections'
import { AgentMark } from './components/AgentMark'
import { Check, Close, Plus, Warning } from './components/Icons'
import { ServiceMark } from './components/ServiceMark'
import { Collapse } from './components/Collapse'
import { AppMark } from './components/AppMark'
import { Mascot } from './components/Mascot'
import { WATSON_BEST } from '@shared/partner'
import type { AppMarkName } from '@shared/types'

const plain = (e: unknown) => String(e instanceof Error ? e.message : e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

/** The view, refreshed on focus; every action returns the new one. */
export function useConnections(): [ConnectionsView | null, (v: ConnectionsView) => void] {
  const [v, setV] = useState<ConnectionsView | null>(null)
  useEffect(() => {
    let on = true
    const load = () => void window.watson.connections.view().then((x) => on && setV(x))
    load()
    window.addEventListener('focus', load)
    return () => {
      on = false
      window.removeEventListener('focus', load)
    }
  }, [])
  return [v, setV]
}

const KIND: Record<AgentLink['kind'], string> = { connector: 'Connector', local: 'On this Mac' }
const SOURCE: Record<AgentLink['source'], string> = { seen: 'seen working', you: 'added by you', config: 'from its settings' }

/** An AI's connections as a small stack of logos; hovering opens the list, hovering a row shows its account. */
export function AgentLinksBadge({ links, agent }: { links: AgentLink[]; agent: string }) {
  if (!links.length) return null
  return (
    <span className="agent-links" tabIndex={0} aria-label={`${agent}'s connections: ${links.map((l) => l.name).join(', ')}`}>
      <span className="agent-links-stack" aria-hidden>
        {links.slice(0, 3).map((l) => (
          <ServiceMark key={l.service} name={l.name} size={16} />
        ))}
        {links.length > 3 && <span className="agent-links-more">+{links.length - 3}</span>}
      </span>
      <span className="agent-links-pop" role="tooltip">
        <b>{agent} can reach</b>
        {links.map((l) => (
          <span key={l.service} className="agent-link-row">
            <ServiceMark name={l.name} size={20} />
            <span className="agent-link-text">
              <span className="agent-link-name">{l.name}</span>
              <span className="agent-link-kind">{KIND[l.kind]}</span>
              <span className="agent-link-account">{l.account ?? (l.kind === 'local' ? 'Runs inside the app' : 'Account not seen yet')}</span>
            </span>
          </span>
        ))}
      </span>
    </span>
  )
}

const STATUS: Record<ConnectionsView['servers'][number]['status'], string> = { ready: 'Ready', new: 'Not checked yet', off: 'Off', 'sign-in': 'Needs sign-in', key: 'Needs its key', error: 'Problem' }

export function ConnectionsPage() {
  const [v, setV] = useConnections()
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState('')
  const [said, setSaid] = useState('')
  const run = async (key: string, fn: () => Promise<ConnectionsView>) => {
    setBusy(key)
    setSaid('')
    try {
      setV(await fn())
    } catch (e) {
      setSaid(plain(e))
    }
    setBusy('')
  }
  if (!v) return null
  // An AI app whose account a personal agent already lives in (Claude for Claude Duet) is shown once, on the agent's card.
  const homes = new Set(v.partners.map((p) => p.home))
  const apps = v.agents.filter((a) => !homes.has(a.id))
  return (
    <div className="cx-page">
      <section className="cx-section">
        <header className="cx-head">
          <h3>Your team</h3>
        </header>
        <div className="team">
          <WatsonCard v={v} />
          {v.partners.map((p, i) => (
            <PartnerCard key={p.id} p={p} index={i} busy={busy} run={run} />
          ))}
        </div>
      </section>

      <section className="cx-section">
        <header className="cx-head">
          <h3 title="What each AI app reaches with its own connectors. Watson hands those jobs to it.">Your AI apps</h3>
        </header>
        <div className="cx-agents">
          {apps.map((a) => (
            <AgentCard key={a.id} agent={a} busy={busy} run={run} />
          ))}
          {!apps.length && <p className="cx-empty">{v.agents.length ? 'All shown in your team above.' : 'Pick your AIs in Settings → Your agents.'}</p>}
        </div>
      </section>

      <section className="cx-section">
        <header className="cx-head">
          <h3 title="Apps Watson uses itself. Anything that sends, changes or deletes asks you first.">Watson’s connections</h3>
          <button className="btn small primary cx-add" onClick={() => setAdding(true)}>
            <Plus size={10} /> Add a connection
          </button>
        </header>
        <div className="cx-list">
          {v.servers.map((s) => (
            <div key={s.id} className="cx-row" data-status={s.status}>
              <ServiceMark name={s.name} site={s.site} size={30} />
              <div className="cx-row-text">
                <b>{s.name}</b>
                <span>
                  {s.account ? `${s.account} · ` : ''}
                  {s.tools ? `${s.tools} tools` : s.url ? new URL(s.url).host : s.command.split('/').pop()}
                  {s.from ? ` · from ${s.from}` : ''}
                </span>
                {s.status === 'error' && s.error && <span className="cx-error">{s.error}</span>}
              </div>
              <span className={`cx-status ${s.status}`}>{STATUS[s.status]}</span>
              <div className="cx-row-actions">
                {s.status === 'sign-in' && (
                  <button className="btn small primary" disabled={busy === s.id} onClick={() => run(s.id, () => window.watson.connections.signIn(s.id))}>
                    {busy === s.id ? 'Waiting for your browser…' : 'Sign in'}
                  </button>
                )}
                {s.status === 'key' && <KeyBox onSave={(k) => run(s.id, () => window.watson.connections.setKey(s.id, k))} />}
                {(s.status === 'new' || s.status === 'error' || s.status === 'ready') && (
                  <button className="btn small" disabled={busy === s.id} onClick={() => run(s.id, () => window.watson.connections.check(s.id))}>
                    {busy === s.id ? 'Checking…' : 'Check'}
                  </button>
                )}
                <button
                  className={`cx-toggle${s.enabled ? ' on' : ''}`}
                  role="switch"
                  aria-checked={s.enabled}
                  aria-label={`${s.name} on`}
                  onClick={() => run(s.id, () => window.watson.connections.enable(s.id, !s.enabled))}
                >
                  <i />
                </button>
                <RemoveButton name={s.name} onRemove={() => run(s.id, () => window.watson.connections.remove(s.id))} />
              </div>
            </div>
          ))}
          {!v.servers.length && (
            <button className="cx-empty-add" onClick={() => setAdding(true)}>
              <Plus size={12} /> Connect Notion, Linear, GitHub, a folder… or any app with an MCP server
            </button>
          )}
        </div>
        {said && <p className="cx-said">{said}</p>}
      </section>

      {v.importable.length > 0 && (
        <section className="cx-section">
          <header className="cx-head">
            <h3 title="Servers your other AI apps already use. Their keys go to your Keychain.">Copy from your other apps</h3>
          </header>
          {v.notice && <p className="cx-said">{v.notice}</p>}
          <div className="cx-imports">
            {v.importable.map((g) => (
              <ImportGroup key={g.app} group={g} busy={busy === `import:${g.app}`} onCopy={(names) => run(`import:${g.app}`, () => window.watson.connections.importFrom(g.app, names))} />
            ))}
          </div>
        </section>
      )}

      <section className="cx-section">
        <header className="cx-head">
          <h3 title="Claude and other apps can read your calendar, reminders and widgets through Watson. Anything they add asks you first.">Let other AI apps use Watson</h3>
        </header>
        <div className="cx-list">
          <div className="cx-row">
            <span className="cx-row-text">
              <b>Share Watson with other AI apps</b>
              <span>{v.sharing.inClaude ? 'Added to Claude' : 'Not added to Claude yet'}</span>
            </span>
            <div className="cx-row-actions">
              {!v.sharing.inClaude && (
                <button
                  className="btn small"
                  disabled={busy === 'claude'}
                  onClick={() =>
                    run('claude', async () => {
                      setSaid(await window.watson.connect.addToClaude())
                      return window.watson.connections.view()
                    })
                  }
                >
                  {busy === 'claude' ? 'Waiting for your OK…' : 'Add to Claude'}
                </button>
              )}
              <button
                className={`cx-toggle${v.sharing.on ? ' on' : ''}`}
                role="switch"
                aria-checked={v.sharing.on}
                aria-label="Share Watson"
                onClick={() =>
                  run('share', async () => {
                    await window.watson.connect.setMcpServer(!v.sharing.on)
                    return window.watson.connections.view()
                  })
                }
              >
                <i />
              </button>
            </div>
          </div>
        </div>
      </section>

      {adding && <AddSheet v={v} onClose={() => setAdding(false)} onDone={(next) => setV(next)} />}
    </div>
  )
}

const HOME_NAME: Record<string, string> = { claude: 'Claude', chatgpt: 'ChatGPT', grok: 'Grok', 'meta-ai': 'Meta AI' }

/** A Mac app's real icon (read from this Mac), else our own drawing. */
const iconAsks = new Map<string, Promise<string | undefined>>()
function MacApp({ id, size = 30 }: { id: string; size?: number }) {
  const [icon, setIcon] = useState<string | undefined>()
  useEffect(() => {
    if (!iconAsks.has(id)) iconAsks.set(id, window.watson.appIcon(id as AppMarkName).catch(() => undefined))
    let live = true
    void iconAsks.get(id)!.then((u) => {
      if (!u) iconAsks.delete(id) // not ready yet (the helper starting): asked again next time
      if (live) setIcon(u)
    })
    return () => {
      live = false
    }
  }, [id])
  return <AppMark app={id as AppMarkName} icon={icon} size={size} />
}

/** Watson: the Mac's own apps and widgets (no accounts, no keys), each with a dot for whether macOS lets it in. */
function WatsonCard({ v }: { v: ConnectionsView }) {
  return (
    <article className="team-card watson">
      <header className="team-head">
        <span className="team-face">
          <Mascot finish="phosphor" mood="rest" size={34} still />
        </span>
        <span className="team-title">
          <b>Watson</b>
          <small>This Mac</small>
        </span>
      </header>
      <div className="team-best" aria-label="Best at">
        {WATSON_BEST.map((b) => (
          <span key={b}>{b}</span>
        ))}
      </div>
      <div className="team-apps">
        {v.builtIn.map((b) => (
          <span key={b.id} className={`team-app${b.ok ? '' : ' off'}`} title={b.ok ? `${b.name}: ${b.about}` : `${b.name}: allow it in System Settings → Privacy & Security`}>
            <span className="team-app-icon">
              <MacApp id={b.id} />
              <i className={`team-dot${b.ok ? ' ok' : ''}`} aria-hidden />
            </span>
            <span className="team-app-name">{b.name.replace(' & Spotify', '').replace('Desktop widgets', 'Widgets')}</span>
          </span>
        ))}
      </div>
    </article>
  )
}

/** A personal agent: what to hand it, its shortcut, and the online accounts it reaches (its AI app's connectors). */
function PartnerCard({ p, index, busy, run }: { p: ConnectionsView['partners'][number]; index: number; busy: string; run: (key: string, fn: () => Promise<ConnectionsView>) => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const agent = { id: p.home, name: p.name, links: p.links, connectUrl: p.connectUrl }
  return (
    <article className="team-card" style={{ '--tint': p.tint, '--i': index + 1 } as CSSProperties}>
      <header className="team-head">
        <span className="team-face ring">
          <AgentMark name={p.mark} size={30} />
        </span>
        <span className="team-title">
          <b>{p.name}</b>
          <small className="team-sign">
            {p.signedIn === true ? (
              <>
                <i className="team-dot ok" aria-hidden /> Signed in · in {HOME_NAME[p.home] ?? p.name}
              </>
            ) : p.signedIn === false ? (
              <>
                <i className="team-dot" aria-hidden /> Not signed in ·{' '}
                <button className="team-signin" onClick={() => window.watson.partnerOpen(p.id)}>
                  Sign in
                </button>
              </>
            ) : (
              <>In {HOME_NAME[p.home] ?? p.name}</>
            )}
          </small>
        </span>
        {p.key && (
          <kbd className="pa-key" title={`Press ${p.key} anywhere to talk to ${p.name.split(' ')[0]}`}>
            {p.key}
          </kbd>
        )}
      </header>
      <div className="team-best" aria-label="Best at">
        {p.best.map((b) => (
          <span key={b}>{b}</span>
        ))}
      </div>
      <div className="cx-chips team-links">
        {p.links.map((l) => (
          <span key={l.service} className="cx-chip" tabIndex={0}>
            <ServiceMark name={l.name} size={18} />
            <span className="cx-chip-name">{l.name}</span>
            <span className="cx-chip-tip" role="tooltip">
              <b>{l.name}</b>
              <span>
                {KIND[l.kind]} · {SOURCE[l.source]}
              </span>
              <span className="cx-chip-account">{l.account ?? (l.kind === 'local' ? 'Runs inside the app' : 'Account not seen yet')}</span>
            </span>
            {l.source === 'you' && (
              <button className="cx-chip-x" aria-label={`Remove ${l.name}`} disabled={busy === `${p.home}:${l.service}`} onClick={() => run(`${p.home}:${l.service}`, () => window.watson.connections.unlink(p.home, l.service))}>
                <Close size={7} />
              </button>
            )}
          </span>
        ))}
        {/* These are the apps the agent reaches through its own connectors (Gmail, Calendar…), not its sign-in. */}
        {!p.links.length && (
          <span className="team-none" title={`Apps ${p.name.split(' ')[0]} can use for you, like Gmail or Google Calendar. Add the ones you've connected in ${HOME_NAME[p.home] ?? p.name}.`}>
            No connected apps yet
          </span>
        )}
        <button className="cx-chip add" onClick={() => setOpen((o) => !o)} aria-expanded={open} title={`Tell Watson which apps ${p.name.split(' ')[0]} is connected to`}>
          <Plus size={9} /> Add
        </button>
      </div>
      <Collapse open={open}>
        <LinkForm
          agent={agent}
          onSave={(service, account) =>
            run(`${p.home}:add`, async () => {
              const next = await window.watson.connections.link(p.home, service, account)
              setOpen(false)
              return next
            })
          }
        />
      </Collapse>
    </article>
  )
}

function AgentCard({ agent, busy, run }: { agent: ConnectionsView['agents'][number]; busy: string; run: (key: string, fn: () => Promise<ConnectionsView>) => Promise<void> }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="cx-agent">
      <header>
        <AgentMark name={agent.name} size={28} />
        <b>{agent.name}</b>
        <span className="cx-agent-count">{agent.links.length ? `${agent.links.length} connected` : 'Nothing seen yet'}</span>
      </header>
      <div className="cx-chips">
        {agent.links.map((l) => (
          <span key={l.service} className="cx-chip" tabIndex={0}>
            <ServiceMark name={l.name} size={18} />
            <span className="cx-chip-name">{l.name}</span>
            <span className="cx-chip-tip" role="tooltip">
              <b>{l.name}</b>
              <span>
                {KIND[l.kind]} · {SOURCE[l.source]}
              </span>
              <span className="cx-chip-account">{l.account ?? (l.kind === 'local' ? 'Runs inside the app' : 'Account not seen yet')}</span>
            </span>
            {l.source === 'you' && (
              <button
                className="cx-chip-x"
                aria-label={`Remove ${l.name}`}
                disabled={busy === `${agent.id}:${l.service}`}
                onClick={() => run(`${agent.id}:${l.service}`, () => window.watson.connections.unlink(agent.id, l.service))}
              >
                <Close size={7} />
              </button>
            )}
          </span>
        ))}
        <button className="cx-chip add" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          <Plus size={9} /> Add
        </button>
      </div>
      <Collapse open={open}>
        <LinkForm
          agent={agent}
          onSave={(service, account) =>
            run(`${agent.id}:add`, async () => {
              const next = await window.watson.connections.link(agent.id, service, account)
              setOpen(false)
              return next
            })
          }
        />
      </Collapse>
    </div>
  )
}

/** "Claude has Gmail as dana@…": the user tells Watson, with a link to the AI's own connectors page. */
function LinkForm({ agent, onSave }: { agent: ConnectionsView['agents'][number]; onSave: (service: string, account?: string) => void }) {
  const [service, setService] = useState('')
  const [account, setAccount] = useState('')
  return (
    <div className="cx-link-form">
      <div className="cx-pick" role="group" aria-label="Which app">
        {SERVICES.map((s) => (
          <button key={s.id} className={service === s.id ? 'on' : ''} onClick={() => setService(s.id)}>
            <ServiceMark name={s.name} size={16} /> {s.name}
          </button>
        ))}
      </div>
      <input className="cx-input" placeholder="Account (optional): you@gmail.com" value={account} onChange={(e) => setAccount(e.target.value)} />
      <div className="cx-form-actions">
        {agent.connectUrl && (
          <button className="btn small ghost" onClick={() => window.watson.connections.open(agent.connectUrl!)}>
            Connect more in {agent.name}
          </button>
        )}
        <button className="btn small primary" disabled={!service} onClick={() => onSave(service, account.trim() || undefined)}>
          Save
        </button>
      </div>
    </div>
  )
}

function KeyBox({ onSave }: { onSave: (k: string) => void }) {
  const [k, setK] = useState('')
  return (
    <span className="cx-keybox">
      <input type="password" className="cx-input small" placeholder="Paste the key" value={k} onChange={(e) => setK(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && k.trim() && onSave(k)} />
      <button className="btn small primary" disabled={!k.trim()} onClick={() => onSave(k)}>
        Save
      </button>
    </span>
  )
}

function RemoveButton({ name, onRemove }: { name: string; onRemove: () => void }) {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    if (!armed) return
    const t = setTimeout(() => setArmed(false), 4000)
    return () => clearTimeout(t)
  }, [armed])
  return (
    <button
      className={`cx-remove${armed ? ' armed' : ''}`}
      aria-label={armed ? `Remove ${name} for good` : `Remove ${name}`}
      title={armed ? 'Click again to remove' : 'Remove'}
      onClick={() => (armed ? onRemove() : setArmed(true))}
    >
      {armed ? 'Remove?' : <Close size={8} />}
    </button>
  )
}

function ImportGroup({ group, busy, onCopy }: { group: ConnectionsView['importable'][number]; busy: boolean; onCopy: (names: string[]) => void }) {
  const [picked, setPicked] = useState<string[]>([])
  return (
    <div className="cx-import">
      <header>
        <b>{group.app}</b>
        <button className="btn small primary" disabled={!picked.length || busy} onClick={() => onCopy(picked)}>
          {busy ? 'Copying…' : picked.length ? `Copy ${picked.length}` : 'Copy'}
        </button>
      </header>
      <div className="cx-chips">
        {group.servers.map((s) => {
          const on = picked.includes(s.name)
          return (
            <button key={s.name} className={`cx-chip pick${on ? ' on' : ''}`} aria-pressed={on} onClick={() => setPicked((p) => (on ? p.filter((x) => x !== s.name) : [...p, s.name]))}>
              {on ? <Check size={9} /> : <ServiceMark name={s.name} size={16} />}
              <span className="cx-chip-name">{s.name}</span>
              {s.keys > 0 && (
                <span className="cx-chip-meta">
                  {s.keys} key{s.keys === 1 ? '' : 's'}
                </span>
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}

// ---------------- Add a connection ----------------

function AddSheet({ v, onClose, onDone }: { v: ConnectionsView; onClose: () => void; onDone: (v: ConnectionsView) => void }) {
  const [preset, setPreset] = useState<Preset | 'custom' | null>(null)
  const direct = useMemo(() => v.catalog.filter((p) => p.how === 'direct'), [v.catalog])
  const viaAi = useMemo(() => v.catalog.filter((p) => p.how === 'ai'), [v.catalog])
  const have = new Set(v.servers.map((s) => s.preset).filter(Boolean))
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return createPortal(
    <div className="r-scrim" onClick={onClose}>
      <div className="r-sheet cx-sheet" role="dialog" aria-label="Add a connection" onClick={(e) => e.stopPropagation()}>
        <header className="r-sheet-head">
          {preset && (
            <button className="head-back" onClick={() => setPreset(null)}>
              ←
            </button>
          )}
          <b>{preset === 'custom' ? 'Any app' : preset ? preset.name : 'Add a connection'}</b>
          <button className="icon-btn" aria-label="Close" onClick={onClose}>
            <Close size={10} />
          </button>
        </header>
        <div className="r-sheet-body">
          {!preset ? (
            <>
              <p className="cx-sheet-lead">Watson uses these itself</p>
              <div className="cx-gallery">
                {direct.map((p) => (
                  <button key={p.id} className="cx-tile" data-preset={p.id} onClick={() => setPreset(p)} disabled={have.has(p.id)}>
                    <ServiceMark name={p.name} site={p.site} size={34} />
                    <b>{p.name}</b>
                    <span>{have.has(p.id) ? 'Connected' : p.about}</span>
                  </button>
                ))}
                <button className="cx-tile" data-preset="custom" onClick={() => setPreset('custom')}>
                  <span className="svc-mark letter plus" style={{ width: 34, height: 34, borderRadius: 10 }}>
                    <Plus size={14} />
                  </span>
                  <b>Any app</b>
                  <span>Its MCP address or command</span>
                </button>
              </div>
              <p className="cx-sheet-lead">Through your AI’s connectors</p>
              <div className="cx-gallery small">
                {viaAi.map((p) => (
                  <button key={p.id} className="cx-tile" data-preset={p.id} onClick={() => setPreset(p)}>
                    <ServiceMark name={p.name} site={p.site} size={26} />
                    <b>{p.name}</b>
                  </button>
                ))}
              </div>
            </>
          ) : preset === 'custom' ? (
            <CustomForm onDone={(n) => (onDone(n), onClose())} />
          ) : preset.how === 'ai' ? (
            <AiForm preset={preset} agents={v.agents} onDone={(n) => (onDone(n), onClose())} />
          ) : (
            <PresetForm preset={preset} onDone={(n) => (onDone(n), onClose())} />
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}

function useSubmit(onDone: (v: ConnectionsView) => void) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async (p: Parameters<typeof window.watson.connections.add>[0]) => {
    setBusy(true)
    setError('')
    try {
      const next = await window.watson.connections.add(p)
      const added = next.servers[next.servers.length - 1]
      if (added?.status === 'error' || added?.status === 'sign-in') setError(added.error ?? 'It was added, but the sign-in didn’t finish. Press Sign in on its row to try again.')
      onDone(next)
    } catch (e) {
      setError(plain(e))
    }
    setBusy(false)
  }
  return { busy, error, submit }
}

function PresetForm({ preset, onDone }: { preset: Preset; onDone: (v: ConnectionsView) => void }) {
  const [token, setToken] = useState('')
  const [folder, setFolder] = useState('')
  const { busy, error, submit } = useSubmit(onDone)
  const ready = (preset.auth !== 'token' || token.trim()) && (!preset.folder || folder)
  return (
    <div className="cx-form">
      <div className="cx-form-hero">
        <ServiceMark name={preset.name} site={preset.site} size={44} />
        <div>
          <b>{preset.name}</b>
          <span>{preset.about}</span>
        </div>
      </div>
      <ol className="cx-steps">
        {preset.auth === 'oauth' && <li>Press Connect: {preset.name}’s sign-in opens in your browser.</li>}
        {preset.auth === 'oauth' && <li>Allow Watson, then come back here. That’s it.</li>}
        {preset.auth === 'token' && (
          <li>
            Make a {preset.token?.label ?? 'key'}
            {preset.token?.help && (
              <>
                {' '}
                (
                <button className="link" onClick={() => window.watson.connections.open(preset.token!.help!)}>
                  open the page
                </button>
                )
              </>
            )}{' '}
            and paste it below. It’s kept in your Keychain.
          </li>
        )}
        {preset.auth === 'none' && preset.url && <li>Open {preset.name} on this Mac with its MCP server on, then press Connect.</li>}
        {preset.folder && <li>Pick the one folder Watson may read and change.</li>}
        {preset.command && !preset.folder && <li>It runs on this Mac (Node.js needed). Press Connect.</li>}
      </ol>
      {preset.auth === 'token' && <input type="password" className="cx-input" placeholder={preset.token?.label ?? 'Key'} value={token} onChange={(e) => setToken(e.target.value)} autoFocus />}
      {preset.folder && (
        <button className="btn small" onClick={async () => setFolder((await window.watson.connections.pickFolder()) ?? folder)}>
          {folder ? folder.replace(/^\/Users\/[^/]+/, '~') : 'Choose a folder…'}
        </button>
      )}
      {error && (
        <p className="cx-error">
          <Warning size={11} /> {error}
        </p>
      )}
      <div className="cx-form-actions">
        <button className="btn primary" disabled={!ready || busy} onClick={() => submit({ preset: preset.id, ...(token.trim() ? { token: token.trim() } : {}), ...(folder ? { folder } : {}) })}>
          {busy ? (preset.auth === 'oauth' ? 'Waiting for your browser…' : 'Connecting…') : 'Connect'}
        </button>
      </div>
    </div>
  )
}

function CustomForm({ onDone }: { onDone: (v: ConnectionsView) => void }) {
  const [name, setName] = useState('')
  const [address, setAddress] = useState('')
  const [token, setToken] = useState('')
  const { busy, error, submit } = useSubmit(onDone)
  const web = /^https?:\/\//i.test(address.trim())
  return (
    <div className="cx-form">
      <label className="cx-field">
        <span>Name</span>
        <input className="cx-input" placeholder="Zapier, Obsidian, my server…" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
      </label>
      <label className="cx-field">
        <span>Address or command</span>
        <input className="cx-input" placeholder="https://… or npx -y some-mcp-server" value={address} onChange={(e) => setAddress(e.target.value)} />
      </label>
      <label className="cx-field">
        <span>Key {web ? '(leave empty to sign in with your browser)' : '(optional)'}</span>
        <input type="password" className="cx-input" placeholder="Kept in your Keychain" value={token} onChange={(e) => setToken(e.target.value)} />
      </label>
      {error && (
        <p className="cx-error">
          <Warning size={11} /> {error}
        </p>
      )}
      <div className="cx-form-actions">
        <button
          className="btn primary"
          disabled={!name.trim() || !address.trim() || busy}
          onClick={() => submit({ name: name.trim(), address: address.trim(), ...(token.trim() ? { token: token.trim() } : {}) })}
        >
          {busy ? 'Connecting…' : 'Connect'}
        </button>
      </div>
    </div>
  )
}

function AiForm({ preset, agents, onDone }: { preset: Preset; agents: ConnectionsView['agents']; onDone: (v: ConnectionsView) => void }) {
  const withConnectors = agents.filter((a) => a.connectUrl)
  const [agent, setAgent] = useState(withConnectors[0]?.id ?? '')
  const [account, setAccount] = useState('')
  const a = agents.find((x) => x.id === agent)
  return (
    <div className="cx-form">
      <div className="cx-form-hero">
        <ServiceMark name={preset.name} site={preset.site} size={44} />
        <div>
          <b>{preset.name}</b>
          <span>Watson asks your AI to do it with its {preset.name} connector, and checks it’s the right account first.</span>
        </div>
      </div>
      {withConnectors.length ? (
        <>
          <div className="cx-pick" role="group" aria-label="Which AI">
            {withConnectors.map((x) => (
              <button key={x.id} className={agent === x.id ? 'on' : ''} onClick={() => setAgent(x.id)}>
                <AgentMark name={x.name} size={16} /> {x.name}
              </button>
            ))}
          </div>
          <ol className="cx-steps">
            <li>
              In {a?.name ?? 'your AI'}, connect {preset.name}{' '}
              {a?.connectUrl && (
                <button className="link" onClick={() => window.watson.connections.open(a.connectUrl!)}>
                  (open its connectors)
                </button>
              )}
              .
            </li>
            <li>Tell Watson which account it uses, so it can show it here.</li>
          </ol>
          <input className="cx-input" placeholder="Account (optional): you@gmail.com" value={account} onChange={(e) => setAccount(e.target.value)} />
          <div className="cx-form-actions">
            <button className="btn primary" disabled={!agent} onClick={async () => onDone(await window.watson.connections.link(agent, preset.service ?? preset.id, account.trim() || undefined))}>
              It’s connected
            </button>
          </div>
        </>
      ) : (
        <p className="cx-empty">Add Claude or ChatGPT in Settings → Your agents first.</p>
      )}
    </div>
  )
}
