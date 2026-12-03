// The dashboard's Watson widgets, drawn like the Mac's own: small (square), medium (2×1) and large
// (2×2) for each kind. Type is sized in em from the grid cell, so a tile looks the same at any width.
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Block, DashKind, NotesData, TileSize, WeatherData } from '@shared/types'
import { skyLabel } from '@shared/weather'
import { hostName, presetOf } from '@shared/webclips'
import { BatteryIcon, Bolt, Calendar, Chart, Checklist, Clock, Envelope, Globe, Hourglass, Location, Lock, MusicNote, Next, Note, Pause, Play, Prev, Sparkle, WeatherIcon } from '../components/Icons'
import { background } from './Weather'
import { siCanvas, siDuolingo, siFlightaware, siGithub, siGmail, siGooglecalendar, siNotion, siRobinhood, siStrava, siTesla, siYcombinator, siYoutube, type SimpleIcon } from 'simple-icons'

export function useNow(ms: number) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(t)
  }, [ms])
  return now
}

const money = (v: number) => v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const hm = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

function Spark({ values, color, fill }: { values: number[]; color: string; fill?: boolean }) {
  if (values.length < 2) return <div className="wt-spark" />
  const min = Math.min(...values)
  const span = Math.max(...values) - min || 1
  const xy = values.map((v, i) => [(i / (values.length - 1)) * 100, 37 - ((v - min) / span) * 33] as const)
  const pts = xy.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ')
  const id = `g${color.replace('#', '')}`
  return (
    <svg className="wt-spark" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden>
      {fill && (
        <>
          <defs>
            <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor={color} stopOpacity="0.32" />
              <stop offset="1" stopColor={color} stopOpacity="0" />
            </linearGradient>
          </defs>
          <polygon points={`0,40 ${pts} 100,40`} fill={`url(#${id})`} />
        </>
      )}
      <polyline points={pts} fill="none" stroke={color} strokeWidth={2.2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  )
}

/** The kind's icon: a rounded gradient square, like an app icon (gallery, empty tiles). */
export const KIND_LOOK: Record<DashKind, { colors: [string, string]; icon: (s: number) => ReactNode }> = {
  weather: { colors: ['#4ea4ff', '#1f6fe0'], icon: (s) => <WeatherIcon code={2} isDay size={s} /> },
  calendar: { colors: ['#ff6259', '#e0302a'], icon: (s) => <Calendar size={s} /> },
  reminders: { colors: ['#3d9bff', '#0a6cff'], icon: (s) => <Checklist size={s} /> },
  stock: { colors: ['#3a3a3f', '#18181b'], icon: (s) => <Chart size={s} /> },
  clock: { colors: ['#4a4a50', '#1f1f23'], icon: (s) => <Clock size={s} /> },
  battery: { colors: ['#45d16c', '#1fa548'], icon: (s) => <BatteryIcon size={s} /> },
  nowPlaying: { colors: ['#ff5f7e', '#e0245e'], icon: (s) => <MusicNote size={s} /> },
  notes: { colors: ['#ffd93d', '#f5b400'], icon: (s) => <Note size={s} /> },
  mail: { colors: ['#4ba6ff', '#1676f3'], icon: (s) => <Envelope size={s} /> },
  timers: { colors: ['#ffa53d', '#f07d00'], icon: (s) => <Hourglass size={s} /> },
  web: { colors: ['#8e8e93', '#5a5a5f'], icon: (s) => <Globe size={s} /> },
}

/** Real logos (simple-icons, CC0) for the website presets: a light tile with the logo in its colour, or the
 *  brand's colour with a white (or given) logo, like the apps' own icons. */
const BRAND: Record<string, { icon: SimpleIcon; tile: 'light' | 'brand' | 'dark'; fg?: string }> = {
  canvas: { icon: siCanvas, tile: 'brand' },
  gcal: { icon: siGooglecalendar, tile: 'light' },
  gmail: { icon: siGmail, tile: 'light' },
  github: { icon: siGithub, tile: 'dark' },
  notion: { icon: siNotion, tile: 'light' },
  youtube: { icon: siYoutube, tile: 'light' },
  tesla: { icon: siTesla, tile: 'brand' },
  robinhood: { icon: siRobinhood, tile: 'dark', fg: '#ccff00' },
  strava: { icon: siStrava, tile: 'brand' },
  duolingo: { icon: siDuolingo, tile: 'brand' },
  hn: { icon: siYcombinator, tile: 'brand' },
  flight: { icon: siFlightaware, tile: 'brand' },
}

const shade = (hex: string, amt: number) => {
  const n = parseInt(hex, 16)
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(v + (amt > 0 ? (255 - v) * amt : v * amt))))
  return `rgb(${ch(n >> 16)}, ${ch((n >> 8) & 255)}, ${ch(n & 255)})`
}

