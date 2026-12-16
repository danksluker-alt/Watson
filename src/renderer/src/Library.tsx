// The dashboard's Library: what Watson made or kept for you, newest first, grouped by day. Recordings
// (listen, read the transcript, open their notes), notes it wrote, and websites you asked it to keep.
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Creation, LibraryData, LibraryRecording } from '@shared/types'
import { KIND_LABEL } from '@shared/recording'
import { Bubble, Check, Folder, Globe, Note, Play, Trash } from './components/Icons'

type Filter = 'all' | 'recordings' | 'notes' | 'links' | 'skills'
type Row = { kind: 'recording'; at: number; r: LibraryRecording; notes?: Creation } | { kind: 'item'; at: number; c: Creation }

const clock = (ms: number) => {
  const t = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(t / 3600)
  const m = Math.floor((t % 3600) / 60)
  return h ? `${h} h ${m} min` : m ? `${m} min` : `${t % 60} s`
}

function dayLabel(at: number, now = Date.now()): string {
  const d = new Date(at)
  const today = new Date(now)
  today.setHours(0, 0, 0, 0)
  const diff = Math.floor((today.getTime() - new Date(d).setHours(0, 0, 0, 0)) / 86_400_000)
  if (diff <= 0) return 'Today'
  if (diff === 1) return 'Yesterday'
  if (diff < 7) return d.toLocaleDateString('en-US', { weekday: 'long' })
  return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', ...(d.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) })
}

const time = (at: number) => new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
const host = (u?: string) => {
  try {
    return u ? new URL(u).hostname.replace(/^www\./, '') : ''
  } catch {
    return ''
  }
}

function SiteTile({ url }: { url?: string }) {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    if (!url) return
    let on = true
    void window.watson.siteIcon(url).then((v) => on && setSrc(v)).catch(() => {})
    return () => {
      on = false
    }
  }, [url])
  return <span className="lib-tile link">{src ? <img src={src} alt="" draggable={false} /> : <Globe size={15} />}</span>
}

export type LibraryPick = { kind: string; id: string; title: string }

/** Asks the dashboard's ask box to take the focus (after "Ask Watson about these"). */
export const focusAsk = () => window.dispatchEvent(new CustomEvent('watson:focus-ask'))

type Menu = { x: number; y: number; pick: LibraryPick; open: () => void }

/** Press and hold (or right-click) a row: a small menu. Holding never also counts as a click. */
function useHold(onHold: (x: number, y: number) => void) {
  const t = useRef<ReturnType<typeof setTimeout> | null>(null)
  const start = useRef<{ x: number; y: number } | null>(null)
  const held = useRef(false)
  const stop = () => {
    if (t.current) clearTimeout(t.current)
    t.current = null
    start.current = null
  }
  useEffect(() => stop, [])
  return {
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return
      held.current = false
      start.current = { x: e.clientX, y: e.clientY }
      const { clientX, clientY } = e
      t.current = setTimeout(() => {
        held.current = true
        t.current = null
        onHold(clientX, clientY)
      }, 480)
    },
    onPointerMove: (e: React.PointerEvent) => {
      const s0 = start.current
      if (s0 && Math.hypot(e.clientX - s0.x, e.clientY - s0.y) > 6) stop()
    },
    onPointerUp: stop,
    onPointerLeave: stop,
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault()
      stop()
      onHold(e.clientX, e.clientY)
    },
    /** True once after a hold: the click that ends it is ignored. */
    swallow: () => {
      const h = held.current
      held.current = false
      return h
    },
  }
}

function RowMenu({ menu, onClose, onSelect, onAsk, onDelete }: { menu: Menu; onClose: () => void; onSelect: () => void; onAsk: () => void; onDelete: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const away = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) onClose()
    }
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('pointerdown', away, true)
    window.addEventListener('keydown', key)
    window.addEventListener('blur', onClose)
    window.addEventListener('wheel', onClose, { passive: true })
    return () => {
      window.removeEventListener('pointerdown', away, true)
      window.removeEventListener('keydown', key)
      window.removeEventListener('blur', onClose)
      window.removeEventListener('wheel', onClose)
    }
  }, [onClose])
  useEffect(() => ref.current?.querySelector<HTMLButtonElement>('button')?.focus(), [])
  // Kept on screen: it opens toward the room there is.
  const x = Math.min(menu.x, window.innerWidth - 214)
  const y = Math.min(menu.y, window.innerHeight - 176)
  const item = (label: string, icon: React.ReactNode, run: () => void, cls = '') => (
    <button
      type="button"
      role="menuitem"
      className={`lib-menu-item ${cls}`}
      onClick={() => {
        onClose()
        run()
      }}
    >
      {icon}
      {label}
    </button>
  )
  return createPortal(
    <div ref={ref} className="lib-menu" role="menu" aria-label={menu.pick.title} style={{ left: x, top: y }}>
      {item('Open', <Play size={10} />, menu.open)}
      {item('Ask Watson about it', <Bubble size={13} />, onAsk)}
      {item('Select', <Check size={12} />, onSelect)}
      <div className="lib-menu-sep" />
      {item('Delete…', <Trash size={13} />, onDelete, 'danger')}
    </div>,
    document.body,
  )
}

