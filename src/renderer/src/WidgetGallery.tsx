// The widget gallery, like the Mac's: kinds on the left (Watson's own, then websites), live previews
// in each size on the right. A click on a preview adds it; so does dragging it onto the dashboard.
// A kind that needs one thing (a city, a symbol, cities, an address) asks for it in one field.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { Block, DashKind, DashWidget, TileSize } from '@shared/types'
import { DASH_KINDS, kindInfo, SPAN } from '@shared/tiles'
import { hostName, normalizeUrl, presetOf, presetUrl, WEB_PRESETS, type WebPreset } from '@shared/webclips'
import { Check, Chevron, Close, Location, Lock, Search } from './components/Icons'
import { KindIcon, TileBody } from './widgets/DashTile'
import { looksFor, WIDGET_LOOKS, type WidgetLook } from '@shared/today'

/** `look`: where it sits on Today (Small, Medium, Large, Wide); only when the gallery shows looks. */
export type GalleryPick = { kind: DashKind; params: Record<string, string>; size: TileSize; look?: WidgetLook }

/** Things other than widgets the gallery can offer first (Today's own cards, a section): a list entry and its pane. */
export type GalleryExtra = { id: string; name: string; icon: ReactNode; group: string; render: () => ReactNode }

export const DRAG_TYPE = 'application/x-watson-widget'
const CELL = 100
const GAP = 12
const SIZE_NAME: Record<TileSize, string> = { small: 'Small', medium: 'Medium', large: 'Large' }

const ABOUT: Record<DashKind, string> = {
  weather: 'Conditions and forecast',
  calendar: 'Today and what’s next',
  reminders: 'Your open reminders',
  stock: 'Price and chart',
  clock: 'Time around the world',
  battery: 'This Mac’s charge',
  nowPlaying: 'Spotify or Music',
  notes: 'Your latest notes',
  mail: 'Unread mail',
  timers: 'Timers and alarms',
  web: 'Any site you sign in to',
}

/** What the gallery shows on the right: a Watson kind or a website preset. */
type Sel = { kind: Exclude<DashKind, 'web'> } | { kind: 'web'; preset: WebPreset; text?: string } | { kind: 'extra'; id: string }

const DEFAULTS: Partial<Record<DashKind, Record<string, string>>> = { stock: { symbol: 'AAPL' }, clock: { cities: 'London,Tokyo' } }