/** A site's own icon (fetched once per site by the main process), shared by every tile showing that site. */
const siteIcons = new Map<string, string | null | Promise<string | null>>()
function useSiteIcon(url: string | undefined): string | null {
  const key = url ? (() => { try { return new URL(url).origin } catch { return '' } })() : ''
  const known = key ? siteIcons.get(key) : null
  const [icon, setIcon] = useState<string | null>(typeof known === 'string' ? known : null)
  useEffect(() => {
    if (!key) return setIcon(null)
    let live = true
    let job = siteIcons.get(key)
    if (job === undefined) {
      job = window.watson.siteIcon(key).catch(() => null)
      siteIcons.set(key, job)
      void job.then((v) => siteIcons.set(key, v))
    }
    void Promise.resolve(job).then((v) => live && setIcon(v))
    return () => {
      live = false
    }
  }, [key])
  return icon
}

export function KindIcon({ kind, size = 28, preset, url }: { kind: DashKind; size?: number; preset?: string; url?: string }) {
  const p = kind === 'web' ? presetOf(preset) : undefined
  const brand = p ? BRAND[p.id] : undefined
  const site = useSiteIcon(kind === 'web' && !brand ? url ?? (p && !p.ask && p.url.startsWith('http') ? p.url : undefined) : undefined)
  const radius = size * 0.27
  if (brand) {
    const hex = brand.icon.hex
    const bg = brand.tile === 'light' ? 'linear-gradient(180deg, #ffffff, #e9e9ee)' : brand.tile === 'dark' ? 'linear-gradient(180deg, #34383f, #15171b)' : `linear-gradient(180deg, ${shade(hex, 0.18)}, ${shade(hex, -0.18)})`
    const fg = brand.fg ?? (brand.tile === 'light' ? `#${hex}` : '#fff')
    return (
      <span className="kind-icon brand" style={{ width: size, height: size, borderRadius: radius, background: bg }}>
        <svg viewBox="0 0 24 24" width={Math.round(size * 0.56)} height={Math.round(size * 0.56)} fill={fg} aria-hidden>
          <path d={brand.icon.path} />
        </svg>
      </span>
    )
  }
  if (site)
    return (
      <span className="kind-icon site" style={{ width: size, height: size, borderRadius: radius }}>
        <img src={site} alt="" draggable={false} onLoad={(e) => e.currentTarget.naturalWidth < 96 && e.currentTarget.classList.add('small')} />
      </span>
    )
  const [a, b] = p?.colors ?? KIND_LOOK[kind].colors
  const light = p && p.colors[0] === '#ffffff'
  return (
    <span className="kind-icon" style={{ width: size, height: size, borderRadius: radius, background: `linear-gradient(180deg, ${a}, ${b})`, color: light ? '#111' : '#fff' }}>
      {p && p.id !== 'any' ? <span className="kind-glyph" style={{ fontSize: size * (p.glyph.length > 1 ? 0.38 : 0.5) }}>{p.glyph}</span> : KIND_LOOK[kind].icon(Math.round(size * 0.58))}
    </span>
  )
}

/** What the tile is called (search, the screen reader). */
export function tileLabel(kind: DashKind, b: Block | null, params: Record<string, string> = {}): string {
  if (b?.type === 'weather') return `Weather ${b.data.place}`
  if (b?.type === 'stock') return `${b.data.symbol} ${b.data.name}`
  if (b?.type === 'reminders') return b.data.title || 'Reminders'
  if (b?.type === 'nowPlaying') return `Now playing ${b.data.title}`
  if (b?.type === 'webClip') return b.data.name
  if (b?.type === 'notes' && b.data.open && b.data.noteId) return `Note ${b.data.open.title}`
  if (kind === 'notes' && params.title) return `Note ${params.title}`
  if (kind === 'weather') return `Weather ${params.location || 'here'}`
  if (kind === 'stock') return `Stocks ${params.symbol ?? ''}`
  if (kind === 'web') return params.name || (presetOf(params.preset)?.ask?.kind === 'url' ? '' : presetOf(params.preset)?.name) || hostName(params.url ?? '')
  return { calendar: 'Calendar', reminders: 'Reminders', clock: 'World clock', battery: 'Battery', nowPlaying: 'Now playing', notes: 'Notes', mail: 'Mail', timers: 'Timers' }[kind as string] ?? kind
}

