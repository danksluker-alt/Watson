// The dashboard's Watson widgets: a layout the user arranges like the Mac's own widgets. "+" (or
// Edit → +) opens the gallery; Edit makes the tiles wiggle a little so they can be dragged into a
// new order or removed with ⊖; a right-click changes the size, the city or symbol, pins or removes
// one. Live data comes from the main process (dashboard.ts), refreshed at each kind's own pace.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { DashKind, DashTile, DashWidget, TileSize } from '@shared/types'
import { addWidget, kindInfo, moveWidget, removeWidget, resizeWidget, SPAN } from '@shared/tiles'
import { Check, Minus, Pin, Plus, Sparkle } from './components/Icons'
import { GAP, useGrid } from './MacWidgets'
import { TileActions, TileBody, tileLabel } from './widgets/DashTile'
import { DRAG_TYPE, WidgetGallery, type GalleryPick } from './WidgetGallery'

const REFRESH_MS = 60_000
const SIZE_NAME: Record<TileSize, string> = { small: 'Small', medium: 'Medium', large: 'Large' }

type Menu = { id: string; x: number; y: number }

export function WatsonTilesSection({ query, version, openGallery }: { query: string; version: number; openGallery?: boolean }) {
  const [tiles, setTiles] = useState<DashTile[] | null>(null)
  const [editing, setEditing] = useState(false)
  const [gallery, setGallery] = useState<{ edit?: DashWidget } | null>(null)
  // "Open the widget gallery": Watson opened the Widgets tab asking for it.
  useEffect(() => {
    if (openGallery) setGallery({})
  }, [openGallery])
  const [menu, setMenu] = useState<Menu | null>(null)
  const [pinned, setPinned] = useState<string | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)
  const [dropAt, setDropAt] = useState<number | null>(null)
  const grid = useGrid()
  const saving = useRef(0)

  const load = useCallback(async () => {
    const t = await window.watson.dashboard()
    if (!saving.current) setTiles(t)
  }, [])

  // On open, when a new answer comes in, when Watson changes the layout, on focus, and every minute while visible.
  useEffect(() => {
    void load()
  }, [load, version])
  useEffect(() => {
    const t = setInterval(() => document.visibilityState === 'visible' && void load(), REFRESH_MS)
    const off = window.watson.onDashboard(() => void load())
    const focus = () => void load()
    window.addEventListener('focus', focus)
    return () => {
      clearInterval(t)
      off()
      window.removeEventListener('focus', focus)
    }
  }, [load])
  useEffect(() => {
    if (!menu && !editing) return
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (menu) setMenu(null)
      else if (!gallery) setEditing(false)
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [menu, editing, gallery])

  const layout = (tiles ?? []).map((t) => t.widget)

  /** Shows the change at once (keeping the data each tile has), then saves it. */
  const commit = async (next: DashWidget[]) => {
    const blocks = new Map((tiles ?? []).map((t) => [t.widget.id, t.block]))
    setTiles(next.map((widget) => ({ widget, block: blocks.get(widget.id) ?? null })))
    saving.current++
    try {
      const saved = await window.watson.setDashboard(next)
      // A tile whose data is still on its way keeps what it showed.
      setTiles(saved.map((t) => (t.block ? t : { ...t, block: blocks.get(t.widget.id) ?? null })))
    } finally {
      saving.current--
    }
  }

  const add = (p: GalleryPick, at?: number) => {
    if (p.kind === 'web') return void window.watson.addWebClip(p.params, p.size).then(setTiles)
    void commit(addWidget(layout, { kind: p.kind, params: p.params, size: p.size }, at))
  }
  const remove = (id: string) => void commit(removeWidget(layout, id))
  const resize = (id: string, size: TileSize) => void commit(resizeWidget(layout, id, size))
  const pin = (w: DashWidget) => {
    window.watson.pinWidget(w.kind, w.params)
    setPinned(w.id)
    setTimeout(() => setPinned((p) => (p === w.id ? null : p)), 1600)
  }
  const refresh = async (id: string) => {
    const block = await window.watson.refreshWidget(id)
    setTiles((ts) => (ts ?? []).map((t) => (t.widget.id === id ? { ...t, block } : t)))
  }

  const q = query.trim().toLowerCase()
  const list = (tiles ?? []).filter((t) => !q || tileLabel(t.widget.kind, t.block, t.widget.params).toLowerCase().includes(q))
  if (tiles && q && !list.length) return null

  const k = grid.cell / 150
  const menuTile = menu ? tiles?.find((t) => t.widget.id === menu.id) : undefined

  // Drag to reorder (edit mode), or drop a widget from the gallery.
  const over = (e: React.DragEvent, index: number) => {
    if (!dragId && !e.dataTransfer.types.includes(DRAG_TYPE)) return
    e.preventDefault()
    e.dataTransfer.dropEffect = dragId ? 'move' : 'copy'
    if (dragId) {
      const from = layout.findIndex((w) => w.id === dragId)
      if (from !== index && from >= 0) setTiles((ts) => (ts ? moveTiles(ts, dragId, index) : ts))
    } else setDropAt(index)
  }
  const drop = (e: React.DragEvent, index: number) => {
    e.preventDefault()
    setDropAt(null)
    const raw = e.dataTransfer.getData(DRAG_TYPE)
    if (raw && !dragId) {
      try {
        add(JSON.parse(raw) as GalleryPick, index)
      } catch {
        /* not ours */
      }
    }
  }

  return (
    <section className="w-section wt-section" onDragLeave={(e) => e.currentTarget === e.target && setDropAt(null)}>
      <header className="w-section-head">
        <span className="w-section-icon watson">
          <Sparkle size={11} />
        </span>
        <h3>Watson</h3>
        {editing && (
          <button className="icon-btn" aria-label="Add widget" title="Add widget" onClick={() => setGallery({})}>
            <Plus size={14} />
          </button>
        )}
        <button className={editing ? 'head-btn done' : 'head-btn'} onClick={() => setEditing(!editing)}>
          {editing ? 'Done' : 'Edit'}
        </button>
      </header>
      <div
        ref={grid.ref}
        className={editing ? 'mw-grid wt-grid editing' : 'mw-grid wt-grid'}
        style={{ gridTemplateColumns: `repeat(${grid.cols}, ${grid.cell}px)`, gridAutoRows: `${grid.cell}px`, gap: GAP }}
        onDragOver={(e) => over(e, layout.length)}
        onDrop={(e) => drop(e, layout.length)}
      >
        {!tiles && [2, 1, 1].map((c, i) => <div key={i} className="mw-tile ghost" style={{ gridColumn: `span ${c}`, borderRadius: 22 * k }} />)}
        {list.map((t, i) => {
          const w = t.widget
          const span = SPAN[w.size]
          const label = tileLabel(w.kind, t.block, w.params)
          return (
            <div
              key={w.id}
              className={`wt-tile${dragId === w.id ? ' dragging' : ''}${dropAt === i ? ' drop-before' : ''}`}
              data-id={w.id}
              data-key={w.kind === 'weather' ? `weather:${w.params.location?.toLowerCase() || 'here'}` : w.kind === 'stock' ? `stock:${w.params.symbol}` : w.kind}
              data-type={w.kind}
              data-size={w.size}
              aria-label={label}
              title={editing ? undefined : label}
              draggable={editing}
              style={{ gridColumn: `span ${span.cols}`, gridRow: `span ${span.rows}`, fontSize: 13 * k, borderRadius: 22 * k, animationDelay: `${(i % 5) * -0.13}s` }}
              onDragStart={(e) => {
                setDragId(w.id)
                e.dataTransfer.effectAllowed = 'move'
                e.dataTransfer.setData('text/plain', w.id)
              }}
              onDragEnd={() => {
                setDragId(null)
                if (tiles) void commit(tiles.map((x) => x.widget))
              }}
              onDragOver={(e) => {
                e.stopPropagation()
                over(e, i)
              }}
              onDrop={(e) => {
                e.stopPropagation()
                drop(e, i)
              }}
              onContextMenu={(e) => {
                e.preventDefault()
                setMenu({ id: w.id, x: e.clientX, y: e.clientY })
              }}
              onClick={() => {
                if (editing) return
                if (w.kind === 'web') window.watson.openWebClip(w.id)
                else if (w.kind === 'notes' && w.params.note) window.watson.noteShow(w.params.note)
                else window.watson.openKind(w.kind)
              }}
            >
              <TileActions.Provider value={editing ? null : { refresh: () => void refresh(w.id) }}>
                <TileBody kind={w.kind} b={t.block} size={w.size} k={k} look={w.params.look} onSignIn={() => window.watson.openWebClip(w.id)} />
              </TileActions.Provider>
              {editing ? (
                <button className="wt-remove" aria-label="Remove" title="Remove" onClick={(e) => (e.stopPropagation(), remove(w.id))}>
                  <Minus size={11} />
                </button>
              ) : (
                w.kind !== 'web' && (
                  <button
                    className={pinned === w.id ? 'mw-pin done' : 'mw-pin'}
                    aria-label="Pin to screen"
                    title="Pin to screen"
                    onClick={(e) => {
                      e.stopPropagation()
                      pin(w)
                    }}
                  >
                    {pinned === w.id ? <Check size={12} /> : <Pin size={12} />}
                  </button>
                )
              )}
            </div>
          )
        })}
        {tiles && !q && (
          <button className={dropAt === layout.length ? 'mw-add wt-add drop' : 'mw-add wt-add'} style={{ borderRadius: 22 * k }} aria-label="Add widget" title="Add widget" onClick={() => setGallery({})}>
            <Plus size={22} />
          </button>
        )}
      </div>

      {menu && menuTile && (
        <TileMenu
          menu={menu}
          w={menuTile.widget}
          onClose={() => setMenu(null)}
          onSize={(s) => resize(menuTile.widget.id, s)}
          onEdit={() => setGallery({ edit: menuTile.widget })}
          onPin={() => pin(menuTile.widget)}
          onRemove={() => remove(menuTile.widget.id)}
          onRefresh={() => void refresh(menuTile.widget.id)}
          onLook={(look) => void commit(layout.map((x) => (x.id === menuTile.widget.id ? { ...x, params: { ...x.params, look } } : x)))}
        />
      )}

      {gallery && (
        <WidgetGallery
          edit={gallery.edit}
          onAdd={(p) => add(p)}
          onSave={(id, params, size) => void commit(layout.map((w) => (w.id === id ? { ...w, params, size } : w)))}
          onClose={() => setGallery(null)}
        />
      )}
    </section>
  )
}

