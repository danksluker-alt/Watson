// AI agents → Skills: every skill on this Mac (Claude, Claude Code, Codex, Watson's own) in one place. Search and filter
// by what it's for, which app has it, or which AI always gets it; open one to see what it does and its instructions,
// use it with any AI right now (behind the Send card), set the AIs it always goes with, and make or change your own.
// Pure rules: src/shared/skills.ts (skillTopic, filterSkills, planSkills).
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { SHARE_TARGETS, SOURCE_LABEL, TOPIC_LABEL, filterSkills, type Skill, type SkillSource, type SkillTopic } from '@shared/skills'
import type { SkillRow, UIState } from '@shared/types'
import { AgentMark } from './components/AgentMark'
import { Collapse } from './components/Collapse'
import { Close, Sparkle } from './components/Icons'
import { Markdown } from './components/Markdown'

type Owner = 'mine' | 'built' | 'all'
export type SkillSeed = { idea: string; agent?: string; n: number }

/** The rows as the shared rules' Skill (paths aren't needed on the page). */
const asSkill = (r: SkillRow): Skill => ({ id: r.id, name: r.name, description: r.description, sources: r.sources, paths: {}, size: r.size, ...(r.builtIn ? { builtIn: true } : {}) })

/** A topic's glyph: one small line drawing each, in its own tint (`.sk-topic.<topic>`). */
function TopicGlyph({ topic }: { topic: SkillTopic }) {
  const p = { width: 15, height: 15, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
  switch (topic) {
    case 'code':
      return (
        <svg {...p}>
          <path d="M8.5 7.5L4 12l4.5 4.5M15.5 7.5L20 12l-4.5 4.5M13.5 5.5l-3 13" />
        </svg>
      )
    case 'writing':
      return (
        <svg {...p}>
          <path d="M4.5 19.5l1-4L15.8 5.2a2 2 0 0 1 2.9 2.9L8.5 18.4z" />
          <path d="M13.8 7.2l2.9 2.9" />
        </svg>
      )
    case 'design':
      return (
        <svg {...p}>
          <path d="M12 4a8 8 0 1 0 0 16c1.2 0 1.6-.9 1.2-1.8-.5-1.1.2-2.2 1.4-2.2H17a3 3 0 0 0 3-3c0-5-3.6-9-8-9z" />
          <circle cx="8" cy="11" r="1" />
          <circle cx="11.5" cy="7.8" r="1" />
          <circle cx="15.5" cy="9.5" r="1" />
        </svg>
      )
    case 'documents':
      return (
        <svg {...p}>
          <path d="M7 3.8h6.5L18 8.3V19a1.2 1.2 0 0 1-1.2 1.2H7A1.2 1.2 0 0 1 5.8 19V5A1.2 1.2 0 0 1 7 3.8z" />
          <path d="M13.2 4v4.5H18M9 13h6M9 16.5h4" />
        </svg>
      )
    case 'research':
      return (
        <svg {...p}>
          <circle cx="10.5" cy="10.5" r="5.5" />
          <path d="M14.6 14.6l4.9 4.9" />
        </svg>
      )
    case 'marketing':
      return (
        <svg {...p}>
          <path d="M4.5 10v4h3l7 4V6l-7 4z" />
          <path d="M18 9.5a3.5 3.5 0 0 1 0 5" />
        </svg>
      )
    case 'data':
      return (
        <svg {...p}>
          <path d="M5 19.5V13M10 19.5V8M15 19.5v-5M20 19.5V5" />
        </svg>
      )
    case 'work':
      return (
        <svg {...p}>
          <rect x="4" y="7.5" width="16" height="11.5" rx="2" />
          <path d="M9 7.5V6a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 6v1.5M4 12.5h16" />
        </svg>
      )
    default:
      return <Sparkle size={14} />
  }
}

export function SkillsPage({ s, seed }: { s: UIState | null; seed?: SkillSeed | null }) {
  const [rows, setRows] = useState<SkillRow[] | null>(null)
  const [query, setQuery] = useState('')
  const [owner, setOwner] = useState<Owner>('mine')
  const [topic, setTopic] = useState<SkillTopic | 'all'>('all')
  const [source, setSource] = useState<SkillSource | 'all'>('all')
  const [agentFilter, setAgentFilter] = useState<string>('all')
  const [open, setOpen] = useState<string | null>(null)
  const [editing, setEditing] = useState<Draft | null>(null)
  // Every AI you hand work to, Claude Duet included (skills link to these ids; your personal agents use them too).
  const agents = s?.handTo ?? []

  const load = () => void window.watson.skillsList().then(setRows)
  useEffect(() => {
    load()
    const off = window.watson.onSkills(load)
    return off
  }, [])
  // "Make it a skill" from an AI's computer: the editor opens with that request as the idea.
  useEffect(() => {
    if (seed) setEditing({ name: '', description: '', body: '', idea: seed.idea, n: seed.n })
  }, [seed?.n])

  const all = rows ?? []
  const links = useMemo(() => Object.fromEntries(all.map((r) => [r.id, r.agents])), [rows])
  const base = filterSkills(all.map(asSkill), { query, owner })
  const counts = {
    mine: all.filter((r) => !r.builtIn).length,
    built: all.filter((r) => r.builtIn).length,
  }
  const topicOf = (id: string) => all.find((r) => r.id === id)?.topic ?? 'other'
  const topics = (Object.keys(TOPIC_LABEL) as SkillTopic[]).map((t) => [t, base.filter((k) => topicOf(k.id) === t).length] as const).filter(([, n]) => n > 0)
  const apps = (['watson', 'claude', 'claude-code', 'codex'] as SkillSource[]).filter((src) => base.some((k) => k.sources.includes(src)))
  const shown = filterSkills(base, { topic, source, agent: agentFilter === 'all' ? undefined : agentFilter, links })
    .map((k) => all.find((r) => r.id === k.id)!)
    .filter(Boolean)
  const linkedAny = all.some((r) => r.agents.length)

  if (rows === null) return <div className="sk-page" />
  return (
    <div className="sk-page">
      <div className="sk-top">
        <label className="sk-search">
          <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <circle cx="10.5" cy="10.5" r="6" />
            <path d="M15 15l4.5 4.5" />
          </svg>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search skills" aria-label="Search skills" spellCheck={false} />
          {query && (
            <button className="sk-clear" onClick={() => setQuery('')} title="Clear" aria-label="Clear the search">
              <Close size={10} />
            </button>
          )}
        </label>
        <button className="glass-btn sk-new" onClick={() => setEditing({ name: '', description: '', body: '', n: Date.now() })} title="Write down how you want a kind of job done, to use with any AI">
          + New skill
        </button>
      </div>

      <div className="sk-filters" role="toolbar" aria-label="Filter skills">
        <div className="segmented light sk-owner">
          {(
            [
              ['mine', 'Yours', counts.mine],
              ['built', 'Built-in', counts.built],
              ['all', 'All', all.length],
            ] as const
          ).map(([k, label, n]) => (
            <button key={k} className={owner === k ? 'on' : ''} aria-pressed={owner === k} onClick={() => setOwner(k)} title={k === 'built' ? 'Skills that came with your apps' : undefined}>
              {label}
              <span className="sk-n">{n}</span>
            </button>
          ))}
        </div>
        <div className="sk-chips">
          <button className={`sk-chip${topic === 'all' ? ' on' : ''}`} onClick={() => setTopic('all')}>
            Any topic
          </button>
          {topics.map(([t, n]) => (
            <button key={t} className={`sk-chip${topic === t ? ' on' : ''}`} data-topic={t} aria-pressed={topic === t} onClick={() => setTopic(topic === t ? 'all' : t)}>
              <span className={`sk-dot ${t}`} aria-hidden />
              {TOPIC_LABEL[t]}
              <span className="sk-n">{n}</span>
            </button>
          ))}
        </div>
        {(apps.length > 1 || linkedAny) && (
          <div className="sk-chips">
            {apps.length > 1 && (
              <>
                <button className={`sk-chip${source === 'all' ? ' on' : ''}`} onClick={() => setSource('all')}>
                  Any app
                </button>
                {apps.map((src) => (
                  <button key={src} className={`sk-chip${source === src ? ' on' : ''}`} data-source={src} aria-pressed={source === src} onClick={() => setSource(source === src ? 'all' : src)} title={`Skills ${SOURCE_LABEL[src]} has`}>
                    {SOURCE_LABEL[src]}
                  </button>
                ))}
              </>
            )}
            {linkedAny &&
              agents
                .filter((a) => all.some((r) => r.agents.includes(a.id) || r.agents.includes('*')))
                .map((a) => (
                  <button
                    key={a.id}
                    className={`sk-chip agent${agentFilter === a.id ? ' on' : ''}`}
                    data-agent={a.id}
                    aria-pressed={agentFilter === a.id}
                    onClick={() => setAgentFilter(agentFilter === a.id ? 'all' : a.id)}
                    title={`Skills that always go to ${a.name}`}
                  >
                    <AgentMark name={a.name} size={14} />
                    {a.name}
                  </button>
                ))}
          </div>
        )}
      </div>

      {!shown.length ? (
        <div className="lib-empty sk-empty">
          <div className="lib-empty-title">{all.length ? 'Nothing matches' : 'No skills yet'}</div>
          {all.length ? (
            <button
              className="glass-btn"
              onClick={() => {
                setQuery('')
                setTopic('all')
                setSource('all')
                setAgentFilter('all')
                setOwner('all')
              }}
            >
              Show every skill
            </button>
          ) : (
            <button className="glass-btn" onClick={() => setEditing({ name: '', description: '', body: '', n: Date.now() })}>
              + New skill
            </button>
          )}
        </div>
      ) : (
        <div className="sk-list">
          {shown.map((r) => (
            <SkillCard
              key={r.id}
              r={r}
              open={open === r.id}
              onToggle={() => setOpen(open === r.id ? null : r.id)}
              agents={agents}
              onEdit={(d) => setEditing(d)}
              onRows={setRows}
            />
          ))}
        </div>
      )}

      {editing &&
        createPortal(
          <SkillEditor
            draft={editing}
            onClose={() => setEditing(null)}
            onSaved={(id) => {
              setEditing(null)
              setOwner(all.find((r) => r.id === id)?.builtIn ? 'all' : owner)
              setOpen(id)
              load()
            }}
          />,
          document.body,
        )}
    </div>
  )
}

type AgentLite = { id: string; name: string }

function SkillCard({ r, open, onToggle, agents, onEdit, onRows }: { r: SkillRow; open: boolean; onToggle: () => void; agents: AgentLite[]; onEdit: (d: Draft) => void; onRows: (rows: SkillRow[]) => void }) {
  const [body, setBody] = useState<string | null>(null)
  const [to, setTo] = useState<string>('')
  const [ask, setAsk] = useState('')
  const [sent, setSent] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  useEffect(() => {
    if (open && body === null) void window.watson.skillBody(r.id).then(setBody)
  }, [open])
  const every = r.agents.includes('*')
  const linked = (id: string) => every || r.agents.includes(id)
  const target = agents.find((a) => a.id === to)
  const send = async () => {
    if (!target || !ask.trim() || sending) return
    setSending(true)
    setErr(null)
    const res = await window.watson.useSkill(r.id, target.id, ask.trim())
    setSending(false)
    if (res.error) return setErr(res.error)
    setSent(target.name)
    setAsk('')
  }
  const link = async (agent: string, on: boolean) => onRows(await window.watson.linkSkill(r.id, agent, on))
  const copy = async () => onEdit({ name: `${r.name}-mine`, description: r.description, body: (await window.watson.skillBody(r.id)) ?? '', n: Date.now() })

  return (
    <div className={`sk-card${open ? ' open' : ''}`} data-skill={r.id}>
      <button className="sk-head" onClick={onToggle} aria-expanded={open}>
        <span className={`sk-topic ${r.topic}`} title={TOPIC_LABEL[r.topic]} aria-hidden>
          <TopicGlyph topic={r.topic} />
        </span>
        <span className="sk-text">
          <span className="sk-name">
            {r.name}
            {r.builtIn && <span className="sk-tag">Built-in</span>}
          </span>
          <span className="sk-desc">{r.description || 'No description'}</span>
        </span>
        <span className="sk-side">
          {(every || r.agents.length > 0) && (
            <span className="sk-linked" title={every ? 'Goes with every AI' : `Always goes with ${r.agents.map((id) => agents.find((a) => a.id === id)?.name ?? id).join(', ')}`}>
              {every ? (
                <span className="sk-every">Every AI</span>
              ) : (
                r.agents.slice(0, 3).map((id) => {
                  const a = agents.find((x) => x.id === id)
                  return a ? <AgentMark key={id} name={a.name} size={16} /> : null
                })
              )}
            </span>
          )}
          <span className="sk-apps">
            {r.sources.map((src) => (
              <span key={src} className={`skill-app ${src}`}>
                {SOURCE_LABEL[src]}
              </span>
            ))}
          </span>
        </span>
      </button>
      <Collapse open={open}>
        <div className="sk-detail">
          <section className="sk-sec">
            <h4>Use it now</h4>
            <div className="sk-agents" role="radiogroup" aria-label="Which AI">
              {agents.map((a) => (
                <button key={a.id} role="radio" aria-checked={to === a.id} className={`sk-agent${to === a.id ? ' on' : ''}`} data-agent={a.id} onClick={() => setTo(a.id)}>
                  <AgentMark name={a.name} size={16} />
                  {a.name}
                </button>
              ))}
            </div>
            <Collapse open={Boolean(target)}>
              <div className="sk-ask">
                <textarea
                  value={ask}
                  onChange={(e) => {
                    setAsk(e.target.value)
                    setSent(null)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault()
                      void send()
                    }
                  }}
                  placeholder={target ? `What should ${target.name} do with it?` : ''}
                  aria-label="Your request"
                  rows={2}
                />
                <button className="btn primary sk-send" disabled={!ask.trim() || sending} onClick={() => void send()} title="You see it on a Send card before anything is typed">
                  {sending ? 'Getting it ready…' : `Send to ${target?.name ?? ''}`}
                </button>
              </div>
            </Collapse>
            {sent && <div className="sk-note ok">Ready on the Send card for {sent}.</div>}
            {err && <div className="sk-note err">{err}</div>}
          </section>

          <section className="sk-sec">
            <h4>Always use with</h4>
            <div className="sk-agents">
              <button className={`sk-agent every${every ? ' on' : ''}`} aria-pressed={every} onClick={() => void link('*', !every)} title="Every request to any AI carries this skill">
                Every AI
              </button>
              {agents.map((a) => (
                <button
                  key={a.id}
                  className={`sk-agent${linked(a.id) ? ' on' : ''}`}
                  aria-pressed={linked(a.id)}
                  disabled={every}
                  data-agent={a.id}
                  onClick={() => void link(a.id, !r.agents.includes(a.id))}
                  title={`Every request Watson hands to ${a.name} carries this skill`}
                >
                  <AgentMark name={a.name} size={16} />
                  {a.name}
                </button>
              ))}
            </div>
          </section>

          <section className="sk-sec">
            <h4>Instructions</h4>
            <div className="sk-body">{body === null ? <div className="sk-loading" /> : body ? <Markdown text={body.length > 6000 ? `${body.slice(0, 6000)}\n\n…` : body} /> : <span className="sk-desc">Empty</span>}</div>
          </section>

          <div className="sk-actions">
            {r.own ? (
              <button className="glass-btn" onClick={async () => onEdit({ id: r.id, name: r.name, description: r.description, body: (await window.watson.skillBody(r.id)) ?? '', n: Date.now() })}>
                Edit
              </button>
            ) : (
              <button className="glass-btn" onClick={() => void copy()} title="A copy of your own that you can change">
                Make my own copy
              </button>
            )}
            {SHARE_TARGETS.filter((t) => !r.sources.includes(t)).map((t) => (
              <button key={t} className="glass-btn quiet" onClick={() => window.watson.shareSkill(r.id, t)} title={`Copy it into ${SOURCE_LABEL[t]}'s skills, so ${SOURCE_LABEL[t]} has it too`}>
                + {SOURCE_LABEL[t]}
              </button>
            ))}
            <button className="glass-btn quiet" onClick={() => window.watson.openSkill(r.id)} title="Open its SKILL.md">
              Open file
            </button>
            {r.own && (
              <button className="glass-btn quiet sk-remove" onClick={() => window.watson.removeSkill(r.id)}>
                Remove
              </button>
            )}
          </div>
        </div>
      </Collapse>
    </div>
  )
}