function Hours({ d, n }: { d: WeatherData; n: number }) {
  return (
    <div className="wt-hours">
      {d.hourly.slice(0, n).map((h, i) => (
        <div key={i} className="wt-hour">
          <span>{h.time}</span>
          <WeatherIcon code={h.code} isDay={h.isDay} size={18} />
          <b>{h.temp}°</b>
        </div>
      ))}
    </div>
  )
}

function Weather({ d, size, k }: { d: WeatherData; size: TileSize; k: number }) {
  const place = (
    <div className="wt-place">
      <span>{d.place}</span>
      {d.here && <Location size={Math.round(9 * k)} />}
    </div>
  )
  const sky = (
    <>
      <WeatherIcon code={d.now.code} isDay={d.now.isDay} size={Math.round(18 * k)} />
      <div className="wt-cond">{skyLabel(d.now.code, d.now.isDay)}</div>
      <div className="wt-hl">
        H:{d.today.high}° L:{d.today.low}°
      </div>
    </>
  )
  const bg = { background: background(d.now.code, d.now.isDay) }
  if (size === 'small')
    return (
      <div className="wt wt-weather" style={bg}>
        {place}
        <div className="wt-temp">{d.now.temp}°</div>
        <div className="wt-grow" />
        {sky}
      </div>
    )
  const lo = Math.min(...d.daily.map((x) => x.low))
  const span = Math.max(...d.daily.map((x) => x.high)) - lo || 1
  return (
    <div className={`wt wt-weather wt-${size}`} style={bg}>
      <div className="wt-row top">
        <div>
          {place}
          <div className="wt-temp">{d.now.temp}°</div>
        </div>
        <div className="wt-sky">{sky}</div>
      </div>
      <div className="wt-grow" />
      <Hours d={d} n={6} />
      {size === 'large' && (
        <div className="wt-days">
          {d.daily.slice(1, 6).map((x, i) => (
            <div key={i} className="wt-dayrow">
              <span className="wt-dayname">{x.day}</span>
              <WeatherIcon code={x.code} size={Math.round(15 * k)} />
              <span className="wt-lo">{x.low}°</span>
              <span className="wt-range">
                <i style={{ left: `${((x.low - lo) / span) * 100}%`, right: `${100 - ((x.high - lo) / span) * 100}%` }} />
              </span>
              <span>{x.high}°</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function Analog({ tz, now }: { tz: string; now: number }) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: 'numeric', hour12: false }).formatToParts(new Date(now))
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0) % 24
  const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0)
  const day = h >= 6 && h < 18
  const hand = (deg: number, len: number, w: number) => <line x1="20" y1="20" x2={20 + len * Math.sin((deg * Math.PI) / 180)} y2={20 - len * Math.cos((deg * Math.PI) / 180)} strokeWidth={w} strokeLinecap="round" />
  return (
    <svg className={day ? 'wt-face day' : 'wt-face'} viewBox="0 0 40 40" aria-hidden>
      <circle cx="20" cy="20" r="19" />
      {Array.from({ length: 12 }, (_, i) => (
        <line key={i} className="tick" x1={20 + 15.5 * Math.sin((i * Math.PI) / 6)} y1={20 - 15.5 * Math.cos((i * Math.PI) / 6)} x2={20 + 17 * Math.sin((i * Math.PI) / 6)} y2={20 - 17 * Math.cos((i * Math.PI) / 6)} strokeWidth={i % 3 ? 0.8 : 1.5} />
      ))}
      <g className="hands">
        {hand(((h % 12) + m / 60) * 30, 9.5, 2.2)}
        {hand(m * 6, 14, 1.6)}
      </g>
      <circle cx="20" cy="20" r="1.6" className="pin" />
    </svg>
  )
}

/** "Today, +8h" for a city against here. */
function offsetLabel(tz: string, now: number): string {
  const at = (z: string) => {
    const p = new Intl.DateTimeFormat('en-US', { timeZone: z, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hour12: false }).formatToParts(new Date(now))
    const g = (t: string) => Number(p.find((x) => x.type === t)?.value ?? 0)
    return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') % 24, g('minute'))
  }
  const local = Intl.DateTimeFormat().resolvedOptions().timeZone
  const diff = Math.round((at(tz) - at(local)) / 3_600_000)
  const dayDiff = new Date(at(tz)).getUTCDate() - new Date(at(local)).getUTCDate()
  const day = dayDiff === 0 ? 'Today' : dayDiff > 0 || dayDiff < -20 ? 'Tomorrow' : 'Yesterday'
  return diff ? `${day}, ${diff > 0 ? '+' : ''}${diff}h` : day
}

function Empty({ kind, text, k }: { kind: DashKind; text: string; k: number }) {
  return (
    <div className="wt wt-empty">
      <KindIcon kind={kind} size={Math.round(30 * k)} />
      <div className="wt-grow" />
      <div className="wt-empty-text">{text}</div>
    </div>
  )
}

/** `look`: a website widget as its numbers (default when it has a figure) or as the picture of its area. */
type Props = { kind: DashKind; b: Block | null; size: TileSize; k: number; onSignIn?: () => void; look?: string }

/** On the dashboard (not in the gallery's previews), a tile can be used in place: it gets its own refresh. */
export const TileActions = createContext<{ refresh: () => void } | null>(null)

/**
 * One chosen note, like iOS's Notes widget: its title and text. On the dashboard you can add a line at the bottom, or
 * (a plain note) edit the whole text in place; Save writes it into Notes. A click elsewhere opens it in Notes.
 */
function NoteTile({ d, size }: { d: NotesData; size: TileSize }) {
  const acts = useContext(TileActions)
  const n = d.open
  const [line, setLine] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const box = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (editing !== null) box.current?.focus()
  }, [editing !== null])
  if (!n || !d.noteId) return <div className="wt wt-notes"><div className="wt-muted">That note isn’t in Notes anymore.</div></div>
  const id = d.noteId
  const stop = (e: React.SyntheticEvent) => e.stopPropagation()
  const done = (r: { ok: boolean; error?: string }) => {
    setBusy(false)
    if (!r.ok) return setErr(r.error ?? 'Notes didn’t take it.')
    setErr('')
    acts?.refresh()
  }
  const add = async () => {
    const t = line.trim()
    if (!t || busy) return
    setBusy(true)
    const r = await window.watson.noteAppend(id, t)
    if (r.ok) setLine('')
    done(r)
  }
  const save = async () => {
    if (editing === null || busy) return
    setBusy(true)
    const r = await window.watson.noteSave(id, editing)
    if (r.ok) setEditing(null)
    done(r)
  }
  const live = Boolean(acts) && size !== 'small'
  return (
    <div className={`wt wt-notes wt-note-one wt-${size}${editing !== null ? ' editing' : ''}`}>
      <div className="wt-note-top">
        <span className="wt-notes-head">Notes</span>
        {live && editing === null && (
          <span className="wt-note-tools" onClick={stop} onPointerDown={stop}>
            {d.editable && (
              <button className="wt-note-btn" title="Edit the note" aria-label="Edit the note" onClick={() => (setEditing(`${n.title}\n${n.body}`), setErr(''))}>
                Edit
              </button>
            )}
            <button className="wt-note-btn" title="Open in Notes" aria-label="Open in Notes" onClick={() => window.watson.noteShow(id)}>
              Open
            </button>
          </span>
        )}
      </div>
      {editing !== null ? (
        <div className="wt-note-edit" onClick={stop} onPointerDown={stop}>
          <textarea
            ref={box}
            value={editing}
            onChange={(e) => setEditing(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation()
              if (e.key === 'Escape') setEditing(null)
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void save()
            }}
            aria-label="The note's text"
          />
          <span className="wt-note-row-actions">
            {err && <span className="wt-note-err">{err}</span>}
            <button className="wt-note-btn" onClick={() => setEditing(null)} disabled={busy}>
              Cancel
            </button>
            <button className="wt-note-btn primary" onClick={() => void save()} disabled={busy}>
              {busy ? 'Saving…' : 'Save'}
            </button>
          </span>
        </div>
      ) : (
        <>
          <div className="wt-note-title">{n.title}</div>
          <div className="wt-note-body">{n.body || <span className="wt-muted">Empty</span>}</div>
          {live && (
            <form
              className="wt-note-add"
              onClick={stop}
              onPointerDown={stop}
              onSubmit={(e) => {
                e.preventDefault()
                void add()
              }}
            >
              <input value={line} onChange={(e) => setLine(e.target.value)} onKeyDown={stop} placeholder="Add a line" aria-label="Add a line to the note" disabled={busy} />
              {err && <span className="wt-note-err" title={err}>!</span>}
            </form>
          )}
        </>
      )}
    </div>
  )
}