/** One Library row: click picks, double-click or Enter opens, hold or right-click opens its menu. */
function HoldRow({ on, check, onClick, onOpen, onMenu, children, ...rest }: { on: boolean; check: boolean; onClick: (e: React.MouseEvent) => void; onOpen: () => void; onMenu: (x: number, y: number) => void; children: React.ReactNode } & Record<`data-${string}`, string>) {
  const hold = useHold(onMenu)
  const { swallow, ...handlers } = hold
  return (
    <div
      {...rest}
      {...handlers}
      className={`lib-row${on ? ' picked' : ''}`}
      role="button"
      tabIndex={0}
      aria-pressed={on}
      title="Click to ask Watson about it · double-click to open · hold for more"
      onClick={(e) => !swallow() && onClick(e)}
      onDoubleClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onOpen()
        else if (e.key === ' ') {
          e.preventDefault()
          onClick(e as unknown as React.MouseEvent)
        }
      }}
    >
      {check && (
        <span className={`lib-check${on ? ' on' : ''}`} aria-hidden>
          {on && <Check size={10} />}
        </span>
      )}
      {children}
    </div>
  )
}

/**
 * A click selects a row (it lights up and the ask box below says "About …", so "summarize it" means that one); ⌘- or
 * ⇧-click, or Select from the row's menu (press and hold, or right-click), picks several: then a bar offers Ask Watson
 * and Delete for all of them. A double click or Enter opens a row.
 */
