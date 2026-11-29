// The dashboard's Watson widgets: small square tiles like the Mac's own widgets, one per thing you
// looked at (weather per city, a stock per symbol, your calendar…), refreshed with live data by the
// main process (buildWidget). Each can be pinned to the screen or removed; removed ones stay away.
import { useCallback, useEffect, useState } from 'react'
import type { Block, WatsonTile } from '@shared/types'
import { skyLabel } from '@shared/weather'
import { Bolt, Check, Checklist, Close, Location, Pin, Play, Sparkle, WeatherIcon } from './components/Icons'
import { GAP, useGrid } from './MacWidgets'
import { background } from './widgets/Weather'

const REFRESH_MS = 60_000

function useNow(ms: number) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(t)
  }, [ms])
  return now
}

const money = (v: number) => v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const hm = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

function Spark({ values, color }: { values: number[]; color: string }) {
  if (values.length < 2) return <div className="wt-spark" />
  const min = Math.min(...values)
  const span = Math.max(...values) - min || 1
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * 100).toFixed(2)},${(36 - ((v - min) / span) * 32).toFixed(2)}`).join(' ')
  return (
    <svg className="wt-spark" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden>
      <polyline points={pts} fill="none" stroke={color} strokeWidth={2.2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  )
}

/** What the tile is called (for search and the screen reader). */
export function tileLabel(b: Block): string {
  switch (b.type) {
    case 'weather':
      return `Weather ${b.data.place}`
    case 'stock':
      return `${b.data.symbol} ${b.data.name}`
    case 'calendar':
      return 'Calendar'
    case 'reminders':
      return b.data.title || 'Reminders'
    case 'clock':
      return 'World clock'
    case 'battery':
      return 'Battery'
    case 'nowPlaying':
      return `Now playing ${b.data.title}`
    case 'notes':
      return 'Notes'
    case 'mail':
      return 'Mail'
    default:
      return b.type
  }
}

function TileBody({ b, k }: { b: Block; k: number }) {
  const now = useNow(30_000)
  switch (b.type) {
    case 'weather': {
      const d = b.data
      return (
        <div className="wt wt-weather" style={{ background: background(d.now.code, d.now.isDay) }}>
          <div className="wt-place">
            <span>{d.place}</span>
            {d.here && <Location size={Math.round(9 * k)} />}
          </div>
          <div className="wt-temp">{d.now.temp}°</div>
          <div className="wt-grow" />
          <WeatherIcon code={d.now.code} isDay={d.now.isDay} size={Math.round(18 * k)} />
          <div className="wt-cond">{skyLabel(d.now.code, d.now.isDay)}</div>
          <div className="wt-hl">
            H:{d.today.high}° L:{d.today.low}°
          </div>
        </div>
      )
    }
    case 'stock': {
      const d = b.data
      const up = d.change >= 0
      const color = up ? '#30D158' : '#FF453A'
      return (
        <div className="wt wt-stock">
          <div className="wt-row">
            <span className="wt-sym">{d.symbol}</span>
            <span className="wt-chg" style={{ color }}>
              {up ? '+' : ''}
              {d.changePct.toFixed(2)}%
            </span>
          </div>
          <div className="wt-sub">{d.name}</div>
          <div className="wt-grow" />
          <Spark values={d.points.map((p) => p.v)} color={color} />
          <div className="wt-price">{money(d.price)}</div>
        </div>
      )
    }
    case 'calendar': {
      const today = new Date(now)
      // What's still ahead today (event times are in ms).
      const midnight = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1).getTime()
      const events = b.data.days
        .flatMap((d) => d.events)
        .filter((e) => e.start < midnight && e.end > now)
        .sort((x, y) => Number(y.allDay) - Number(x.allDay) || x.start - y.start)
        .slice(0, 2)
      return (
        <div className="wt wt-cal">
          <div className="wt-weekday">{today.toLocaleDateString([], { weekday: 'long' }).toUpperCase()}</div>
          <div className="wt-day">{today.getDate()}</div>
          <div className="wt-grow" />
          {events.length ? (
            events.map((e) => (
              <div key={e.title + e.start} className="wt-event" style={{ borderColor: e.color }}>
                <span className="wt-event-title">{e.title}</span>
                <span className="wt-event-time">{e.allDay ? 'All day' : hm(e.start)}</span>
              </div>
            ))
          ) : (
            <div className="wt-muted">No more events today</div>
          )}
        </div>
      )
    }
    case 'reminders': {
      const d = b.data
      return (
        <div className="wt wt-rem">
          <div className="wt-row">
            <span className="wt-rem-icon">
              <Checklist size={Math.round(13 * k)} />
            </span>
            <span className="wt-count">{d.items.length}</span>
          </div>
          <div className="wt-label">{d.list || 'Reminders'}</div>
          <div className="wt-grow" />
          {d.items.slice(0, 3).map((r) => (
            <div key={r.id} className="wt-rem-item">
              <i style={{ borderColor: r.color || '#0a84ff' }} />
              <span>{r.title}</span>
            </div>
          ))}
        </div>
      )
    }
    case 'clock': {
      const cities = b.data.cities.slice(0, 3)
      const local = cities.find((c) => c.name === 'Local') ?? cities[0]
      const others = cities.filter((c) => c !== local)
      const at = (tz: string) => new Date(now).toLocaleTimeString([], { timeZone: tz, hour: 'numeric', minute: '2-digit' })
      return (
        <div className="wt wt-clock">
          <div className="wt-label">{local?.name === 'Local' ? 'Here' : local?.name}</div>
          <div className="wt-time">{local ? at(local.timeZone) : hm(now)}</div>
          <div className="wt-grow" />
          {others.map((c) => (
            <div key={c.name} className="wt-city">
              <span>{c.name}</span>
              <span>{at(c.timeZone)}</span>
            </div>
          ))}
        </div>
      )
    }
    case 'battery': {
      const pct = b.data.percent ?? 100
      const r = 15.5
      const c = 2 * Math.PI * r
      const color = pct <= 20 && !b.data.charging ? '#FF453A' : '#30D158'
      return (
        <div className="wt wt-battery">
          <svg className="wt-ring" viewBox="0 0 40 40" aria-hidden>
            <circle cx="20" cy="20" r={r} className="wt-ring-track" />
            <circle cx="20" cy="20" r={r} stroke={color} strokeDasharray={`${(pct / 100) * c} ${c}`} transform="rotate(-90 20 20)" className="wt-ring-fill" />
          </svg>
          <div className="wt-ring-icon">{b.data.charging ? <Bolt size={Math.round(14 * k)} /> : null}</div>
          <div className="wt-grow" />
          <div className="wt-big">{b.data.percent === null ? '—' : `${pct}%`}</div>
          <div className="wt-sub">{b.data.charging ? 'Charging' : b.data.onAC ? 'Power adapter' : 'Mac'}</div>
        </div>
      )
    }
    case 'nowPlaying': {
      const d = b.data
      return (
        <div className="wt wt-music" style={d.artworkUrl ? { backgroundImage: `linear-gradient(180deg, rgba(0,0,0,0.05), rgba(0,0,0,0.72)), url("${d.artworkUrl}")` } : undefined}>
          <div className="wt-label">{d.app === 'spotify' ? 'Spotify' : 'Music'}</div>
          <div className="wt-grow" />
          <div className="wt-track">{d.title}</div>
          <div className="wt-sub">{d.artist}</div>
          <button
            className="wt-play"
            aria-label={d.state === 'playing' ? 'Pause' : 'Play'}
            onClick={(e) => {
              e.stopPropagation()
              window.watson.music(d.app, 'playpause')
            }}
          >
            <Play size={Math.round(11 * k)} />
          </button>
        </div>
      )
    }
    case 'notes': {
      const [first, second] = b.data.notes
      return (
        <div className="wt wt-notes">
          <div className="wt-notes-head">Notes</div>
          {first ? (
            <>
              <div className="wt-note-title">{first.title}</div>
              <div className="wt-note-snip">{first.snippet}</div>
              {second && <div className="wt-note-more">{second.title}</div>}
            </>
          ) : (
            <div className="wt-muted">No notes</div>
          )}
        </div>
      )
    }
    case 'mail': {
      const m = b.data.messages[0]
      return (
        <div className="wt wt-mail">
          <div className="wt-row">
            <span className="wt-label">Mail</span>
            <span className="wt-count">{b.data.unread}</span>
          </div>
          <div className="wt-sub">unread</div>
          <div className="wt-grow" />
          {m && (
            <>
              <div className="wt-mail-from">{m.sender}</div>
              <div className="wt-mail-subj">{m.subject}</div>
            </>
          )}
        </div>
      )
    }
    default:
      return null
  }
}

/** Shown only when there is something to show. */
export function WatsonTilesSection({ query, version }: { query: string; version: number }) {
  const [tiles, setTiles] = useState<WatsonTile[] | null>(null)
  const [pinned, setPinned] = useState<string | null>(null)
  const grid = useGrid()
  const load = useCallback(async () => setTiles(await window.watson.watsonTiles()), [])

  // On open, when a new answer comes in, and every minute while the dashboard is visible.
  useEffect(() => {
    void load()
  }, [load, version])
  useEffect(() => {
    const t = setInterval(() => document.visibilityState === 'visible' && void load(), REFRESH_MS)
    return () => clearInterval(t)
  }, [load])

  const q = query.trim().toLowerCase()
  const list = (tiles ?? []).filter((t) => !q || tileLabel(t.block).toLowerCase().includes(q))
  if (!list.length) return null

  const remove = async (key: string) => {
    setTiles((ts) => (ts ?? []).filter((t) => t.key !== key))
    const s = await window.watson.getSettings()
    await window.watson.setSettings({ hiddenTiles: [...new Set([...s.hiddenTiles, key])].slice(-60) })
  }
  const pin = (t: WatsonTile) => {
    window.watson.pin(t.block)
    setPinned(t.key)
    setTimeout(() => setPinned((p) => (p === t.key ? null : p)), 1600)
  }

  const k = grid.cell / 150
  return (
    <section className="w-section wt-section">
      <header className="w-section-head">
        <span className="w-section-icon watson">
          <Sparkle size={11} />
        </span>
        <h3>Watson</h3>
      </header>
      <div ref={grid.ref} className="mw-grid" style={{ gridTemplateColumns: `repeat(${grid.cols}, ${grid.cell}px)`, gridAutoRows: `${grid.cell}px`, gap: GAP }}>
        {list.map((t) => (
          <div key={t.key} className="wt-tile" data-key={t.key} data-type={t.block.type} aria-label={tileLabel(t.block)} style={{ fontSize: 13 * k, borderRadius: 22 * k }}>
            <TileBody b={t.block} k={k} />
            <button className="wt-remove" aria-label="Remove" title="Remove" onClick={() => void remove(t.key)}>
              <Close size={10} />
            </button>
            <button className={pinned === t.key ? 'mw-pin done' : 'mw-pin'} aria-label="Pin to screen" title="Pin to screen" onClick={() => pin(t)}>
              {pinned === t.key ? <Check size={12} /> : <Pin size={12} />}
            </button>
          </div>
        ))}
      </div>
    </section>
  )
}