export function TileBody({ kind, b, size, k, onSignIn, look }: Props) {
  const now = useNow(kind === 'timers' ? 1000 : 30_000)
  if (!b) {
    if (kind === 'nowPlaying') return <Empty kind={kind} text="Not Playing" k={k} />
    if (kind === 'web') return <div className="wt wt-web loading" />
    return <div className="wt wt-loading" />
  }
  switch (b.type) {
    case 'weather':
      return <Weather d={b.data} size={size} k={k} />
    case 'stock': {
      const d = b.data
      const up = d.change >= 0
      const color = up ? '#30D158' : '#FF453A'
      const values = d.points.map((p) => p.v)
      const change = (
        <span className="wt-chg" style={{ color }}>
          {up ? '+' : ''}
          {d.changePct.toFixed(2)}%
        </span>
      )
      if (size === 'small')
        return (
          <div className="wt wt-stock">
            <div className="wt-row">
              <span className="wt-sym">{d.symbol}</span>
              {change}
            </div>
            <div className="wt-sub">{d.name}</div>
            <div className="wt-grow" />
            <Spark values={values} color={color} />
            <div className="wt-price">{money(d.price)}</div>
          </div>
        )
      const hi = Math.max(...values)
      const lo = Math.min(...values)
      return (
        <div className={`wt wt-stock wt-${size}`}>
          <div className="wt-row top">
            <div className="wt-col">
              <span className="wt-sym">{d.symbol}</span>
              <span className="wt-sub">{d.name}</span>
            </div>
            <div className="wt-col end">
              <span className="wt-price">{money(d.price)}</span>
              <span className={up ? 'wt-pill up' : 'wt-pill down'}>
                {up ? '+' : ''}
                {money(d.change)} ({d.changePct.toFixed(2)}%)
              </span>
            </div>
          </div>
          <div className="wt-chart">
            <Spark values={values} color={color} fill />
          </div>
          {size === 'large' && (
            <div className="wt-stats">
              <div>
                <span>Open</span>
                <b>{money(values[0] ?? d.price)}</b>
              </div>
              <div>
                <span>High</span>
                <b>{money(hi)}</b>
              </div>
              <div>
                <span>Low</span>
                <b>{money(lo)}</b>
              </div>
              <div>
                <span>Range</span>
                <b>{d.range}</b>
              </div>
            </div>
          )}
        </div>
      )
    }
    case 'calendar': {
      const today = new Date(now)
      const midnight = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1).getTime()
      const ahead = b.data.days
        .flatMap((d) => d.events.map((e) => ({ ...e, day: d.label })))
        .filter((e) => e.end > now)
        .sort((x, y) => x.start - y.start || Number(y.allDay) - Number(x.allDay))
      const todays = ahead.filter((e) => e.start < midnight).sort((x, y) => Number(y.allDay) - Number(x.allDay) || x.start - y.start)
      const head = (
        <>
          <div className="wt-weekday">{today.toLocaleDateString([], { weekday: 'long' }).toUpperCase()}</div>
          <div className="wt-day">{today.getDate()}</div>
        </>
      )
      const ev = (e: (typeof ahead)[number]) => (
        <div key={e.title + e.start} className="wt-event" style={{ borderColor: e.color }}>
          <span className="wt-event-title">{e.title}</span>
          <span className="wt-event-time">{e.allDay ? 'All day' : `${hm(e.start)} – ${hm(e.end)}`}</span>
        </div>
      )
      if (size === 'small')
        return (
          <div className="wt wt-cal">
            {head}
            <div className="wt-grow" />
            {todays.length ? todays.slice(0, 2).map(ev) : <div className="wt-muted">No more events today</div>}
          </div>
        )
      const list = size === 'medium' ? ahead.slice(0, 3) : ahead.slice(0, 7)
      let lastDay = ''
      return (
        <div className={`wt wt-cal wt-${size}`}>
          <div className={size === 'medium' ? 'wt-cal-side' : 'wt-cal-head'}>
            {head}
            {size === 'medium' && <div className="wt-muted">{todays.length ? `${todays.length} event${todays.length > 1 ? 's' : ''} today` : 'Nothing else today'}</div>}
          </div>
          <div className="wt-cal-list">
            {list.length ? (
              list.map((e) => {
                const label = e.start < midnight ? '' : e.day
                const show = label && label !== lastDay
                lastDay = label || lastDay
                return (
                  <div key={e.title + e.start}>
                    {show && <div className="wt-cal-day">{label.toUpperCase()}</div>}
                    {ev(e)}
                  </div>
                )
              })
            ) : (
              <div className="wt-muted">No upcoming events</div>
            )}
          </div>
        </div>
      )
    }
    case 'reminders': {
      const d = b.data
      const n = size === 'small' ? 3 : size === 'medium' ? 6 : 11
      const items = d.items.slice(0, n).map((r) => (
        <div key={r.id} className="wt-rem-item">
          <i style={{ borderColor: r.color || '#0a84ff' }} />
          <span>{r.title}</span>
        </div>
      ))
      if (size === 'small')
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
            {items}
          </div>
        )
      return (
        <div className={`wt wt-rem wt-${size}`}>
          <div className="wt-row">
            <div className="wt-rem-title">
              <span className="wt-rem-icon">
                <Checklist size={Math.round(13 * k)} />
              </span>
              <span className="wt-label">{d.list || 'Reminders'}</span>
            </div>
            <span className="wt-count">{d.items.length}</span>
          </div>
          <div className={size === 'medium' ? 'wt-rem-grid' : 'wt-rem-list'}>{items.length ? items : <div className="wt-muted">All done</div>}</div>
        </div>
      )
    }
    case 'clock': {
      const local = b.data.cities.find((c) => c.name === 'Local') ?? b.data.cities[0]
      const others = b.data.cities.filter((c) => c !== local)
      const at = (tz: string) => new Date(now).toLocaleTimeString([], { timeZone: tz, hour: 'numeric', minute: '2-digit' })
      if (size === 'small')
        return (
          <div className="wt wt-clock">
            <div className="wt-label">{local?.name === 'Local' ? 'Here' : local?.name}</div>
            <div className="wt-time">{dayPart(local ? at(local.timeZone) : hm(now))}</div>
            <div className="wt-grow" />
            {others.slice(0, 2).map((c) => (
              <div key={c.name} className="wt-city">
                <span>{c.name}</span>
                <span>{at(c.timeZone)}</span>
              </div>
            ))}
          </div>
        )
      return (
        <div className="wt wt-clock wt-medium">
          {b.data.cities.slice(0, 4).map((c) => (
            <div key={c.name} className="wt-clock-col">
              <Analog tz={c.timeZone} now={now} />
              <div className="wt-clock-name">{c.name === 'Local' ? 'Here' : c.name}</div>
              <div className="wt-clock-off">{c.name === 'Local' ? at(c.timeZone) : offsetLabel(c.timeZone, now)}</div>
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
      const ring = (
        <div className="wt-ring-wrap">
          <svg className="wt-ring" viewBox="0 0 40 40" aria-hidden>
            <circle cx="20" cy="20" r={r} className="wt-ring-track" />
            <circle cx="20" cy="20" r={r} stroke={color} strokeDasharray={`${(pct / 100) * c} ${c}`} transform="rotate(-90 20 20)" className="wt-ring-fill" />
          </svg>
          <div className="wt-ring-icon" style={{ color }}>
            {b.data.charging ? <Bolt size={Math.round(14 * k)} /> : <BatteryIcon size={Math.round(14 * k)} />}
          </div>
        </div>
      )
      const state = b.data.charging ? 'Charging' : b.data.onAC ? 'Power adapter' : 'On battery'
      if (size === 'small')
        return (
          <div className="wt wt-battery">
            {ring}
            <div className="wt-grow" />
            <div className="wt-big">{b.data.percent === null ? '—' : `${pct}%`}</div>
            <div className="wt-sub">{state}</div>
          </div>
        )
      return (
        <div className="wt wt-battery wt-medium">
          {ring}
          <div className="wt-col">
            <span className="wt-label">This Mac</span>
            <span className="wt-big">{b.data.percent === null ? '—' : `${pct}%`}</span>
            <span className="wt-sub">{b.data.timeRemaining && !b.data.onAC ? `${b.data.timeRemaining} left` : state}</span>
          </div>
        </div>
      )
    }
    case 'nowPlaying': {
      const d = b.data
      const playing = d.state === 'playing'
      const ctl = (action: 'playpause' | 'next' | 'previous') => (e: React.MouseEvent) => {
        e.stopPropagation()
        window.watson.music(d.app, action)
      }
      if (size === 'small')
        return (
          <div className="wt wt-music" style={d.artworkUrl ? { backgroundImage: `linear-gradient(180deg, rgba(0,0,0,0.05), rgba(0,0,0,0.72)), url("${d.artworkUrl}")` } : undefined}>
            <div className="wt-label">{d.app === 'spotify' ? 'Spotify' : 'Music'}</div>
            <div className="wt-grow" />
            <div className="wt-track">{d.title}</div>
            <div className="wt-sub">{d.artist}</div>
            <button className="wt-play" aria-label={playing ? 'Pause' : 'Play'} onClick={ctl('playpause')}>
              {playing ? <Pause size={Math.round(11 * k)} /> : <Play size={Math.round(11 * k)} />}
            </button>
          </div>
        )
      const at = d.durationSec ? Math.min(1, d.positionSec / d.durationSec) : 0
      return (
        <div className="wt wt-music wt-medium">
          <div className="wt-art" style={d.artworkUrl ? { backgroundImage: `url("${d.artworkUrl}")` } : undefined}>{!d.artworkUrl && <MusicNote size={Math.round(26 * k)} />}</div>
          <div className="wt-col">
            <span className="wt-label">{d.app === 'spotify' ? 'Spotify' : 'Music'}</span>
            <div className="wt-grow" />
            <span className="wt-track">{d.title}</span>
            <span className="wt-sub">{d.artist}</span>
            <div className="wt-progress">
              <i style={{ width: `${at * 100}%` }} />
            </div>
            <div className="wt-controls">
              <button aria-label="Previous" onClick={ctl('previous')}>
                <Prev size={Math.round(13 * k)} />
              </button>
              <button aria-label={playing ? 'Pause' : 'Play'} onClick={ctl('playpause')}>
                {playing ? <Pause size={Math.round(15 * k)} /> : <Play size={Math.round(15 * k)} />}
              </button>
              <button aria-label="Next" onClick={ctl('next')}>
                <Next size={Math.round(13 * k)} />
              </button>
            </div>
          </div>
        </div>
      )
    }
    case 'notes': {
      if (b.data.noteId) return <NoteTile d={b.data} size={size} />
      const notes = b.data.notes
      if (size === 'small') {
        const [first, second] = notes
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
      return (
        <div className={`wt wt-notes wt-${size}`}>
          <div className="wt-notes-head">
            Notes <span>{notes.length}</span>
          </div>
          {notes.slice(0, size === 'medium' ? 2 : 6).map((n) => (
            <div key={n.id} className="wt-note-row">
              <div className="wt-note-title">{n.title}</div>
              <div className="wt-note-line">
                <span>{new Date(n.modified).toLocaleDateString([], { month: 'short', day: 'numeric' })}</span> {n.snippet}
              </div>
            </div>
          ))}
          {!notes.length && <div className="wt-muted">No notes</div>}
        </div>
      )
    }
    case 'mail': {
      const msgs = b.data.messages
      if (size === 'small') {
        const m = msgs[0]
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
      return (
        <div className={`wt wt-mail wt-${size}`}>
          <div className="wt-row">
            <span className="wt-label">
              <Envelope size={Math.round(12 * k)} /> Inbox
            </span>
            <span className="wt-mail-count">{b.data.unread} unread</span>
          </div>
          <div className="wt-mail-list">
            {msgs.slice(0, size === 'medium' ? 2 : 6).map((m) => (
              <div key={m.id} className="wt-mail-row">
                <div className="wt-row">
                  <span className="wt-mail-from">{m.sender}</span>
                  <span className="wt-mail-time">{hm(m.date)}</span>
                </div>
                <div className="wt-mail-subj">{m.subject}</div>
              </div>
            ))}
            {!msgs.length && <div className="wt-muted">No unread mail</div>}
          </div>
        </div>
      )
    }
    case 'timers': {
      const items = b.data.items.filter((t) => t.endsAt > now - 60_000)
      if (!items.length) return <Empty kind="timers" text="No timers" k={k} />
      const left = (t: (typeof items)[number]) => {
        const s = Math.max(0, Math.round((t.endsAt - now) / 1000))
        if (t.kind === 'alarm') return hm(t.endsAt)
        return s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
      }
      const name = (t: (typeof items)[number]) => t.label || (t.kind === 'alarm' ? 'Alarm' : 'Timer')
      const frac = (t: (typeof items)[number]) => (t.durationSec ? Math.max(0, Math.min(1, (t.endsAt - now) / (t.durationSec * 1000))) : 0)
      if (size === 'small') {
        const t = items[0]
        return (
          <div className="wt wt-timers">
            <div className="wt-label">{name(t)}</div>
            <div className="wt-grow" />
            <div className="wt-time">{left(t)}</div>
            <div className="wt-progress orange">
              <i style={{ width: `${frac(t) * 100}%` }} />
            </div>
            {items.length > 1 && <div className="wt-sub">+{items.length - 1} more</div>}
          </div>
        )
      }
      return (
        <div className="wt wt-timers wt-medium">
          {items.slice(0, 3).map((t) => (
            <div key={t.id} className="wt-timer-row">
              <span className="wt-label">{name(t)}</span>
              <span className="wt-timer-left">{left(t)}</span>
              <div className="wt-progress orange">
                <i style={{ width: `${frac(t) * 100}%` }} />
              </div>
            </div>
          ))}
        </div>
      )
    }
    case 'webClip': {
      const d = b.data
      // The clean look: the area's main number, what it is and how it changed (the picture stays one click away).
      if (d.state === 'ok' && d.figures && look !== 'picture')
        return (
          <div className={`wt wt-web-num wt-${size}`}>
            <div className="wt-web-num-top">
              <KindIcon kind="web" preset={d.preset} url={d.url} size={Math.round(18 * k)} />
              <span>{d.name}</span>
            </div>
            <div className="wt-grow" />
            {d.figures.label && <div className="wt-web-num-label">{d.figures.label}</div>}
            <div className="wt-web-num-big" style={{ fontSize: Math.round((size === 'small' ? 22 : 30) * k) }}>
              {d.figures.headline}
            </div>
            {d.figures.sub && <div className={`wt-web-num-sub${/^[-−▼]|\(-/.test(d.figures.sub) ? ' down' : /^[+▲]/.test(d.figures.sub) ? ' up' : ''}`}>{d.figures.sub}</div>}
            {size !== 'small' &&
              d.figures.lines.slice(0, size === 'large' ? 4 : 2).map((l) => (
                <div key={l} className="wt-web-num-line">
                  {l}
                </div>
              ))}
          </div>
        )
      if (d.state === 'ok' && d.image)
        return (
          <div className="wt wt-web">
            <img src={d.image} alt="" draggable={false} />
            <div className="wt-web-tag">
              <KindIcon kind="web" preset={d.preset} url={d.url} size={Math.round(14 * k)} />
              <span>{d.name}</span>
            </div>
          </div>
        )
      return (
        <div className={`wt wt-web-state wt-${size}`}>
          <KindIcon kind="web" preset={d.preset} url={d.url} size={Math.round(30 * k)} />
          <div className="wt-grow" />
          <div className="wt-web-name">{d.name}</div>
          {d.state === 'signin' || d.state === 'new' ? (
            <button
              className="wt-signin"
              onClick={(e) => {
                e.stopPropagation()
                onSignIn?.()
              }}
            >
              {d.state === 'new' ? (
                'Set Up'
              ) : (
                <>
                  <Lock size={Math.round(10 * k)} /> Sign In
                </>
              )}
            </button>
          ) : d.state === 'blocked' ? (
            <div className="wt-sub wrap">Google doesn’t allow sign-in here. Its desktop widget shows under On this Mac.</div>
          ) : (
            <div className="wt-sub wrap">Couldn’t load {hostName(d.url)}</div>
          )}
        </div>
      )
    }
    default:
      return (
        <div className="wt wt-empty">
          <Sparkle size={18} />
        </div>
      )
  }
}

/** "11:36 AM" with the AM/PM small beside the digits, so the time stays on one line in a small tile. */
function dayPart(t: string) {
  const m = /^(.*?)\s*([AP]\.?M\.?)$/i.exec(t)
  return m ? (
    <>
      {m[1]}
      <small className="wt-ampm">{m[2]}</small>
    </>
  ) : (
    t
  )
}