function moveTiles(ts: DashTile[], id: string, to: number): DashTile[] {
  const order = moveWidget(
    ts.map((t) => t.widget),
    id,
    to,
  )
  return order.map((w) => ts.find((t) => t.widget.id === w.id)!)
}

/** Right-click on a tile: sizes, edit, pin, remove (a website: refresh, change area, open, sign in again). */
function TileMenu({ menu, w, onClose, onSize, onEdit, onPin, onRemove, onRefresh, onLook }: { menu: Menu; w: DashWidget; onClose: () => void; onSize: (s: TileSize) => void; onEdit: () => void; onPin: () => void; onRemove: () => void; onRefresh: () => void; onLook: (look: 'numbers' | 'picture') => void }) {
  const info = kindInfo(w.kind as DashKind)
  const x = Math.min(menu.x, window.innerWidth - 220)
  const y = Math.min(menu.y, window.innerHeight - 260)
  const item = (label: string, fn: () => void, cls = '') => (
    <button
      className={`ctx-item ${cls}`}
      role="menuitem"
      onClick={() => {
        onClose()
        fn()
      }}
    >
      {cls.includes('checked') && <Check size={11} />}
      <span>{label}</span>
    </button>
  )
  return (
    <div className="ctx-back" onMouseDown={onClose} onContextMenu={(e) => (e.preventDefault(), onClose())}>
      <div className="ctx-menu" role="menu" style={{ left: x, top: y }} onMouseDown={(e) => e.stopPropagation()}>
        {info.sizes.map((s) => item(SIZE_NAME[s], () => onSize(s), w.size === s ? 'checked' : 'size'))}
        <div className="ctx-sep" />
        {w.kind === 'web' ? (
          <>
            {item('Show Numbers', () => onLook('numbers'), w.params.look !== 'picture' ? 'checked' : 'size')}
            {item('Show Picture', () => onLook('picture'), w.params.look === 'picture' ? 'checked' : 'size')}
            <div className="ctx-sep" />
            {item('Refresh', onRefresh)}
            {item('Change Area…', () => window.watson.openWebClip(w.id, true))}
            {item('Open', () => window.watson.openWebClip(w.id))}
            {item('Sign In Again…', () => window.watson.openWebClip(w.id))}
          </>
        ) : (
          <>
            {info.param && item('Edit Widget…', onEdit)}
            {item('Pin to Screen', onPin)}
          </>
        )}
        <div className="ctx-sep" />
        {item('Remove Widget', onRemove, 'danger')}
      </div>
    </div>
  )
}
