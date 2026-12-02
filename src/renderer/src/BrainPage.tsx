// The dashboard's Brain tab: what Watson knows about the user, kept on this Mac. A hero orb with the
// areas orbiting it (sized by how much is known, haloed by how often they come up), then a grid of equal tiles: one per area (its
// own little orb and the first few things in it), preferences and gentle suggestions. A tile opens
// in a sheet (it grows out of the tile) where everything can be edited: click a fact to change it,
// ⊖ to forget, the orb for shape and colour. The two switches: learning, and sharing context with
// the user's AI apps. Every change is saved at once.
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'motion/react'
import { PREFS_AREA, type BrainArea, type BrainItem, type BrainSuggestion, type BrainView, type ItemKind } from '@shared/profile'
import { ORB_COLORS, ORB_SHAPES, SHAPE_LABEL, type OrbShape } from '@shared/orbShapes'
import { Check, Close, Gear, Lock, Plus, Refresh, Sparkle } from './components/Icons'
import { Orb } from './components/Orb'

/** Rows a tile shows before "+N more". */
const PEEK = 5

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

/** An area, everything in it editable (shown in the sheet). */
function AreaCard({ a, all, active }: { a: BrainArea; all: BrainArea[]; active: number }) {
  const [menu, setMenu] = useState(false)
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState(a.name)
  const edit = window.watson.brainEdit
  const people = a.items.filter((i) => i.kind === 'person')
  return (
    <section className="brain-card" data-area={a.name} style={{ ['--area' as string]: a.color }}>
      <header className="brain-card-head">
        <button className="brain-card-orb" aria-label="Shape and colour" title="Shape and colour" aria-expanded={menu} onClick={() => setMenu(!menu)}>
          <Orb phase="idle" size={72} area={{ shape: a.shape, color: a.color }} hold />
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
              {a.name}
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

/** The areas orbiting the hero orb: each node sized by how much Watson knows there, its halo by how often it
 *  came up. They sweep out from the centre once when the page opens, then hold still. */
function Constellation({ areas, activity, focus, onHover }: { areas: BrainArea[]; activity: Record<string, number>; focus: string | null; onHover: (id: string | null) => void }) {
  const most = Math.max(1, ...areas.map((a) => a.items.length))
  const busiest = Math.max(1, ...areas.map((a) => activity[a.id] ?? 0))
  const W = 600
  const H = 196
  return (
    <svg className="brain-map" viewBox={`0 0 ${W} ${H}`} aria-hidden>
      {areas.map((a, i) => {
        const ang = -Math.PI / 2 + ((i + 0.5) / areas.length) * Math.PI * 2
        const x = W / 2 + Math.cos(ang) * 240
        const y = H / 2 - 8 + Math.sin(ang) * 66
        const r = 4 + 7 * Math.sqrt(a.items.length / most)
        const halo = r + 4 + 6 * Math.sqrt((activity[a.id] ?? 0) / busiest)
        const on = focus === a.id
        return (
          <g
            key={a.id}
            className={on ? 'node on' : 'node'}
            data-area={a.name}
            data-size={a.items.length}
            style={{ ['--dx' as string]: `${W / 2 - x}px`, ['--dy' as string]: `${H / 2 - y}px`, animationDelay: `${i * 45}ms` }}
            onMouseEnter={() => onHover(a.id)}
            onMouseLeave={() => onHover(null)}
          >
            <line x1={W / 2} y1={H / 2} x2={x} y2={y} stroke={a.color} strokeOpacity={on ? 0.5 : 0.16} strokeWidth="1" strokeDasharray="2 4" />
            <circle cx={x} cy={y} r={halo} fill={a.color} opacity={on ? 0.22 : 0.1} />
            <circle cx={x} cy={y} r={r} fill={a.color} opacity={0.9} />
            <text x={x} y={y + halo + 11} textAnchor="middle">
              {a.name}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

/** The rarely used, can't-be-undone things sit behind a "…" button, not out in the open. */
function FootMenu({ onForgetAll }: { onForgetAll: () => void }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('mousedown', away)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('mousedown', away)
      window.removeEventListener('keydown', key)
    }
  }, [open])
  return (
    <div className="brain-foot-menu" ref={box}>
      <button className="brain-more" aria-label="More" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span />
        <span />
        <span />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div className="brain-pop" role="menu" initial={{ opacity: 0, y: 4, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: 0.97 }} transition={{ duration: 0.16 }}>
            <button
              role="menuitem"
              className="brain-danger"
              onClick={() => {
                setOpen(false)
                onForgetAll()
              }}
            >
              Forget everything
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

/** The global preferences (plus anything the digest filed under an area called "Preferences"). */
function PrefsCard({ items }: { items: BrainItem[] }) {
  const edit = window.watson.brainEdit
  return (
    <section className="brain-card prefs" data-area={PREFS_AREA}>
      <header className="brain-card-head">
        <span className="brain-card-glyph">
          <Gear size={26} />
        </span>
        <div className="brain-card-title">
          <h3>{PREFS_AREA}</h3>
          <small>How you like things done</small>
        </div>
      </header>
      <div className="brain-items">
        {items.map((i) => (
          <Row key={i.id} item={i} onSave={(t) => void edit({ type: 'update', id: i.id, text: t })} onForget={() => void edit({ type: 'remove', id: i.id })} />
        ))}
      </div>
      <AddRow placeholder="e.g. Short answers, no emojis" onAdd={(t) => void edit({ type: 'add', area: PREFS_AREA, kind: 'pref', text: t })} />
    </section>
  )
}

function SuggestionsCard({ list }: { list: BrainSuggestion[] }) {
  return (
    <section className="brain-card suggestions" data-area="Suggestions">
      <header className="brain-card-head">
        <span className="brain-card-glyph">
          <Sparkle size={24} />
        </span>
        <div className="brain-card-title">
          <h3>Suggestions</h3>
          <small>Ideas from what I noticed</small>
        </div>
      </header>
      <div className="brain-items">
        {list.map((s) => (
          <div key={s.id} className="brain-suggestion">
            <span>{s.text}</span>
            <button aria-label="Dismiss" title="Dismiss" onClick={() => void window.watson.brainEdit({ type: 'dismissSuggestion', id: s.id })}>
              <Close size={8} />
            </button>
          </div>
        ))}
        {!list.length && <p className="brain-none">Nothing right now.</p>}
      </div>
    </section>
  )
}

type TileData = { id: string; kind: 'area' | 'prefs' | 'suggestions'; name: string; color: string; area?: BrainArea; lines: string[]; people: string[]; sub: string }

/** One equal-size tile: the area's orb, name, the first few things in it, and how many more. */
function Tile({ t, onOpen, onHover }: { t: TileData; onOpen: () => void; onHover: (id: string | null) => void }) {
  const total = t.lines.length + (t.people.length ? 1 : 0)
  const more = Math.max(0, total - PEEK)
  const lines = t.lines.slice(0, PEEK)
  return (
    <motion.button
      layoutId={`brain-${t.id}`}
      className={`brain-tile ${t.kind}`}
      data-area={t.name}
      style={{ ['--area' as string]: t.color, borderRadius: 16 }}
      onClick={onOpen}
      onMouseEnter={() => t.area && onHover(t.area.id)}
      onMouseLeave={() => onHover(null)}
      onFocus={() => t.area && onHover(t.area.id)}
      onBlur={() => onHover(null)}
      aria-haspopup="dialog"
    >
      <span className="brain-tile-head">
        {t.area ? (
          <Orb phase="idle" size={34} area={{ shape: t.area.shape, color: t.area.color }} hold />
        ) : (
          <span className="brain-tile-glyph">{t.kind === 'prefs' ? <Gear size={16} /> : <Sparkle size={15} />}</span>
        )}
        <span className="brain-tile-title">
          <strong>{t.name}</strong>
          <small>{t.sub}</small>
        </span>
      </span>
      <span className="brain-tile-body">
        {lines.map((l, i) => (
          <span key={i} className="brain-peek">
            {l}
          </span>
        ))}
        {lines.length < PEEK && t.people.length > 0 && <span className="brain-peek people">{t.people.join(', ')}</span>}
        {!total && <span className="brain-peek none">{t.kind === 'suggestions' ? 'Nothing right now' : 'Nothing yet'}</span>}
      </span>
      <span className="brain-tile-foot">{more > 0 ? `+${more} more` : total ? '' : 'Add something'}</span>
    </motion.button>
  )
}

/** The open tile, grown into a centred sheet. Esc, the ✕ or a click outside closes it. */
function TileSheet({ id, onClose, children }: { id: string; onClose: () => void; children: React.ReactNode }) {
  const sheet = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null
    sheet.current?.focus()
    const key = (e: KeyboardEvent) => {
      // An input's own Esc cancels its edit first.
      if (e.key === 'Escape' && !(e.target instanceof HTMLInputElement)) onClose()
    }
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('keydown', key)
      back?.focus?.()
    }
  }, [onClose])
  return createPortal(
    <motion.div className="brain-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <motion.div ref={sheet} layoutId={`brain-${id}`} className="brain-sheet" role="dialog" aria-modal="true" tabIndex={-1} style={{ borderRadius: 20 }} transition={{ type: 'spring', stiffness: 420, damping: 38 }}>
        <motion.div className="brain-sheet-body" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { delay: 0.08, duration: 0.18 } }} exit={{ opacity: 0, transition: { duration: 0.08 } }}>
          {children}
        </motion.div>
        <button className="brain-sheet-close" aria-label="Close" title="Close" onClick={onClose}>
          <Close size={11} />
        </button>
      </motion.div>
    </motion.div>,
    document.body,
  )
}

const isPrefsArea = (a: BrainArea) => a.name.trim().toLowerCase().replace(/s$/, '') === 'preference'
const ITEM_ORDER: ItemKind[] = ['fact', 'goal', 'task', 'pref']

export function BrainPage() {
  const [v, setV] = useState<BrainView | null>(null)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<string | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    const load = () => void window.watson.brain().then(setV)
    load()
    return window.watson.onBrain(load)
  }, [])

  const p = v?.profile
  // An area the digest called "Preferences" joins the preferences tile: one name, one place.
  const prefArea = useMemo(() => p?.areas.find(isPrefsArea), [p])
  const areas = useMemo(() => (p?.areas ?? []).filter((a) => a !== prefArea), [p, prefArea])
  const prefItems = useMemo(() => [...(p?.prefs ?? []), ...(prefArea?.items ?? [])], [p, prefArea])
  const open = openId ? areas.find((a) => a.id === openId) : undefined
  const focus = areas.find((a) => a.id === hover) ?? open
  const empty = !!p && !areas.length && !prefItems.length

  const tiles = useMemo<TileData[]>(() => {
    if (!p) return []
    const out: TileData[] = areas.map((a) => {
      const things = ITEM_ORDER.flatMap((k) => a.items.filter((i) => i.kind === k)).map((i) => i.text)
      const n = a.items.length
      const came = v?.activity[a.id] ?? 0
      return { id: a.id, kind: 'area', name: a.name, color: a.color, area: a, lines: things, people: a.items.filter((i) => i.kind === 'person').map((i) => i.text), sub: `${n} thing${n === 1 ? '' : 's'}${came ? ` · came up ${came}×` : ''}` }
    })
    out.push({ id: 'prefs', kind: 'prefs', name: PREFS_AREA, color: '#a9b4ff', lines: prefItems.map((i) => i.text), people: [], sub: 'How you like things done' })
    if (p.suggestions.length) out.push({ id: 'suggestions', kind: 'suggestions', name: 'Suggestions', color: '#ffd479', lines: p.suggestions.map((s) => s.text), people: [], sub: 'Ideas from what I noticed' })
    return out
  }, [p, areas, prefItems, v])
  // The open tile went away (merged, forgotten, the last suggestion dismissed): close the sheet.
  const openTile = tiles.find((t) => t.id === openId)
  useEffect(() => {
    if (openId && v && !openTile) setOpenId(null)
  }, [openId, openTile, v])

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
  const close = useMemo(() => () => setOpenId(null), [])

  if (!v || !p) return null
  return (
    <div className="brain-page">
      <header className="brain-hero">
        <div className="brain-hero-art">
          {!empty && <Constellation areas={areas} activity={v.activity} focus={focus?.id ?? null} onHover={setHover} />}
          <div className="brain-hero-orb">
            <Orb phase="idle" size={128} area={focus ? { shape: focus.shape, color: focus.color } : null} hold={Boolean(focus)} />
          </div>
        </div>
        <div className="brain-hero-text">
          <h2>What I know about you</h2>
          <p>
            <Lock size={9} /> On this Mac only · {p.lastDigestAt || p.updatedAt ? `updated ${ago(p.lastDigestAt || p.updatedAt)}` : 'nothing learned yet'}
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
          <button className="brain-add" onClick={() => setOpenId('prefs')}>
            <Plus size={10} /> Add a preference
          </button>
        </div>
      ) : (
        <div className="brain-grid">
          {tiles.map((t) => (
            <Tile key={t.id} t={t} onOpen={() => setOpenId(t.id)} onHover={setHover} />
          ))}
        </div>
      )}

      <AnimatePresence>
        {openId && (openTile || openId === 'prefs') && (
          <TileSheet key={openId} id={openId} onClose={close}>
            {open ? <AreaCard a={open} all={areas} active={v.activity[open.id] ?? 0} /> : openId === 'suggestions' ? <SuggestionsCard list={p.suggestions} /> : <PrefsCard items={prefItems} />}
          </TileSheet>
        )}
      </AnimatePresence>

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
        <FootMenu
          onForgetAll={() => {
            if (confirm('Forget everything Watson knows about you? This can’t be undone.')) void window.watson.brainForgetAll().then(setV)
          }}
        />
      </footer>
    </div>
  )
}