export function WidgetGallery({
  edit,
  onAdd,
  onSave,
  onClose,
  looks,
  extras = [],
  start,
  label,
  hideKinds = [],
}: {
  edit?: DashWidget
  onAdd: (p: GalleryPick) => void
  onSave: (id: string, params: Record<string, string>, size: TileSize, look?: WidgetLook) => void
  onClose: () => void
  /** Today's gallery: each widget is offered as Small, Medium, Large and Wide (where it sits on the page). */
  looks?: boolean
  extras?: GalleryExtra[]
  /** What opens first: an extra's id, or a widget kind. */
  start?: string
  label?: string
  /** Kinds already offered by an extra (Watson's own weather, music, reminders): left out so nothing shows twice. */
  hideKinds?: DashKind[]
}) {
  const [sel, setSel] = useState<Sel>(() =>
    edit && edit.kind !== 'web'
      ? { kind: edit.kind }
      : start && extras.some((x) => x.id === start)
        ? { kind: 'extra', id: start }
        : start && DASH_KINDS.some((k) => k.kind === start && k.kind !== 'web')
          ? { kind: start as Exclude<DashKind, 'web'> }
          : { kind: 'weather' },
  )
  const [search, setSearch] = useState('')
  const [more, setMore] = useState(false)
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])

  const q = search.trim().toLowerCase()
  const kinds = DASH_KINDS.filter((k) => k.kind !== 'web' && !hideKinds.includes(k.kind) && (!q || k.name.toLowerCase().includes(q)))
  const presets = WEB_PRESETS.filter((p) => (!q || p.name.toLowerCase().includes(q)) && (q || more || !p.more || p.id === 'any'))
  const hiddenMore = !q && !more ? WEB_PRESETS.filter((p) => p.more).length : 0
  // An address typed in the search ("hills.app", "https://…"): offered as a website right away.
  const typed = /\./.test(q) ? normalizeUrl(search.trim()) : null
  const isSel = (s: Sel) => s.kind === sel.kind && (s.kind !== 'web' || (sel.kind === 'web' && sel.preset.id === s.preset.id)) && (s.kind !== 'extra' || (sel.kind === 'extra' && sel.id === s.id))
  const shownExtras = extras.filter((x) => !q || x.name.toLowerCase().includes(q))
  const extraGroups = [...new Set(shownExtras.map((x) => x.group))]
  const extra = sel.kind === 'extra' ? extras.find((x) => x.id === sel.id) : undefined

  // On document.body: inside the dashboard's page the hero (Watson's face, your agents) was drawn over it.
  return createPortal(
    <div className={dragging ? 'wg-back dragging' : 'wg-back'} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`${edit ? 'wg editing' : 'wg'}${looks ? ' with-looks' : ''}`} role="dialog" aria-label={edit ? 'Edit widget' : (label ?? 'Widget gallery')}>
        {!edit && (
          <aside className="wg-side">
            <label className="wg-search">
              <Search size={12} />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search" aria-label="Search widgets" />
            </label>
            <div className="wg-list">
              {typed && (
                <button className={sel.kind === 'web' && sel.text === search.trim() ? 'wg-kind wg-addsite on' : 'wg-kind wg-addsite'} onClick={() => setSel({ kind: 'web', preset: presetOf('any')!, text: search.trim() })}>
                  <KindIcon kind="web" preset="any" url={typed} size={22} />
                  <span>Add {hostName(typed)}</span>
                </button>
              )}
              {extraGroups.map((g) => (
                <div key={g} className="wg-extra-group">
                  <div className="wg-group">{g}</div>
                  {shownExtras
                    .filter((x) => x.group === g)
                    .map((x) => (
                      <button key={x.id} className={isSel({ kind: 'extra', id: x.id }) ? 'wg-kind on' : 'wg-kind'} data-extra={x.id} onClick={() => setSel({ kind: 'extra', id: x.id })}>
                        <span className="wg-extra-icon">{x.icon}</span>
                        <span>{x.name}</span>
                      </button>
                    ))}
                </div>
              ))}
              {kinds.length > 0 && <div className="wg-group">{looks ? 'More widgets' : 'Watson'}</div>}
              {kinds.map((k) => (
                <button key={k.kind} className={isSel({ kind: k.kind as Exclude<DashKind, 'web'> }) ? 'wg-kind on' : 'wg-kind'} data-kind={k.kind} onClick={() => setSel({ kind: k.kind as Exclude<DashKind, 'web'> })}>
                  <KindIcon kind={k.kind} size={22} />
                  <span>{k.name}</span>
                </button>
              ))}
              {presets.length > 0 && <div className="wg-group">Websites</div>}
              {presets
                .sort((a, b) => Number(b.id === 'any') - Number(a.id === 'any'))
                .map((p) => (
                  <button key={p.id} className={isSel({ kind: 'web', preset: p }) ? 'wg-kind on' : 'wg-kind'} data-preset={p.id} onClick={() => setSel({ kind: 'web', preset: p })}>
                    <KindIcon kind="web" preset={p.id} size={22} />
                    <span>{p.name}</span>
                  </button>
                ))}
              {!kinds.length && !presets.length && !shownExtras.length && (
                <>{!typed && <div className="wg-none">No widgets</div>}</>
              )}
              {hiddenMore > 0 && (
                <button className="wg-more" onClick={() => setMore(true)}>
                  <Chevron size={10} /> More
                </button>
              )}
            </div>
          </aside>
        )}
        <div className="wg-main">
          <button className="icon-btn wg-close" aria-label="Close" title="Close" onClick={onClose}>
            <Close size={12} />
          </button>
          {sel.kind === 'extra' ? (
            <div className="wg-extra-pane" key={sel.id}>
              {extra?.render()}
            </div>
          ) : sel.kind === 'web' ? (
            <WebPane key={sel.preset.id + (sel.text ?? '')} preset={sel.preset} initial={sel.text} looks={looks} onAdd={(p) => (onAdd(p), onClose())} />
          ) : (
            <KindPane key={sel.kind + (edit?.id ?? '')} kind={sel.kind} edit={edit} looks={looks} onAdd={onAdd} onSave={(params, size, look) => (onSave(edit!.id, params, size, look), onClose())} onDrag={setDragging} />
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}

function Head({ kind, preset, url, title, about }: { kind: DashKind; preset?: string; url?: string; title: string; about: string }) {
  return (
    <header className="wg-head">
      <KindIcon kind={kind} preset={preset} url={url} size={40} />
      <div>
        <h2>{title}</h2>
        <p>{about}</p>
      </div>
    </header>
  )
}

/** The boxes a kind is offered in: its sizes on the dashboard, or Today's looks (Small, Medium, Large, Wide). */
type Offer = { key: string; name: string; size: TileSize; look?: WidgetLook; cols: number; rows: number }
function offersFor(kind: DashKind, looks?: boolean): Offer[] {
  if (!looks) return kindInfo(kind).sizes.map((size) => ({ key: size, name: SIZE_NAME[size], size, cols: SPAN[size].cols, rows: SPAN[size].rows }))
  return looksFor(kind).map((id) => {
    const l = WIDGET_LOOKS.find((x) => x.id === id)!
    return { key: id, name: l.name, size: l.tile, look: id, cols: id === 'wide' ? 4 : SPAN[l.tile].cols, rows: SPAN[l.tile].rows }
  })
}

function KindPane({
  kind,
  edit,
  looks,
  onAdd,
  onSave,
  onDrag,
}: {
  kind: Exclude<DashKind, 'web'>
  edit?: DashWidget
  looks?: boolean
  onAdd: (p: GalleryPick) => void
  onSave: (params: Record<string, string>, size: TileSize, look?: WidgetLook) => void
  onDrag: (on: boolean) => void
}) {
  const info = kindInfo(kind)
  const [params, setParams] = useState<Record<string, string>>(edit?.params ?? DEFAULTS[kind] ?? {})
  const [block, setBlock] = useState<Block | null | undefined>(undefined)
  const [added, setAdded] = useState<string | null>(null)
  const key = JSON.stringify(params)
  // A click that wobbled a few pixels starts a drag in Chromium and the click never fires: a drag that
  // ends where it started (dropped nowhere, moved < 12 px) counts as the click.
  const downAt = useRef<{ x: number; y: number } | null>(null)
  const choose = (o: Offer) => {
    if (edit) return onSave(pick(o).params, o.size, o.look)
    onAdd(pick(o))
    setAdded(o.key)
    setTimeout(() => setAdded((a) => (a === o.key ? null : a)), 1400)
  }

  useEffect(() => {
    let live = true
    setBlock(undefined)
    void window.watson.dashPreview(kind, params).then((b) => live && setBlock(b))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, key])

  const missing = block === null && (kind === 'weather' ? Boolean(params.location) : kind === 'stock')
  const pick = (o: Offer): GalleryPick => ({
    kind,
    params: block?.type === 'weather' && params.location ? { location: block.data.place } : block?.type === 'stock' ? { symbol: block.data.symbol } : params,
    size: o.size,
    ...(o.look ? { look: o.look } : {}),
  })
  const cell = looks ? 84 : CELL

  return (
    <>
      <Head kind={kind} title={info.name} about={ABOUT[kind]} />
      {info.param && <ParamField kind={kind} params={params} onChange={setParams} missing={missing} />}
      {kind === 'notes' && <NotePicker params={params} onChange={setParams} />}
      <div className={looks ? 'wg-previews looks' : 'wg-previews'}>
        {offersFor(kind, looks).map((o) => {
          const { size } = o
          const w = o.cols * cell + (o.cols - 1) * GAP
          const h = o.rows * cell + (o.rows - 1) * GAP
          const k = cell / 150
          return (
            <div key={o.key} className="wg-preview-wrap">
              <button
                className={`wg-preview${added === o.key ? ' added' : ''}${missing ? ' off' : ''}`}
                data-size={size}
                data-look={o.look}
                aria-label={`${edit ? 'Use' : 'Add'} ${o.name} ${info.name}`}
                disabled={missing}
                draggable={!edit && !missing}
                onMouseDown={(e) => (downAt.current = { x: e.clientX, y: e.clientY })}
                style={{ width: w, height: h, fontSize: 13 * k, borderRadius: 22 * k }}
                onDragStart={(e) => {
                  e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(pick(o)))
                  e.dataTransfer.effectAllowed = 'copy'
                  setTimeout(() => onDrag(true), 0)
                }}
                onDragEnd={(e) => {
                  onDrag(false)
                  const d = downAt.current
                  if (e.dataTransfer.dropEffect === 'none' && d && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 12) choose(o)
                }}
                onClick={() => choose(o)}
              >
                {block === undefined ? <div className="wt wt-loading" /> : <TileBody kind={kind} b={block} size={size} k={k} />}
                <span className="wg-added" aria-hidden>
                  <Check size={14} />
                </span>
              </button>
              <span className="wg-size">{o.name}</span>
            </div>
          )
        })}
      </div>
    </>
  )
}