type Draft = { id?: string; name: string; description: string; body: string; idea?: string; n: number }

function SkillEditor({ draft, onClose, onSaved }: { draft: Draft; onClose: () => void; onSaved: (id: string) => void }) {
  const [name, setName] = useState(draft.name)
  const [description, setDescription] = useState(draft.description)
  const [body, setBody] = useState(draft.body)
  const [idea, setIdea] = useState(draft.idea ?? '')
  const [busy, setBusy] = useState<'draft' | 'save' | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const first = useRef<HTMLTextAreaElement | HTMLInputElement | null>(null)
  const fromIdea = !draft.id && !draft.body
  useEffect(() => {
    first.current?.focus()
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [])
  const write = async () => {
    const text = (idea || body || description).trim()
    if (!text || busy) return
    setBusy('draft')
    setErr(null)
    const d = await window.watson.draftSkill(text)
    setBusy(null)
    if (d.error) return setErr(d.error)
    if (d.name && !name.trim()) setName(d.name)
    if (d.description) setDescription(d.description)
    if (d.body) setBody(d.body)
  }
  const save = async () => {
    if (busy) return
    setBusy('save')
    setErr(null)
    const res = await window.watson.saveSkill({ id: draft.id, name: name.trim(), description: description.trim(), body })
    setBusy(null)
    if (res.error || !res.id) return setErr(res.error ?? 'It wasn’t saved.')
    onSaved(res.id)
  }
  return (
    <div className="sk-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sk-editor" role="dialog" aria-label={draft.id ? 'Edit skill' : 'New skill'}>
        <header>
          <h3>{draft.id ? 'Edit skill' : 'New skill'}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close" title="Close">
            <Close size={11} />
          </button>
        </header>
        {fromIdea && (
          <label className="sk-field">
            <span>How do you want it done?</span>
            <textarea ref={(el) => void (first.current ??= el)} value={idea} onChange={(e) => setIdea(e.target.value)} rows={3} placeholder="e.g. Tutoring reports: warm, three parts (what we did, what clicked, next time), under 150 words" />
            <button className="glass-btn sk-write" disabled={!idea.trim() || busy !== null} onClick={() => void write()} title="One quick, cheap AI call turns this into a skill you can edit">
              {busy === 'draft' ? 'Writing…' : body ? 'Write it again' : 'Write it for me'}
            </button>
          </label>
        )}
        <label className="sk-field">
          <span>Name</span>
          <input ref={(el) => void (!fromIdea && (first.current ??= el))} value={name} onChange={(e) => setName(e.target.value)} placeholder="tutoring-reports" spellCheck={false} />
        </label>
        <label className="sk-field">
          <span>When to use it</span>
          <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Writing a tutoring report for a parent after a session" />
        </label>
        <label className="sk-field grow">
          <span>Instructions</span>
          <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={10} placeholder={'# Goal\n1. …\n2. …'} spellCheck />
        </label>
        {err && <div className="sk-note err">{err}</div>}
        <footer>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={!name.trim() || !body.trim() || !description.trim() || busy !== null} onClick={() => void save()}>
            {busy === 'save' ? 'Saving…' : 'Save skill'}
          </button>
        </footer>
      </div>
    </div>
  )
}
