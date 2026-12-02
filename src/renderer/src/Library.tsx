// The dashboard's Library: what Watson made or kept for you, newest first, grouped by day. Recordings
// (listen, read the transcript, open their notes), notes it wrote, and websites you asked it to keep.
import { useEffect, useMemo, useState } from 'react'
import type { Creation, LibraryData, LibraryRecording, LibrarySkill } from '@shared/types'
import { KIND_LABEL } from '@shared/recording'
import { SHARE_TARGETS, SOURCE_LABEL } from '@shared/skills'
import { Globe, Note, Play, Sparkle } from './components/Icons'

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

/**
 * A click selects a row (it lights up and the ask box below says "About …", so "summarize it" means that one); a
 * double click or Enter opens it.
 */
export function LibraryPage({ query, picked, onPick }: { query: string; picked?: LibraryPick | null; onPick?: (p: LibraryPick | null) => void }) {
  const [data, setData] = useState<LibraryData>({ recordings: [], items: [], skills: [] })
  const [filter, setFilter] = useState<Filter>('all')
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

  const counts = {
    recordings: data.recordings.length,
    notes: data.items.filter((c) => c.kind === 'note' || c.kind === 'file').length,
    links: data.items.filter((c) => c.kind === 'link').length,
    skills: data.skills.length,
  }
  const skillRows = useMemo(() => {
    const q = query.trim().toLowerCase()
    return data.skills.filter((k) => !q || `${k.name} ${k.description}`.toLowerCase().includes(q))
  }, [data.skills, query])
  const groups: { day: string; rows: Row[] }[] = []
  for (const r of rows) {
    const day = dayLabel(r.at)
    if (groups.at(-1)?.day !== day) groups.push({ day, rows: [] })
    groups.at(-1)!.rows.push(r)
  }

  return (
    <div className="lib">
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
          <button key={id} role="tab" aria-selected={filter === id} className={filter === id ? 'on' : ''} onClick={() => setFilter(id)}>
            {label}
            {n > 0 && <span className="lib-count">{n}</span>}
          </button>
        ))}
      </div>

      {filter === 'skills' && <SkillList skills={skillRows} query={query} />}

      {filter !== 'skills' && !groups.length && (
        <div className="lib-empty">
          <div className="lib-empty-title">{query ? 'Nothing matches' : 'Nothing here yet'}</div>
          <div className="lib-empty-sub">{query ? 'Try other words.' : 'Recordings, the notes Watson writes, and websites you ask it to keep show up here. Try “Record this lecture” or “Save this page”.'}</div>
        </div>
      )}

      {filter !== 'skills' && groups.map((g) => (
        <section key={g.day} className="lib-group">
          <h3 className="lib-day">{g.day}</h3>
          <div className="lib-list">
            {g.rows.map((x) =>
              x.kind === 'recording' ? (
                <div
                  key={x.r.id}
                  className={`lib-row${picked?.id === x.r.id ? ' picked' : ''}`}
                  role="button"
                  tabIndex={0}
                  aria-pressed={picked?.id === x.r.id}
                  title="Click to ask Watson about it · double-click to open"
                  data-rec={x.r.id}
                  onClick={() => onPick?.(picked?.id === x.r.id ? null : { kind: 'recording', id: x.r.id, title: x.r.title })}
                  onDoubleClick={() => window.watson.openLibrary('recording', x.r.id, 'card')}
                  onKeyDown={(e) => e.key === 'Enter' && window.watson.openLibrary('recording', x.r.id, 'card')}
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
                    {!x.notes && (
                      <button className="lib-act wide" onClick={() => window.watson.openLibrary('recording', x.r.id, 'card')} title="Notes from it, written in the background">
                        Make notes
                      </button>
                    )}
                    {x.notes && (
                      <button className="lib-act wide" onClick={() => window.watson.openLibrary(x.notes!.kind === 'note' ? 'note' : 'file', x.notes!.id)}>
                        Notes
                      </button>
                    )}
                  </span>
                </div>
              ) : (
                <div
                  key={x.c.id}
                  className={`lib-row${picked?.id === x.c.id ? ' picked' : ''}`}
                  role="button"
                  tabIndex={0}
                  aria-pressed={picked?.id === x.c.id}
                  title="Click to ask Watson about it · double-click to open"
                  onClick={() => onPick?.(picked?.id === x.c.id ? null : { kind: x.c.kind, id: x.c.id, title: x.c.title })}
                  onDoubleClick={() => window.watson.openLibrary(x.c.kind, x.c.id)}
                  onKeyDown={(e) => e.key === 'Enter' && window.watson.openLibrary(x.c.kind, x.c.id)}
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
                </div>
              ),
            )}
          </div>
        </section>
      ))}
    </div>
  )
}

/** The user's skills from every app, then the ones built into their apps (folded away). */
function SkillList({ skills, query }: { skills: LibrarySkill[]; query: string }) {
  const [showBuilt, setShowBuilt] = useState(false)
  const mine = skills.filter((k) => !k.builtIn)
  const built = skills.filter((k) => k.builtIn)
  if (!skills.length)
    return (
      <div className="lib-empty">
        <div className="lib-empty-title">{query ? 'Nothing matches' : 'No skills yet'}</div>
        <div className="lib-empty-sub">{query ? 'Try other words.' : 'Try “Save that as a skill”.'}</div>
      </div>
    )
  const row = (k: LibrarySkill) => (
    <div key={k.id} className="lib-row skill-row" role="button" tabIndex={0} onClick={() => window.watson.openSkill(k.id)} onKeyDown={(e) => e.key === 'Enter' && window.watson.openSkill(k.id)}>
      <span className={k.own ? 'lib-tile skill own' : 'lib-tile skill'} aria-hidden>
        <Sparkle size={14} />
      </span>
      <span className="lib-text">
        <span className="lib-title">{k.name}</span>
        <span className="lib-meta skill-desc">{k.description}</span>
        <span className="skill-apps">
          {k.sources.map((src) => (
            <span key={src} className={`skill-app ${src}`}>
              {SOURCE_LABEL[src]}
            </span>
          ))}
        </span>
      </span>
      <span className="lib-actions" onClick={(e) => e.stopPropagation()}>
        {SHARE_TARGETS.filter((t) => !k.sources.includes(t)).map((t) => (
          <button key={t} className="lib-act wide" onClick={() => window.watson.shareSkill(k.id, t)} title={`Share with ${SOURCE_LABEL[t]}`}>
            + {SOURCE_LABEL[t]}
          </button>
        ))}
        {k.own && (
          <button className="lib-act wide" onClick={() => window.watson.removeSkill(k.id)}>
            Remove
          </button>
        )}
      </span>
    </div>
  )
  return (
    <>
      {mine.length > 0 && (
        <section className="lib-group">
          <h3 className="lib-day">Yours</h3>
          <div className="lib-list">{mine.map(row)}</div>
        </section>
      )}
      {built.length > 0 && (
        <section className="lib-group">
          <button className={showBuilt ? 'lib-day skill-fold open' : 'lib-day skill-fold'} onClick={() => setShowBuilt(!showBuilt)}>
            Built into your apps <span className="lib-count">{built.length}</span>
          </button>
          {showBuilt && <div className="lib-list">{built.map(row)}</div>}
        </section>
      )}
    </>
  )
}