/** The one thing a kind asks for. Enter (or leaving the field) updates the previews. */
function ParamField({ kind, params, onChange, missing }: { kind: DashKind; params: Record<string, string>; onChange: (p: Record<string, string>) => void; missing: boolean }) {
  const field = kind === 'weather' ? 'location' : kind === 'stock' ? 'symbol' : 'cities'
  const shown = kind === 'clock' ? (params.cities ?? '').split(',').join(', ') : (params[field] ?? '')
  const [text, setText] = useState(shown)
  const [city, setCity] = useState(Boolean(params.location))
  useEffect(() => setText(shown), [shown])
  const apply = () => {
    const v = text.trim()
    if (kind === 'stock') return onChange(v ? { symbol: v.toUpperCase() } : params)
    if (kind === 'clock') return onChange({ cities: v.split(',').map((c) => c.trim()).filter(Boolean).slice(0, 3).join(',') })
    onChange(v ? { location: v } : {})
  }
  const input = (
    <input
      className={missing ? 'wg-input bad' : 'wg-input'}
      value={text}
      autoFocus={kind !== 'weather' || city}
      placeholder={kind === 'weather' ? 'City' : kind === 'stock' ? 'Symbol' : 'Cities'}
      aria-label={kind === 'weather' ? 'City' : kind === 'stock' ? 'Symbol' : 'Cities'}
      onChange={(e) => setText(kind === 'stock' ? e.target.value.toUpperCase() : e.target.value)}
      onKeyDown={(e) => e.key === 'Enter' && apply()}
      onBlur={apply}
    />
  )
  return (
    <div className="wg-param">
      {kind === 'weather' && (
        <div className="segmented wg-seg">
          <button
            className={city ? '' : 'on'}
            onClick={() => {
              setCity(false)
              setText('')
              onChange({})
            }}
          >
            <Location size={10} /> My Location
          </button>
          <button className={city ? 'on' : ''} onClick={() => setCity(true)}>
            City
          </button>
        </div>
      )}
      {(kind !== 'weather' || city) && input}
      {missing && <span className="wg-miss">Not found</span>}
    </div>
  )
}

