// The dashboard's Brain tab: what Watson knows about the user. A plain header (how much it knows, when it last learned, Open
// notes = the ~/Watson Brain folder, Update now), a row showing which of the user's AIs have it too (Claude Code, Codex,
// Gemini CLI memory files, and new chats Watson starts) with the one share switch, then a grid of equal tiles: one per area,
// preferences and gentle suggestions. A tile opens in a sheet where everything can be edited (click a fact to change it,
// ⊖ to forget, the orb for shape and colour). Every change is saved at once and flows to the notes and the AIs.
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'motion/react'
import { PREFS_AREA, type BrainArea, type BrainItem, type BrainSuggestion, type BrainView, type ItemKind } from '@shared/profile'
import { ORB_COLORS, ORB_SHAPES, SHAPE_LABEL, type OrbShape } from '@shared/orbShapes'
import { Check, Close, Folder, Gear, Plus, Refresh, Sparkle } from './components/Icons'
import { AgentMark } from './components/AgentMark'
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

/** The logo each AI tool's memory file shows with (Codex is OpenAI's). */
const TARGET_MARK: Record<string, string> = { claude: 'Claude', codex: 'ChatGPT', gemini: 'Gemini', 'claude-web': 'Claude', 'chatgpt-web': 'ChatGPT' }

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
  const count = areas.reduce((n, a) => n + a.items.length, 0) + prefItems.length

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
    // Sharing changed: the AI tools' memory files follow at once (the block goes in or comes out).
    setV(await (patch.shareContext !== undefined ? window.watson.brainShareNow() : window.watson.brain()))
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
      <header className="brain-top">
        <div className="brain-top-orb">
          <Orb phase="idle" size={52} area={focus ? { shape: focus.shape, color: focus.color } : null} hold={Boolean(focus)} />
        </div>
        <div className="brain-top-text">
          <h2>What I know about you</h2>
          <p>
            {count ? `${count} thing${count === 1 ? '' : 's'}` : 'Nothing yet'} · {p.lastDigestAt || p.updatedAt ? `learned ${ago(p.lastDigestAt || p.updatedAt)}` : 'learns once a day'}
          </p>
        </div>
        <div className="brain-top-actions">
          <button className="brain-btn" onClick={() => window.watson.brainOpenFolder()} title={v.share?.folder}>
            <Folder size={12} /> Open notes
          </button>
          <button className="brain-btn main" disabled={busy} onClick={() => void update()}>
            {busy ? <span className="spinner" /> : <Refresh size={12} />} Update now
          </button>
        </div>
      </header>

      <section className={`brain-shared${v.shareContext ? '' : ' off'}`} aria-label="Shared with your AIs">
        <div className="brain-shared-head" title={v.shareContext ? 'A short version goes into each AI’s own memory, kept up to date in the background' : 'Only Watson uses it'}>
          <b>{v.shareContext ? 'Your AIs know this too' : 'Only Watson knows this'}</b>
        </div>
        <ul className="brain-shared-list">
          {(v.share?.targets ?? [])
            .filter((t) => t.installed)
            .map((t) => {
              const tip = t.shared
                ? `${t.web ? `In your ${t.name} personal instructions` : `In ${t.name}’s memory file`}${t.at ? `, updated ${ago(t.at)}` : ''}`
                : t.signedOut
                  ? `Sign in to ${t.name} in Watson to share with it`
                  : `${t.name}: not shared yet`
              const chip = (
                <>
                  <AgentMark name={TARGET_MARK[t.id] ?? t.name} size={18} />
                  <span>{t.name}</span>
                  {t.shared && <Check size={9} />}
                </>
              )
              return (
                <li key={t.id} data-target={t.id} className={`${t.shared ? 'on' : ''}${t.signedOut ? ' out' : ''}`} title={tip}>
                  {t.signedOut ? (
                    <button className="brain-chip-btn" onClick={() => window.watson.partnerToggle(t.id.replace(/-web$/, ''), true)}>
                      {chip}
                    </button>
                  ) : (
                    chip
                  )}
                </li>
              )
            })}
          <li className={v.shareContext ? 'on' : ''} title="Added to new chats Watson starts with your agents">
            <Sparkle size={12} />
            <span>New chats from Watson</span>
            {v.shareContext && <Check size={9} />}
          </li>
        </ul>
        <button role="switch" aria-checked={v.shareContext} aria-label="Share with your AIs" className={v.shareContext ? 'toggle on' : 'toggle'} onClick={() => void setFlag({ shareContext: !v.shareContext })} />
      </section>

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
        <Switch on={v.learning} label="Learn from my chats" onChange={(on) => void setFlag({ learnAboutMe: on })} />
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

