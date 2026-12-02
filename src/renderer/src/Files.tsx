// The dashboard's Files tab: files you keep at hand, in categories, so "send my resume to Claude"
// knows which one you mean. Add by dropping files here or with the picker; Watson suggests a
// category from the name. Only references are kept: Remove takes a file out of the library and never
// touches the file itself. A file that moved shows as missing, with a re-link.
import { useEffect, useMemo, useRef, useState } from 'react'
import { kindOf as kindFromName, OTHER, sizeLabel, type FilesView, type LibraryFile } from '@shared/files'
import type { UIState } from '@shared/types'
import { ArrowUp, Close, Folder, Grid, List, Plus, Search, Warning } from './components/Icons'
import { KindBadge } from './components/FileChip'

const ALL = 'All'
const day = (ms: number) => new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric', year: new Date(ms).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })
/** The folder a file is in, by its name ("School"), for a short label. */
const folderName = (p: string) => p.split('/').slice(-2, -1)[0] || '/'

function Thumb({ f }: { f: LibraryFile }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    if (!f.missing) void window.watson.files.thumb(f.id).then((u) => live && setUrl(u))
    return () => {
      live = false
    }
  }, [f.id, f.modified, f.missing])
  const kind = useMemo(() => kindFromName(f.name), [f.name])
  return <div className="file-thumb">{url ? <img src={url} alt="" draggable={false} /> : <KindBadge kind={kind} large />}</div>
}

function SendTo({ f, agents, done }: { f: LibraryFile; agents: UIState['agents']; done: () => void }) {
  const [agent, setAgent] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const pick = agents.find((a) => a.id === agent)
  return (
    <div className="file-send" onClick={(e) => e.stopPropagation()}>
      {!pick ? (
        <div className="file-send-agents">
          {agents.length === 0 && <span className="muted small">Turn on an AI app in Settings first.</span>}
          {agents.map((a) => (
            <button key={a.id} className="file-send-agent" onClick={() => setAgent(a.id)}>
              {a.name}
            </button>
          ))}
        </div>
      ) : (
        <form
          className="file-send-note"
          onSubmit={(e) => {
            e.preventDefault()
            window.watson.files.sendTo(f.id, pick.id, note)
            done()
          }}
        >
          <input autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder={`What should ${pick.name} do with it?`} />
          <button type="submit" className="send" aria-label={`Send to ${pick.name}`}>
            <ArrowUp size={13} />
          </button>
        </form>
      )}
      <button className="file-send-close" aria-label="Close" onClick={done}>
        <Close size={9} />
      </button>
    </div>
  )
}

