// The dashboard's Brain tab: what Watson knows about the user, kept on this Mac. A hero orb with the
// areas around it (sized by how often they come up), one card per area (its own little orb, facts,
// people, goals; click to edit, ⊖ to forget), preferences, gentle suggestions, and the two switches
// (learning, sharing context with the user's AI apps). Every change is saved at once.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { BrainArea, BrainItem, BrainView, ItemKind } from '@shared/profile'
import { ORB_COLORS, ORB_SHAPES, SHAPE_LABEL, type OrbShape } from '@shared/orbShapes'
import { Check, Close, Lock, Plus, Refresh } from './components/Icons'
import { Orb } from './components/Orb'

/** A soft neural sparkle for the nav. */
export const BrainGlyph = ({ size = 13 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden>
    <circle cx="8" cy="8" r="1.6" fill="currentColor" stroke="none" />
    <circle cx="3" cy="4" r="1.1" />
    <circle cx="13" cy="4.5" r="1.1" />
    <circle cx="4" cy="12.5" r="1.1" />
    <circle cx="12.5" cy="12" r="1.1" />
    <path d="M4 4.6 6.7 7.2M12 5.2 9.3 7.2M4.9 11.8 6.9 9.1M11.6 11.3 9.2 9.1" opacity="0.8" />
  </svg>
)

const KIND_TITLE: Record<ItemKind, string> = { fact: 'Facts', pref: 'How they like it', goal: 'Goals and projects', task: 'Routines', person: 'People' }
const ORDER: ItemKind[] = ['fact', 'goal', 'task', 'pref']

function ago(ms: number): string {
  if (!ms) return 'Not yet'
  const m = Math.round((Date.now() - ms) / 60_000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  const d = Math.round(h / 24)
  return d === 1 ? 'yesterday' : `${d} days ago`
}

function Switch({ on, label, onChange }: { on: boolean; label: string; onChange: (on: boolean) => void }) {
  return (
    <label className="brain-switch">
      <span>{label}</span>
      <button role="switch" aria-checked={on} aria-label={label} className={on ? 'toggle on' : 'toggle'} onClick={() => onChange(!on)} />
    </label>
  )
}

/** One fact: click to edit (Enter saves, Esc cancels), ⊖ to forget. */
function Row({ item, onSave, onForget }: { item: BrainItem; onSave: (t: string) => void; onForget: () => void }) {
  const [edit, setEdit] = useState(false)
  const [text, setText] = useState(item.text)
  useEffect(() => setText(item.text), [item.text])
  if (edit)
    return (
      <div className="brain-row editing">
        <input
          autoFocus
          className="brain-input"
          value={text}
          maxLength={120}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => {
            setEdit(false)
            if (text.trim() && text.trim() !== item.text) onSave(text.trim())
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
            if (e.key === 'Escape') {
              setText(item.text)
              setEdit(false)
            }
          }}
        />
      </div>
    )
  return (
    <div className={`brain-row ${item.source}`} data-id={item.id}>
      <button className="brain-text" title="Click to edit" onClick={() => setEdit(true)}>
        {item.text}
      </button>
      {item.source === 'you' && <span className="brain-told" title="You told Watson this" />}
      <button className="brain-forget" aria-label="Forget" title="Forget" onClick={onForget}>
        <span />
      </button>
    </div>
  )
}

function AddRow({ placeholder, onAdd }: { placeholder: string; onAdd: (t: string) => void }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  if (!open)
    return (
      <button className="brain-add" onClick={() => setOpen(true)}>
        <Plus size={10} /> Add
      </button>
    )
  const done = () => {
    if (text.trim()) onAdd(text.trim())
    setText('')
    setOpen(false)
  }
  return (
    <input
      autoFocus
      className="brain-input"
      placeholder={placeholder}
      value={text}
      maxLength={120}
      onChange={(e) => setText(e.target.value)}
      onBlur={done}
      onKeyDown={(e) => {
        if (e.key === 'Enter') done()
        if (e.key === 'Escape') {
          setText('')
          setOpen(false)
        }
      }}
    />
  )
}

function AreaCard({ a, all, active, onHover }: { a: BrainArea; all: BrainArea[]; active: number; onHover: (id: string | null) => void }) {
  const [menu, setMenu] = useState(false)
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState(a.name)
  const edit = window.watson.brainEdit
  const people = a.items.filter((i) => i.kind === 'person')
  return (
    <section className="brain-card" data-area={a.name} style={{ ['--area' as string]: a.color }} onMouseEnter={() => onHover(a.id)} onMouseLeave={() => onHover(null)}>
      <header className="brain-card-head">
        <button className="brain-card-orb" aria-label="Shape and colour" title="Shape and colour" onClick={() => setMenu(!menu)}>
          <Orb phase="idle" size={40} area={{ shape: a.shape, color: a.color }} hold />
        </button>
        <div className="brain-card-title">
          {naming ? (
            <input
              autoFocus
              className="brain-input name"
              value={name}
              maxLength={32}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => {
                setNaming(false)
                if (name.trim() && name.trim() !== a.name) void edit({ type: 'renameArea', id: a.id, name: name.trim() })
                else setName(a.name)
              }}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            />
          ) : (
            <h3 onClick={() => setNaming(true)} title="Click to rename">
              <span className="brain-emoji">{a.icon}</span> {a.name}
            </h3>
          )}
          <small>
            {a.items.length} thing{a.items.length === 1 ? '' : 's'}
            {active ? ` · came up ${active}×` : ''}
          </small>
        </div>
        <button className="brain-more" aria-label="Area options" onClick={() => setMenu(!menu)}>
          <span />
          <span />
          <span />
        </button>
      </header>
      {menu && (
        <div className="brain-menu">
          <div className="brain-menu-label">Shape</div>
          <div className="brain-shapes">
            {ORB_SHAPES.map((sh: OrbShape) => (
              <button key={sh} className={sh === a.shape ? 'brain-shape on' : 'brain-shape'} data-shape={sh} title={SHAPE_LABEL[sh]} onClick={() => void edit({ type: 'styleArea', id: a.id, shape: sh })}>
                {SHAPE_LABEL[sh]}
              </button>
            ))}
          </div>
          <div className="brain-menu-label">Colour</div>
          <div className="brain-colors">
            {ORB_COLORS.map((c) => (
              <button key={c} className={c === a.color ? 'brain-color on' : 'brain-color'} style={{ background: c }} aria-label={c} onClick={() => void edit({ type: 'styleArea', id: a.id, color: c })} />
            ))}
          </div>
          <div className="brain-menu-actions">
            {all.length > 1 && (
              <select
                className="brain-merge"
                value=""
                onChange={(e) => {
                  if (e.target.value) void edit({ type: 'mergeArea', from: a.id, into: e.target.value })
                }}
              >
                <option value="">Merge into…</option>
                {all
                  .filter((x) => x.id !== a.id)
                  .map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
              </select>
            )}
            <button
              className="brain-danger"
              onClick={() => {
                if (confirm(`Forget everything in ${a.name}?`)) void edit({ type: 'removeArea', id: a.id })
              }}
            >
              Forget area
            </button>
          </div>
        </div>
      )}
      <div className="brain-items">
        {ORDER.map((k) => {
          const list = a.items.filter((i) => i.kind === k)
          if (!list.length) return null
          return (
            <div key={k} className="brain-group">
              {k !== 'fact' && <div className="brain-group-label">{KIND_TITLE[k]}</div>}
              {list.map((i) => (
                <Row key={i.id} item={i} onSave={(t) => void edit({ type: 'update', id: i.id, text: t })} onForget={() => void edit({ type: 'remove', id: i.id })} />
              ))}
            </div>
          )
        })}
        {people.length > 0 && (
          <div className="brain-group">
            <div className="brain-group-label">People</div>
            <div className="brain-chips">
              {people.map((p) => (
                <span key={p.id} className="brain-chip" data-id={p.id}>
                  {p.text}
                  <button aria-label="Forget" onClick={() => void edit({ type: 'remove', id: p.id })}>
                    <Close size={7} />
                  </button>
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
      <AddRow placeholder={`Something about ${a.name}`} onAdd={(t) => void edit({ type: 'add', area: a.name, kind: 'fact', text: t })} />
    </section>
  )
}

/** The areas around the hero orb, each node sized by how often it came up. */
function Constellation({ areas, activity, focus, onHover }: { areas: BrainArea[]; activity: Record<string, number>; focus: string | null; onHover: (id: string | null) => void }) {
  const max = Math.max(1, ...areas.map((a) => activity[a.id] ?? 0))
  const W = 560
  const H = 250
  return (
    <svg className="brain-map" viewBox={`0 0 ${W} ${H}`} aria-hidden>
      {areas.map((a, i) => {
        const ang = -Math.PI / 2 + ((i + 0.5) / areas.length) * Math.PI * 2
        const x = W / 2 + Math.cos(ang) * 225
        const y = H / 2 + Math.sin(ang) * 98
        const r = 4 + 6 * Math.sqrt((activity[a.id] ?? 0) / max)
        const on = focus === a.id
        return (
          <g key={a.id} className={on ? 'node on' : 'node'} onMouseEnter={() => onHover(a.id)} onMouseLeave={() => onHover(null)}>
            <line x1={W / 2} y1={H / 2} x2={x} y2={y} stroke={a.color} strokeOpacity={on ? 0.5 : 0.16} strokeWidth="1" strokeDasharray="2 4" />
            <circle cx={x} cy={y} r={r + 7} fill={a.color} opacity={on ? 0.22 : 0.1} />
            <circle cx={x} cy={y} r={r} fill={a.color} opacity={0.9} />
            <text x={x} y={y + r + 15} textAnchor="middle">
              {a.name}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

export function BrainPage() {
  const [v, setV] = useState<BrainView | null>(null)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<string | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    const load = () => void window.watson.brain().then(setV)
    load()
    return window.watson.onBrain(load)
  }, [])

  const areas = useMemo(() => v?.profile.areas ?? [], [v])
  const focus = areas.find((a) => a.id === hover)
  const p = v?.profile
  const empty = !!p && !areas.length && !p.prefs.length
  const setFlag = async (patch: { learnAboutMe?: boolean; shareContext?: boolean }) => {
    await window.watson.setSettings(patch)
    setV(await window.watson.brain())
  }
  const update = async () => {
    setBusy(true)
    setResult(null)
    const r = await window.watson.brainDigest()
    setBusy(false)
    setResult(r.usd > 0 ? `${r.message} · $${r.usd < 0.001 ? r.usd.toFixed(5) : r.usd.toFixed(4)}` : r.message)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setResult(null), 8000)
  }

  if (!v || !p) return null
  return (
    <div className="brain-page">
      <header className="brain-hero">
        <div className="brain-hero-art">
          {!empty && <Constellation areas={areas} activity={v.activity} focus={hover} onHover={setHover} />}
          <div className="brain-hero-orb">
            <Orb phase="idle" size={200} area={focus ? { shape: focus.shape, color: focus.color } : null} hold={Boolean(focus)} />
          </div>
        </div>
        <div className="brain-hero-text">
          <h2>What I know about you</h2>
          <p>
            <Lock size={9} /> On this Mac only · updated {ago(p.lastDigestAt || p.updatedAt)}
          </p>
        </div>
        <div className="brain-switches">
          <Switch on={v.learning} label="Learning" onChange={(on) => void setFlag({ learnAboutMe: on })} />
          <Switch on={v.shareContext} label="Share context with your AI apps" onChange={(on) => void setFlag({ shareContext: on })} />
        </div>
      </header>

      {empty ? (
        <div className="brain-empty">
          <p>Nothing yet. I learn from our conversations once a day, or tell me “remember that…”.</p>
        </div>
      ) : (
        <div className="brain-grid">
          {areas.map((a) => (
            <AreaCard key={a.id} a={a} all={areas} active={v.activity[a.id] ?? 0} onHover={setHover} />
          ))}
          <section className="brain-card prefs" data-area="Preferences">
            <header className="brain-card-head">
              <span className="brain-card-glyph">⚙︎</span>
              <div className="brain-card-title">
                <h3>Preferences</h3>
                <small>How you like things done</small>
              </div>
            </header>
            <div className="brain-items">
              {p.prefs.map((i) => (
                <Row key={i.id} item={i} onSave={(t) => void window.watson.brainEdit({ type: 'update', id: i.id, text: t })} onForget={() => void window.watson.brainEdit({ type: 'remove', id: i.id })} />
              ))}
            </div>
            <AddRow placeholder="e.g. Short answers, no emojis" onAdd={(t) => void window.watson.brainEdit({ type: 'add', area: 'Preferences', kind: 'pref', text: t })} />
          </section>
          {p.suggestions.length > 0 && (
            <section className="brain-card suggestions">
              <header className="brain-card-head">
                <span className="brain-card-glyph">✦</span>
                <div className="brain-card-title">
                  <h3>Suggestions</h3>
                  <small>Ideas from what I noticed</small>
                </div>
              </header>
              <div className="brain-items">
                {p.suggestions.map((s) => (
                  <div key={s.id} className="brain-suggestion">
                    <span>{s.text}</span>
                    <button aria-label="Dismiss" title="Dismiss" onClick={() => void window.watson.brainEdit({ type: 'dismissSuggestion', id: s.id })}>
                      <Close size={8} />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      <footer className="brain-foot">
        <button className="brain-update" disabled={busy} onClick={() => void update()}>
          {busy ? <span className="spinner" /> : <Refresh size={12} />} Update now
        </button>
        <span className="brain-result">
          {result ? (
            <>
              <Check size={10} /> {result}
            </>
          ) : v.newTurns ? (
            `${v.newTurns} new to learn from`
          ) : (
            ''
          )}
        </span>
        <span className="brain-spacer" />
        <button
          className="brain-danger"
          onClick={() => {
            if (confirm('Forget everything Watson knows about you? This can’t be undone.')) void window.watson.brainForgetAll().then(setV)
          }}
        >
          Forget everything
        </button>
      </footer>
    </div>
  )
}