/** A website: the address (if the preset needs one), then a size; the site opens to sign in and pick the area. */
function WebPane({ preset, initial, onAdd, looks }: { preset: WebPreset; initial?: string; onAdd: (p: GalleryPick) => void; looks?: boolean }) {
  const [text, setText] = useState(initial ?? '')
  const url = useMemo(() => presetUrl(preset, text), [preset, text])
  // The address as typed, for its icon (only once it looks like a whole address, so typing doesn't fetch every letter).
  const [site, setSite] = useState<string | undefined>(preset.ask?.kind === 'url' ? (url ?? undefined) : undefined)
  useEffect(() => {
    if (preset.ask?.kind !== 'url') return
    const t = setTimeout(() => setSite(url && /\.[a-z]{2,}/i.test(hostName(url)) ? url : undefined), 500)
    return () => clearTimeout(t)
  }, [preset, url])
  const p = presetOf(preset.id)!
  return (
    <>
      <Head kind="web" preset={preset.id} url={site} title={preset.ask?.kind === 'url' && site ? hostName(site) : preset.name} about={preset.area ? `Shows ${preset.area}` : ABOUT.web} />
      {preset.ask && (
        <div className="wg-param">
          <input
            className="wg-input wide"
            value={text}
            autoFocus
            placeholder={preset.ask.placeholder}
            aria-label={preset.ask.placeholder}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && url && onAdd({ kind: 'web', params: { url, preset: preset.id, name: preset.id === 'any' || preset.id === 'package' ? '' : preset.name }, size: 'medium' })}
          />
        </div>
      )}
      <div className={looks ? 'wg-previews looks' : 'wg-previews'}>
        {offersFor('web', looks).map((o) => {
          const { size } = o
          const cell = looks ? 84 : CELL
          const w = o.cols * cell + (o.cols - 1) * GAP
          const h = o.rows * cell + (o.rows - 1) * GAP
          return (
            <div key={o.key} className="wg-preview-wrap">
              <button
                className={url ? 'wg-preview web' : 'wg-preview web off'}
                data-size={size}
                data-look={o.look}
                disabled={!url}
                aria-label={`Add ${o.name} ${preset.name}`}
                style={{ width: w, height: h, borderRadius: 22 * (cell / 150) }}
                onClick={() => url && onAdd({ kind: 'web', params: { url, preset: preset.id, name: preset.id === 'any' || preset.id === 'package' ? '' : preset.name }, size, ...(o.look ? { look: o.look } : {}) })}
              >
                <span className="wg-web-art">
                  <i />
                  <i />
                  <i />
                </span>
                <span className="wg-web-name">
                  <KindIcon kind="web" preset={p.id} url={site} size={16} />
                  <span>{preset.ask?.kind === 'url' && url ? hostName(url) : preset.name}</span>
                </span>
              </button>
              <span className="wg-size">{o.name}</span>
            </div>
          )
        })}
      </div>
      <div className="wg-private">
        <Lock size={11} /> Stays on this Mac
      </div>
    </>
  )
}