function FileTile({ f, view, agents, list }: { f: LibraryFile; view: FilesView; agents: UIState['agents']; list: boolean }) {
  const [sending, setSending] = useState(false)
  const cats = [...view.categories, OTHER]
  return (
    <div className={`file-tile${f.missing ? ' missing' : ''}${list ? ' row' : ''}`} data-file={f.name} onDoubleClick={() => !f.missing && window.watson.files.open(f.id)}>
      <Thumb f={f} />
      {!f.missing && (
        <button className="file-remove" aria-label="Remove from the library" title="Remove from the library (the file stays where it is)" onClick={() => void window.watson.files.remove(f.id)}>
          <Close size={8} />
        </button>
      )}
      <div className="file-info">
        <div className="file-name" title={f.path}>
          {f.name}
        </div>
        <div className="file-meta">
          {f.missing ? (
            <span className="file-missing">
              <Warning size={10} /> Moved or deleted
            </span>
          ) : (
            <>
              <select className="file-cat" value={f.category} onChange={(e) => void window.watson.files.setCategory(f.id, e.target.value)} aria-label="Category" title="Category">
                {cats.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <span className="file-size">
                {sizeLabel(f.size)} · {day(f.modified)}
              </span>
            </>
          )}
        </div>
        {f.missing ? (
          <div className="file-actions on wrap">
            {f.movedTo && (
              <button className="file-act primary" onClick={() => void window.watson.files.relink(f.id, f.movedTo)} title={f.movedTo}>
                Use the copy in {folderName(f.movedTo)}
              </button>
            )}
            <button className="file-act relink" onClick={() => void window.watson.files.relink(f.id)}>
              Re-link…
            </button>
            <button className="file-act remove" onClick={() => void window.watson.files.remove(f.id)}>
              Remove
            </button>
          </div>
        ) : (
          <div className="file-actions">
            <button className="file-act" onClick={() => window.watson.files.open(f.id)}>
              Open
            </button>
            <button className="file-act" title="Reveal in Finder" onClick={() => window.watson.files.reveal(f.id)}>
              Reveal
            </button>
            <button className="file-act send-to" onClick={() => setSending(true)}>
              Send to…
            </button>
          </div>
        )}
      </div>
      {sending && <SendTo f={f} agents={agents} done={() => setSending(false)} />}
    </div>
  )
}

export function FilesPage({ query, agents }: { query: string; agents: UIState['agents'] }) {
  const [view, setView] = useState<FilesView>({ categories: [], files: [] })
  const [cat, setCat] = useState(ALL)
  const [list, setList] = useState(false)
  const [over, setOver] = useState(false)
  const [naming, setNaming] = useState<null | { from?: string; text: string }>(null)
  const depth = useRef(0)

  useEffect(() => {
    const load = () => void window.watson.files.list().then(setView)
    load()
    const off = window.watson.files.onChange(load)
    // Files can move while the tab is open: checked again when the window comes back.
    window.addEventListener('focus', load)
    return () => {
      off()
      window.removeEventListener('focus', load)
    }
  }, [])

  const cats = useMemo(() => [ALL, ...view.categories, ...(view.files.some((f) => f.category === OTHER) ? [OTHER] : [])], [view])
  useEffect(() => {
    if (!cats.includes(cat)) setCat(ALL)
  }, [cats, cat])
  const q = query.trim().toLowerCase()
  const shown = view.files
    .filter((f) => cat === ALL || f.category === cat)
    .filter((f) => !q || `${f.name} ${f.category}`.toLowerCase().includes(q))
    .sort((a, b) => b.addedAt - a.addedAt)
  const into = cat === ALL ? '' : cat
  const count = (c: string) => (c === ALL ? view.files.length : view.files.filter((f) => f.category === c).length)

  const drop = (e: React.DragEvent) => {
    e.preventDefault()
    depth.current = 0
    setOver(false)
    const paths = [...e.dataTransfer.files].map((file) => window.watson.files.pathFor(file)).filter(Boolean)
    if (paths.length) void window.watson.files.add(paths, into).then(setView)
  }

  const saveName = () => {
    const n = naming?.text.trim()
    if (n && naming?.from) void window.watson.files.categories({ type: 'rename', from: naming.from, to: n }).then((v) => (setView(v), setCat(n)))
    else if (n) void window.watson.files.categories({ type: 'add', name: n }).then((v) => (setView(v), setCat(n)))
    setNaming(null)
  }

  return (
    <div
      className={`files-page${over ? ' drop' : ''}`}
      onDragEnter={(e) => {
        e.preventDefault()
        depth.current++
        setOver(true)
      }}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={() => {
        depth.current = Math.max(0, depth.current - 1)
        if (!depth.current) setOver(false)
      }}
      onDrop={drop}
    >
      <div className="files-bar">
        <div className="files-cats" role="tablist">
          {cats.map((c) =>
            naming?.from === c ? null : (
              <button key={c} role="tab" aria-selected={cat === c} className={cat === c ? 'files-cat on' : 'files-cat'} onClick={() => setCat(c)} onDoubleClick={() => c !== ALL && c !== OTHER && setNaming({ from: c, text: c })}>
                {c}
                {count(c) > 0 && <span className="files-cat-n">{count(c)}</span>}
              </button>
            ),
          )}
          {naming ? (
            <input
              className="files-cat-input"
              autoFocus
              value={naming.text}
              placeholder="Category"
              onChange={(e) => setNaming({ ...naming, text: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') saveName()
                if (e.key === 'Escape') setNaming(null)
              }}
              onBlur={saveName}
            />
          ) : (
            <button className="files-cat add" aria-label="New category" title="New category" onClick={() => setNaming({ text: '' })}>
              <Plus size={11} />
            </button>
          )}
        </div>
        <div className="files-tools">
          {cat !== ALL && cat !== OTHER && (
            <button
              className="link files-remove-cat"
              onClick={() => {
                if (window.confirm(`Remove the category “${cat}”? Its files stay in the library, under Other.`)) void window.watson.files.categories({ type: 'remove', name: cat }).then(setView)
              }}
            >
              Remove category
            </button>
          )}
          <button className="icon-btn" aria-label={list ? 'Show as a grid' : 'Show as a list'} title={list ? 'Grid' : 'List'} onClick={() => setList(!list)}>
            {list ? <Grid size={13} /> : <List size={14} />}
          </button>
          <button className="btn primary files-add" onClick={() => void window.watson.files.pick(into).then(setView)}>
            <Plus size={12} /> Add files
          </button>
        </div>
      </div>

      {shown.length === 0 ? (
        <div className="files-empty">
          <span className="w-section-icon files">{q ? <Search size={20} /> : <Folder size={20} />}</span>
          <p>{q ? 'No matches' : cat === ALL ? 'Drop files here to keep them at hand' : `Drop files here for ${cat}`}</p>
        </div>
      ) : (
        <div className={list ? 'files-list' : 'files-grid'}>
          {shown.map((f) => (
            <FileTile key={f.id} f={f} view={view} agents={agents} list={list} />
          ))}
        </div>
      )}
      {over && <div className="files-drop-hint">Drop to add{into ? ` to ${into}` : ''}</div>}
    </div>
  )
}