export function LibraryPage({ query, picked, onPick }: { query: string; picked: LibraryPick[]; onPick: (p: LibraryPick[]) => void }) {
  const [data, setData] = useState<LibraryData>({ recordings: [], items: [], skills: [] })
  const [filter, setFilter] = useState<Filter>('all')
  const [selecting, setSelecting] = useState(false)
  const [menu, setMenu] = useState<Menu | null>(null)
  useEffect(() => {
    const load = () => void window.watson.library().then(setData)
    load()
    return window.watson.onLibrary(load)
  }, [])

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    const notesFor = new Map(data.items.filter((c) => c.recordingId).map((c) => [c.recordingId!, c]))
    const all: Row[] = [
      ...data.recordings.map((r) => ({ kind: 'recording' as const, at: r.startedAt, r, notes: notesFor.get(r.id) })),
      // A recording's notes are shown with the recording (and under Notes).
      ...data.items.filter((c) => filter === 'notes' || !c.recordingId).map((c) => ({ kind: 'item' as const, at: c.at, c })),
    ]
    return all
      .filter((x) =>
        filter === 'all' ? true : filter === 'recordings' ? x.kind === 'recording' : filter === 'notes' ? x.kind === 'item' && (x.c.kind === 'note' || x.c.kind === 'file') : x.kind === 'item' && x.c.kind === 'link',
      )
      .filter((x) => !q || (x.kind === 'recording' ? x.r.title : `${x.c.title} ${x.c.url ?? ''}`).toLowerCase().includes(q))
      .sort((a, b) => b.at - a.at)
  }, [data, filter, query])

  const pickOf = (x: Row): LibraryPick => (x.kind === 'recording' ? { kind: 'recording', id: x.r.id, title: x.r.title } : { kind: x.c.kind, id: x.c.id, title: x.c.title })
  const isPicked = (id: string) => picked.some((p) => p.id === id)
  const toggle = (p: LibraryPick) => onPick(isPicked(p.id) ? picked.filter((x) => x.id !== p.id) : [...picked, p])
  const click = (x: Row, e: React.MouseEvent) => {
    const p = pickOf(x)
    if (selecting || e.metaKey || e.shiftKey || e.ctrlKey) {
      if (!selecting) setSelecting(true)
      toggle(p)
    } else onPick(isPicked(p.id) && picked.length === 1 ? [] : [p])
  }
  const remove = async (list: LibraryPick[]) => {
    if (!list.length) return
    const r = await window.watson.deleteLibrary(list.map(({ kind, id }) => ({ kind, id })))
    if (r.ok) {
      const gone = new Set(list.map((p) => p.id))
      onPick(picked.filter((p) => !gone.has(p.id)))
      if (picked.every((p) => gone.has(p.id))) setSelecting(false)
    }
  }
  // Rows that went away (deleted elsewhere) drop out of the selection.
  useEffect(() => {
    const ids = new Set([...data.recordings.map((r) => r.id), ...data.items.map((c) => c.id)])
    if (picked.some((p) => !ids.has(p.id))) onPick(picked.filter((p) => ids.has(p.id)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data])
  // Esc leaves select mode; Delete asks to delete what's picked.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement | null)?.closest('input, textarea, [contenteditable="true"]')
      if (typing || menu) return
      if (e.key === 'Escape' && (selecting || picked.length)) {
        setSelecting(false)
        onPick([])
      } else if ((e.key === 'Backspace' || e.key === 'Delete') && e.metaKey && picked.length) void remove(picked)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const many = selecting || picked.length > 1
  const shown = rows.map(pickOf)
  const allShown = shown.length > 0 && shown.every((p) => isPicked(p.id))

  const counts = {
    recordings: data.recordings.length,
    notes: data.items.filter((c) => c.kind === 'note' || c.kind === 'file').length,
    links: data.items.filter((c) => c.kind === 'link').length,
    skills: data.skills.length,
  }
  const groups: { day: string; rows: Row[] }[] = []
  for (const r of rows) {
    const day = dayLabel(r.at)
    if (groups.at(-1)?.day !== day) groups.push({ day, rows: [] })
    groups.at(-1)!.rows.push(r)
  }

  return (
    <div className={`lib${many ? ' selecting' : ''}`}>
      {menu && (
        <RowMenu
          menu={menu}
          onClose={() => setMenu(null)}
          onSelect={() => {
            setSelecting(true)
            if (!isPicked(menu.pick.id)) onPick([...picked, menu.pick])
          }}
          onAsk={() => {
            onPick([menu.pick])
            focusAsk()
          }}
          onDelete={() => void remove([menu.pick])}
        />
      )}
      {many && (
        <div className="lib-selbar" role="toolbar" aria-label="Selected">
          <span className="lib-selcount">{picked.length ? `${picked.length} selected` : 'Pick a few'}</span>
          <button type="button" className="lib-selbtn" onClick={() => onPick(allShown ? [] : [...picked.filter((p) => !shown.some((x) => x.id === p.id)), ...shown])}>
            {allShown ? 'Select none' : 'Select all'}
          </button>
          <span className="lib-selspace" />
          <button type="button" className="lib-selbtn" disabled={!picked.length} onClick={focusAsk} title="Ask Watson about these (summarize them, compare them, make a study guide…)">
            <Bubble size={13} /> Ask Watson
          </button>
          <button type="button" className="lib-selbtn danger" disabled={!picked.length} onClick={() => void remove(picked)} title="Delete (asks first)">
            <Trash size={13} /> Delete
          </button>
          <button
            type="button"
            className="lib-selbtn done"
            onClick={() => {
              setSelecting(false)
              onPick([])
            }}
          >
            Done
          </button>
        </div>
      )}
      <div className="lib-filters" role="tablist" aria-label="Show">
        {(
          [
            ['all', 'All', counts.recordings + counts.notes + counts.links],
            ['recordings', 'Recordings', counts.recordings],
            ['notes', 'Notes', counts.notes],
            ['links', 'Websites', counts.links],
            ['skills', 'Skills', counts.skills],
          ] as const
        ).map(([id, label, n]) => (
          <button
            key={id}
            role="tab"
            aria-selected={filter === id}
            className={filter === id ? 'on' : ''}
            // Skills have their own page now (AI agents → Skills): this one takes you there.
            onClick={() => (id === 'skills' ? window.dispatchEvent(new CustomEvent('watson:open-tab', { detail: 'skills' })) : setFilter(id))}
          >
            {label}
            {n > 0 && <span className="lib-count">{n}</span>}
          </button>
        ))}
      </div>

      {!groups.length && (
        <div className="lib-empty">
          <div className="lib-empty-title">{query ? 'Nothing matches' : 'Nothing here yet'}</div>
          <div className="lib-empty-sub">{query ? 'Try other words.' : 'Recordings, the notes Watson writes, and websites you ask it to keep show up here. Try “Record this lecture” or “Save this page”.'}</div>
        </div>
      )}

      {groups.map((g) => (
        <section key={g.day} className="lib-group">
          <h3 className="lib-day">{g.day}</h3>
          <div className="lib-list">
            {g.rows.map((x) =>
              x.kind === 'recording' ? (
                <HoldRow
                  key={x.r.id}
                  on={isPicked(x.r.id)}
                  check={many}
                  data-rec={x.r.id}
                  onClick={(e) => click(x, e)}
                  onOpen={() => window.watson.openLibrary('recording', x.r.id, 'card')}
                  onMenu={(mx, my) => setMenu({ x: mx, y: my, pick: pickOf(x), open: () => window.watson.openLibrary('recording', x.r.id, 'card') })}
                >
                  <span className={`lib-tile rec ${x.r.kind}`} aria-hidden>
                    <i />
                    <i />
                    <i />
                    <i />
                  </span>
                  <span className="lib-text">
                    <span className="lib-title">
                      {x.r.title}
                      {x.r.recovered && <span className="lib-badge">Recovered</span>}
                    </span>
                    <span className="lib-meta">
                      {KIND_LABEL[x.r.kind] ?? 'Recording'} · {time(x.r.startedAt)} · {clock(x.r.ms)} · {x.r.words.toLocaleString('en-US')} words
                      {x.notes && <> · Notes by {x.notes.by ?? 'AI'}</>}
                    </span>
                  </span>
                  <span className="lib-actions" onClick={(e) => e.stopPropagation()}>
                    {x.r.hasAudio && (
                      <button className="lib-act" onClick={() => window.watson.openLibrary('recording', x.r.id, 'audio')} title="Listen" aria-label="Listen">
                        <Play size={10} />
                      </button>
                    )}
                    <button className="lib-act" onClick={() => window.watson.openLibrary('recording', x.r.id, 'transcript')} title="Transcript" aria-label="Transcript">
                      <Note size={13} />
                    </button>
                    <button className="lib-act" onClick={() => window.watson.openLibrary('recording', x.r.id, 'reveal')} title="Show in Finder" aria-label="Show in Finder">
                      <Folder size={13} />
                    </button>
                    {!x.notes && (
                      <button className="lib-act wide" onClick={() => window.watson.openLibrary('recording', x.r.id, 'card')} title="An AI writes notes from it, then they go to Apple Notes">
                        Summarize
                      </button>
                    )}
                    {x.notes && (
                      <button className="lib-act wide" onClick={() => window.watson.openLibrary(x.notes!.kind === 'note' ? 'note' : 'file', x.notes!.id)}>
                        Notes
                      </button>
                    )}
                  </span>
                </HoldRow>
              ) : (
                <HoldRow
                  key={x.c.id}
                  on={isPicked(x.c.id)}
                  check={many}
                  data-item={x.c.id}
                  onClick={(e) => click(x, e)}
                  onOpen={() => window.watson.openLibrary(x.c.kind, x.c.id)}
                  onMenu={(mx, my) => setMenu({ x: mx, y: my, pick: pickOf(x), open: () => window.watson.openLibrary(x.c.kind, x.c.id) })}
                >
                  {x.c.kind === 'link' ? <SiteTile url={x.c.url} /> : <span className={`lib-tile ${x.c.kind}`} aria-hidden>{x.c.kind === 'file' ? <Note size={15} /> : null}</span>}
                  <span className="lib-text">
                    <span className="lib-title">{x.c.title}</span>
                    <span className="lib-meta">
                      {x.c.kind === 'link' ? host(x.c.url) : x.c.kind === 'note' ? 'Apple Notes' : 'Markdown file'} · {time(x.c.at)}
                      {x.c.by && <> · by {x.c.by}</>}
                    </span>
                  </span>
                  <span className="lib-open" aria-hidden>
                    Open
                  </span>
                </HoldRow>
              ),
            )}
          </div>
        </section>
      ))}
    </div>
  )
}

/** The user's skills from every app, then the ones built into their apps (folded away). */
