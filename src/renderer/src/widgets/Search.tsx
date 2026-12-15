// One search across everything: every app's results in one list, the best first. Chips narrow it to one place; a row
// opens the thing in its own app (main resolves the row's ref; no path or address comes from here).
import { useEffect, useMemo, useState } from 'react'
import { SOURCE_LABEL, type SearchData, type SearchHit, type SearchSource } from '@shared/search'
import type { AppMarkName } from '@shared/types'
import { AppMark } from '../components/AppMark'
import { Bubble, Folder, LinkIcon, Wave } from '../components/Icons'

const APP: Partial<Record<SearchSource, AppMarkName>> = { notes: 'notes', mail: 'mail', calendar: 'calendar', reminders: 'reminders' }
const icons = new Map<AppMarkName, Promise<string | undefined>>()

function SourceMark({ source }: { source: SearchSource }) {
  const app = APP[source]
  const [icon, setIcon] = useState<string>()
  useEffect(() => {
    if (!app) return
    if (!icons.has(app)) icons.set(app, window.watson.appIcon(app).catch(() => undefined))
    let live = true
    void icons.get(app)!.then((i) => live && setIcon(i))
    return () => {
      live = false
    }
  }, [app])
  if (app) return <AppMark app={app} icon={icon} size={26} />
  return (
    <span className={`srch-glyph ${source}`} aria-hidden>
      {source === 'files' ? <Folder size={14} /> : source === 'recordings' ? <Wave size={14} /> : source === 'saved' ? <LinkIcon size={14} /> : <Bubble size={14} />}
    </span>
  )
}

function when(t: number | undefined, now: number) {
  if (!t) return ''
  const d = new Date(t)
  const today = new Date(now)
  const dayOf = (x: Date) => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()) / 86_400_000
  const diff = dayOf(d) - dayOf(today)
  if (diff === 0) return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  if (diff === 1) return 'Tomorrow'
  if (diff === -1) return 'Yesterday'
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(d.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) })
}

/** The words asked for, lit inside a line of text. */
function Lit({ text, words }: { text: string; words: string[] }) {
  if (!words.length) return <>{text}</>
  const re = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi')
  const parts = text.split(re)
  return <>{parts.map((p, i) => (i % 2 ? <mark key={i} className="srch-lit">{p}</mark> : p))}</>
}

function Row({ h, words, now }: { h: SearchHit; words: string[]; now: number }) {
  const meta = [h.who && h.source !== 'watson' ? h.who.replace(/\s*<[^>]*>/, '').replace(/^"|"$/g, '') : h.who, h.place].filter(Boolean).join(' · ')
  return (
    <button className="srch-row" onClick={() => window.watson.openSearchHit(h.ref)} title={`Open in ${SOURCE_LABEL[h.source]}`}>
      <SourceMark source={h.source} />
      <span className="srch-main">
        <span className="srch-title">
          <Lit text={h.title} words={words} />
        </span>
        {meta && <span className="srch-meta">{meta}</span>}
        {h.snippet && (
          <span className="srch-snip">
            <Lit text={h.snippet} words={words} />
          </span>
        )}
      </span>
      <span className="srch-when">{when(h.at, now)}</span>
    </button>
  )
}

export function SearchResults({ data, words }: { data: SearchData; words?: string[] }) {
  const [only, setOnly] = useState<SearchSource | null>(null)
  const now = Date.now()
  const lit = useMemo(() => words ?? data.query.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2), [words, data.query])
  const sources = Object.entries(data.counts ?? {}) as [SearchSource, number][]
  const shown = only ? data.hits.filter((h) => h.source === only) : data.hits
  return (
    <div className="card srch">
      {sources.length > 1 && (
        <div className="srch-chips" role="tablist">
          <button className={`srch-chip${only ? '' : ' on'}`} onClick={() => setOnly(null)} role="tab" aria-selected={!only}>
            All <b>{data.hits.length}</b>
          </button>
          {sources.map(([s, n]) => (
            <button key={s} className={`srch-chip${only === s ? ' on' : ''}`} onClick={() => setOnly(only === s ? null : s)} role="tab" aria-selected={only === s}>
              {SOURCE_LABEL[s]} <b>{n}</b>
            </button>
          ))}
        </div>
      )}
      {shown.length ? (
        <div className="srch-list">
          {shown.map((h) => (
            <Row key={h.ref} h={h} words={lit} now={now} />
          ))}
        </div>
      ) : (
        <div className="srch-none">Nothing found</div>
      )}
      {data.missed?.length ? <div className="srch-missed">{data.missed.map((m) => SOURCE_LABEL[m]).join(', ')} didn’t answer in time</div> : null}
    </div>
  )
}

/** Today's "Search everything" box: searches a moment after typing stops (the Mac apps are asked each time, so not on
 * every key); the last results stay, dimmed, while a new search runs. */
export function EverythingSearch({ query }: { query: string }) {
  const [data, setData] = useState<SearchData | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const q = query.trim()
    if (q.length < 2) return
    let live = true
    setBusy(true)
    const t = setTimeout(() => {
      window.watson
        .searchEverything(q)
        .then((d) => live && setData(d))
        .catch(() => live && setData({ query: q, hits: [] }))
        .finally(() => live && setBusy(false))
    }, 550)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [query])
  return (
    <div className={`srch-page${busy ? ' busy' : ''}`} aria-busy={busy}>
      {busy && !data ? (
        <div className="srch-wait">
          <span className="shimmer">Searching…</span>
        </div>
      ) : data ? (
        <SearchResults key={data.query} data={data} />
      ) : null}
    </div>
  )
}