/** Which note a Notes widget shows (like iOS's "Edit Widget → Note"): your latest notes, or one of them. */
function NotePicker({ params, onChange }: { params: Record<string, string>; onChange: (p: Record<string, string>) => void }) {
  const [notes, setNotes] = useState<{ id: string; title: string; folder: string; modified: number }[] | null>(null)
  useEffect(() => {
    void window.watson.notesRecent().then(setNotes).catch(() => setNotes([]))
  }, [])
  const chosen = params.note ?? ''
  return (
    <div className="wg-param wg-notes-pick" role="radiogroup" aria-label="Which note">
      <button role="radio" aria-checked={!chosen} className={`wg-note-chip${!chosen ? ' on' : ''}`} onClick={() => onChange({})}>
        Latest notes
      </button>
      {notes === null && <span className="wg-note-wait">Reading your notes…</span>}
      {(notes ?? []).map((n) => (
        <button key={n.id} role="radio" aria-checked={chosen === n.id} className={`wg-note-chip${chosen === n.id ? ' on' : ''}`} title={n.folder ? `${n.title} · ${n.folder}` : n.title} onClick={() => onChange({ note: n.id, title: n.title })}>
          {n.title || 'Untitled'}
        </button>
      ))}
      {notes?.length === 0 && <span className="wg-note-wait">No notes found (Watson may need to be allowed to use Notes).</span>}
    </div>
  )
}
