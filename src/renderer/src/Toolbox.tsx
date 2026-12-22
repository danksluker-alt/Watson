// Watson's tools as pages of the one notch panel (the dashboard's dock: Calendar, Reminders, Notifications, Clipboard,
// Shelf, Timer, Prompter). Everything here is read locally; nothing calls the model. Pure rules (filters, groupings) are
// in shared/toolbox.ts.
import { useCallback, useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { WidgetCard } from './TodayCards'
import { WidgetGallery, type GalleryExtra, type GalleryPick } from './WidgetGallery'
import { motion } from 'motion/react'
import { addable, addGalleryWidget, addWidget, canWiden, cleanGrid, isGallery, GRID_UNITS, HOME_WIDGETS, moveWidget, nearestCard, removeWidget, resizeWidget, unitsOf, type GridItem, type HomeWidget } from '@shared/homeGrid'
import { gridRows } from '@shared/panelSize'
import type { CalEvent, HistoryData, HistoryTurn, UIState, WeatherData } from '@shared/types'
import { joinWindow } from '@shared/meeting'
import { sizeLabel } from '@shared/files'
import { readable } from '@shared/linkText'
import { skyLabel, skyOf } from '@shared/weather'
import {
  agoShort,
  recentAi,
  aiItems,
  busyDays,
  alertChips,
  clipCounts,
  clipKind,
  clipTitle,
  clipUrl,
  elapsed,
  fileCounts,
  filterAlerts,
  filterClips,
  filterFiles,
  KIND_WORD,
  monthCells,
  TIMER_PRESETS,
  KEEP_HANDY,
  shelfLine,
  TAB_LABEL,
  type AiItem,
  type ClipFilter,
  type FileFilter,
  type ToolboxAlert,
  type ToolboxClip,
} from '@shared/toolbox'
import { ArrowOut, Bell, Calendar as CalendarIcon, Check, Checklist, Chevron, Clipboard, Clock, Close, Hourglass, LinkIcon, Minus, MusicNote, Next, Pause, Play, Plus, Prev, ShelfTray, Sparkle, TextLines, WeatherIcon } from './components/Icons'
import { Beam } from './components/Beam'
import { AgentMark } from './components/AgentMark'
import { MusicMark } from './components/MusicMark'
import { useCover } from './components/Cover'
import { KindBadge } from './components/FileChip'

type Reminder = { id: string; title: string; due?: number; list: string; color: string }

/** Re-renders every `ms` while `on` (a JS timer, never a CSS animation: nothing runs when nothing counts). */
function useNow(on: boolean, ms: number) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!on) return
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(t)
  }, [on, ms])
  return now
}

/** The tools that are pages of the one notch panel (its dock): what the old toolbox's tabs became. */
export type ToolPageKey = 'alerts' | 'clipboard' | 'shelf' | 'reminders' | 'calendar' | 'timer' | 'prompter'

/**
 * One tool as a page of the dashboard (the toolbox and the dashboard are one panel now): it reads only what it shows,
 * and again whenever that source says it changed.
 */
export function ToolPage({ s, tab }: { s: UIState; tab: ToolPageKey }) {
  const [clips, setClips] = useState<{ on: boolean; clips: ToolboxClip[] } | null>(null)
  const [alerts, setAlerts] = useState<ToolboxAlert[] | null>(null)
  const [reminders, setReminders] = useState<{ items: Reminder[]; note?: string } | null>(null)
  const loadClips = useCallback(() => void window.watson.toolbox.clips().then(setClips).catch(() => setClips({ on: true, clips: [] })), [])
  const loadAlerts = useCallback(() => void window.watson.alerts().then((a) => setAlerts(a.recent)).catch(() => setAlerts([])), [])
  const loadReminders = useCallback(() => void window.watson.todayReminders().then((r) => setReminders({ items: r.items, note: r.note })).catch(() => setReminders({ items: [] })), [])
  const copyAt = s.flash?.kind === 'copy' ? s.flash.until : 0
  useEffect(() => void (tab === 'clipboard' && loadClips()), [tab, loadClips, copyAt])
  useEffect(() => void (tab === 'alerts' && loadAlerts()), [tab, loadAlerts, s.alertsAt])
  // Changed by voice or in Reminders/Calendar: the page follows.
  const [changed, setChanged] = useState(0)
  useEffect(() => window.watson.onDashboard(() => setChanged((n) => n + 1)), [])
  useEffect(() => void (tab === 'reminders' && loadReminders()), [tab, loadReminders, changed])
  return (
    <div className="toolbox tool-page" data-tab={tab}>
      <div className="tb-body" role="region" aria-label={TAB_LABEL[tab]}>
        {tab === 'alerts' && <AlertsTab list={alerts} s={s} />}
        {tab === 'clipboard' && <ClipsTab data={clips} />}
        {tab === 'shelf' && <ShelfTab s={s} />}
        {tab === 'reminders' && <RemindersTab data={reminders} reload={loadReminders} />}
        {tab === 'calendar' && <CalendarTab changed={changed} />}
        {tab === 'timer' && <TimerTab s={s} />}
        {tab === 'prompter' && <PrompterTab />}
      </div>
    </div>
  )
}

/** Today's widget grid (HomeTab below): up to 8 widgets, edit to move, add, remove and resize them. */
export function HomeCards({ s }: { s: UIState }) {
  return <HomeTab s={s} ai={aiItems(s.jobs, s.coding?.sessions ?? [], s.watch?.list ?? [])} />
}

function MusicCard({ s, span = 1 }: { s: UIState; span?: 1 | 2 }) {
  const np = s.nowPlaying?.title ? s.nowPlaying : null
  const song = np ?? (s.lastSong?.title ? { ...s.lastSong, playing: false } : null)
  const cover = useCover(s.lastSong?.art)
  const same = Boolean(song && s.lastSong && s.lastSong.title === song.title && s.lastSong.artist === song.artist)
  const art = same ? cover : null
  // Square: the cover fills the card, the song and the controls sit on a soft shade at its foot (like the iPhone's
  // Now Playing widget). Wide: the cover on the left, the words and controls beside it on a wash of the cover.
  return (
    <div className={`tb-card tb-music${art ? ' has-art' : ''}${span === 2 ? ' wide' : ''}`} data-card="music" data-playing={np?.playing ? 'yes' : 'no'}>
      {art && span === 2 && <div className="tb-music-tint" style={{ backgroundImage: `url("${art}")` }} aria-hidden />}
      <div className="tb-cover">
        {art ? <img src={art} alt="" draggable={false} /> : <span className="tb-cover-empty"><MusicMark app={song?.app ?? 'music'} size={span === 2 ? 30 : 34} /></span>}
      </div>
      {song && <span className="tb-cover-app" title={song.app === 'spotify' ? 'Spotify' : 'Music'}><MusicMark app={song.app} size={13} /></span>}
      <div className="tb-music-body">
        <div className="tb-music-text">
          {song ? (
            <>
              <div className="tb-song" title={song.title}>
                {song.title}
              </div>
              <div className="tb-sub">{song.artist || (np ? '' : 'Last played')}</div>
            </>
          ) : (
            <div className="tb-quiet">Nothing played yet</div>
          )}
        </div>
        <div className="tb-controls">
          <button className="tb-btn" disabled={!song} onClick={() => song && window.watson.music(song.app, 'previous')} aria-label="Previous" title="Previous">
            <Prev size={11} />
          </button>
          <button className="tb-btn main" disabled={!song} onClick={() => song && window.watson.music(song.app, 'playpause')} aria-label={song?.playing ? 'Pause' : 'Play'} title={song?.playing ? 'Pause' : 'Play'}>
            {song?.playing ? <Pause size={12} /> : <Play size={12} />}
          </button>
          <button className="tb-btn" disabled={!song} onClick={() => song && window.watson.music(song.app, 'next')} aria-label="Next" title="Next">
            <Next size={11} />
          </button>
        </div>
      </div>
    </div>
  )
}


/**
 * Today's widget grid: up to 8 widgets on 4 columns × 2 rows (squares, or wide ones over two columns; rules in
 * shared/homeGrid.ts, saved as settings.homeGrid). Edit (the header's grid button, or press and hold a card) lets you drag cards to a new
 * place, remove them (−), switch square/wide, and add from the catalog. A click on a card opens its page.
 */
function HomeTab({ s, ai }: { s: UIState; ai: AiItem[] }) {
  const [weather, setWeather] = useState<WeatherData | null | 'none'>(null)
  const [grid, setGrid] = useState<GridItem[] | null>(null)
  const [editing, setEditing] = useState(false)
  // The full widget gallery (every widget the old Widgets page had: stocks, notes, websites, desktop widgets…).
  const [gallery, setGallery] = useState(false)
  // A gallery widget being changed (its city, symbol, note…), from its menu's Change….
  const [editingWidget, setEditingWidget] = useState<GridItem['id'] | null>(null)
  useEffect(() => {
    let on = true
    void window.watson.getSettings().then((st) => on && setGrid(cleanGrid(st.homeGrid, st.toolboxCards)))
    return () => {
      on = false
    }
  }, [])
  const has = (id: HomeWidget) => Boolean(grid?.some((g) => g.id === id))
  useEffect(() => {
    if (!has('weather')) return
    let on = true
    void window.watson
      .dashPreview('weather', {})
      .then((b) => on && setWeather(b?.type === 'weather' ? b.data : 'none'))
      .catch(() => on && setWeather('none'))
    return () => {
      on = false
    }
  }, [has('weather')])
  const save = (g: GridItem[]) => {
    setGrid(g)
    void window.watson.setSettings({ homeGrid: g })
  }
  const now = useNow(true, ai.length || s.timers.length ? 1000 : 15_000)
  const first = ai[0]
  // What you handed to your AIs lately (Watson's hand-offs from the history, finished ones; never your own coding sessions).
  const [handed, setHanded] = useState<HistoryData['jobs']>([])
  useEffect(() => {
    const load = (h: HistoryData) => setHanded(h.jobs)
    void window.watson.getHistory().then(load)
    return window.watson.onHistory(load)
  }, [])
  const done = first
    ? []
    : recentAi(
        [...new Map([...handed, ...s.jobs].map((j) => [j.jobId, j])).values()] as HistoryData['jobs'],
        [],
        6,
      )
        .filter((x) => x.ok)
        .slice(0, 3)
  const d = new Date(now)
  const open = (tab: string) => window.dispatchEvent(new CustomEvent('watson:open-tab', { detail: tab }))

  // What the other widgets show (read only when that widget is on the grid).
  const [events, setEvents] = useState<CalEvent[] | null>(null)
  const [rems, setRems] = useState<Reminder[] | null>(null)
  const [clips, setClips] = useState<ToolboxClip[] | null>(null)
  const [alerts, setAlerts] = useState<ToolboxAlert[] | null>(null)
  const [news, setNews] = useState<{ title: string; url: string; source: string; at: number }[] | null>(null)
  useEffect(() => {
    if (!has('news')) return
    const load = () => void window.watson.homeNews().then(setNews).catch(() => setNews([]))
    load()
    // Fresh headlines every 15 minutes while Today is open.
    const t = setInterval(load, 15 * 60_000)
    return () => clearInterval(t)
  }, [has('news')])
  const [remError, setRemError] = useState('')
  const loadRems = useCallback(() => void window.watson.todayReminders().then((r) => setRems(r.items)).catch(() => setRems([])), [])
  useEffect(() => {
    if (!remError) return
    const t = setTimeout(() => setRemError(''), 5000)
    return () => clearTimeout(t)
  }, [remError])
  // Calendar or Reminders changed (by voice, or in their apps): the cards follow, even while the panel waits hidden.
  const [changed, setChanged] = useState(0)
  useEffect(() => window.watson.onDashboard(() => setChanged((n) => n + 1)), [])
  useEffect(() => void (has('agenda') && window.watson.todayEvents(2).then((r) => setEvents(r.events)).catch(() => setEvents([]))), [has('agenda'), changed])
  useEffect(() => void (has('reminders') && loadRems()), [has('reminders'), loadRems, changed])
  useEffect(() => void (has('clipboard') && window.watson.toolbox.clips().then((c) => setClips(c.clips)).catch(() => setClips([]))), [has('clipboard'), s.flash?.kind === 'copy' ? s.flash.until : 0])
  useEffect(() => void (has('alerts') && window.watson.alerts().then((a) => setAlerts(a.recent)).catch(() => setAlerts([]))), [has('alerts'), s.alertsAt])

  // The header's Edit toggles editing; the header hears back when it starts or ends.
  useEffect(() => {
    // No detail = the header's Edit (a toggle); 'on' / 'gallery' = Watson opening it (always on).
    const t = (e: Event) => {
      const d = (e as CustomEvent).detail
      if (d === 'on' || d === 'gallery') {
        setEditing(true)
        if (d === 'gallery') setGallery(true)
      } else setEditing((x) => !x)
    }
    window.addEventListener('today:grid-edit', t)
    return () => window.removeEventListener('today:grid-edit', t)
  }, [])
  useEffect(() => void window.dispatchEvent(new CustomEvent('today:grid-editing', { detail: editing })), [editing])
  // Esc leaves editing (and closes the picker first).
  useEffect(() => {
    if (!editing) return
    const k = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      if (gallery) setGallery(false)
      else if (editingWidget) setEditingWidget(null)
      else setEditing(false)
    }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [editing, gallery, editingWidget])

  const [menu, setMenu] = useState<{ id: GridItem['id']; x: number; y: number } | null>(null)
  // A press still waiting to become a hold never fires after the grid is gone.
  useEffect(() => () => void (hold.current && clearTimeout(hold.current)), [])
  // Esc closes a card's menu.
  useEffect(() => {
    if (!menu) return
    const k = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      setMenu(null)
    }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [menu])
  // Dragging while editing: the card follows the pointer; let go over another card's place and it moves there.
  const gridRef = useRef<HTMLDivElement>(null)
  const dragging = useRef<{ id: GridItem['id']; x: number; y: number; el: HTMLElement } | null>(null)
  const [dragId, setDragId] = useState<GridItem['id'] | null>(null)
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Press and hold a card (anywhere on it, even a card that's a button): its menu opens there; moving while still
  // holding drags it at once (editing starts). A right-click opens the same menu. A hold never also clicks the card.
  const press = useRef<{ id: GridItem['id']; x: number; y: number; el: HTMLElement; held: boolean; pointer: number } | null>(null)
  const swallowClick = useRef(false)
  // The pointer is captured only once a drag starts (capturing at press time would take a normal click from the card).
  const startDrag = (id: GridItem['id'], x: number, y: number, el: HTMLElement, pointer: number) => {
    try {
      el.setPointerCapture(pointer)
    } catch {
      /* the pointer is gone */
    }
    dragging.current = { id, x, y, el }
    setDragId(id)
  }
  const down = (e: React.PointerEvent, id: GridItem['id']) => {
    if (e.button !== 0) return
    const t = e.target as HTMLElement
    const inner = t.closest('button, input, a, textarea')
    const el = e.currentTarget as HTMLElement
    // Small controls inside a card (play, a checkbox, −, Wide) keep their own click.
    if (inner && inner !== el.firstElementChild && el.contains(inner) && !inner.classList.contains('tb-card')) return
    if (editing) return startDrag(id, e.clientX, e.clientY, el, e.pointerId)
    press.current = { id, x: e.clientX, y: e.clientY, el, held: false, pointer: e.pointerId }
    hold.current = setTimeout(() => {
      if (!press.current) return
      press.current.held = true
      // From now on the card keeps the pointer (the menu's backdrop would take it): moving on drags this card.
      try {
        press.current.el.setPointerCapture(press.current.pointer)
      } catch {
        /* the pointer is gone */
      }
      swallowClick.current = true
      setMenu({ id, x: press.current.x, y: press.current.y })
    }, 420)
  }
  const move = (e: React.PointerEvent) => {
    const p = press.current
    if (p) {
      const far = Math.hypot(e.clientX - p.x, e.clientY - p.y) > 6
      if (far && !p.held) {
        // Moved before the hold: a normal press (or a scroll), not a hold.
        if (hold.current) clearTimeout(hold.current)
        hold.current = null
        press.current = null
      } else if (far && p.held) {
        // Held, then moved: drag it now.
        setMenu(null)
        setEditing(true)
        startDrag(p.id, p.x, p.y, p.el, p.pointer)
        press.current = null
      }
    }
    const g = dragging.current
    if (!g) return
    g.el.style.transform = `translate(${e.clientX - g.x}px, ${e.clientY - g.y}px) scale(1.03)`
  }
  // Cancelled (focus lost, a system gesture): the card goes back where it was, never to whatever spot 0,0 is nearest.
  const cancel = () => {
    if (hold.current) clearTimeout(hold.current)
    hold.current = null
    press.current = null
    const g = dragging.current
    dragging.current = null
    setDragId(null)
    if (g) g.el.style.transform = ''
  }
  // Put away (the panel only hides): editing, menus, the gallery and a half-done drag don't wait for the next opening.
  useEffect(() => {
    const f = () => {
      cancel()
      setEditing(false)
      setMenu(null)
      setGallery(false)
      setEditingWidget(null)
    }
    window.addEventListener('home:folded', f)
    return () => window.removeEventListener('home:folded', f)
  }, [])
  const up = (e: React.PointerEvent) => {
    if (hold.current) clearTimeout(hold.current)
    hold.current = null
    // A hold swallows the click it ends with; if no click comes, the next real one isn't swallowed by mistake.
    if (press.current?.held) setTimeout(() => (swallowClick.current = false), 60)
    press.current = null
    const g = dragging.current
    dragging.current = null
    setDragId(null)
    if (!g || !grid) return
    g.el.style.transform = ''
    const cells = [...(gridRef.current?.querySelectorAll<HTMLElement>('.hg-cell') ?? [])]
    const centres = cells.map((c) => {
      const r = c.getBoundingClientRect()
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
    })
    const to = nearestCard(centres, { x: e.clientX, y: e.clientY })
    const from = grid.findIndex((x) => x.id === g.id)
    if (to !== from) save(moveWidget(grid, g.id, to))
  }

  const card = (id: HomeWidget, span: 1 | 2): ReactNode => {
    switch (id) {
      case 'music':
        return <MusicCard s={s} span={span} />
      case 'ai':
        return (
          <div className="tb-card tb-ai-card" data-card="ai">
            {/* Watson's beam: an AI is working for you right now. */}
            {first && <Beam kind="working" radius={14} strength={0.6} />}
            <div className="tb-cap">AI work{ai.length > 1 ? <span className="tb-cap-n">{ai.length}</span> : null}</div>
            {first ? (
              <>
                <div className="tb-card-main">
                  <div className="tb-who">
                    <AgentMark name={first.mark} size={18} />
                    <span>{first.agent}</span>
                  </div>
                  <div className="tb-task">{first.task}</div>
                </div>
                <div className="tb-foot">
                  <span className="tb-step">{first.steps[first.steps.length - 1] ?? 'Working'}</span>
                  {first.startedAt ? <span className="tb-time">{elapsed(now - first.startedAt)}</span> : null}
                </div>
              </>
            ) : (
              // Nothing running: what your AIs finished lately, then one suggestion that fits now.
              <div className="tb-card-main tb-ai-recent">
                {done.length ? (
                  <ul className="tb-done-list">
                    {done.slice(0, span === 2 ? 3 : 3).map((x) => (
                      <li key={x.key} title={x.line ? `${x.task}\n${x.line}` : x.task} onClick={() => open('handoffs')}>
                        <AgentMark name={x.mark} size={14} />
                        <span className="tb-done-task">{x.task}</span>
                        <span className="tb-time">{agoShort(x.at, now)}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="tb-quiet">Nothing handed off yet</div>
                )}
              </div>
            )}
          </div>
        )
      case 'weather':
        return weather && weather !== 'none' ? (
          // Like the Mac's own weather widget: the sky's colour, the place, a big temperature, the sky and today's range.
          <div className="tb-card tb-weather" data-card="weather" data-sky={skyOf(weather.now.code)} data-day={weather.now.isDay ? 'day' : 'night'}>
            <div className="tb-wx-place">{weather.place}</div>
            <div className="tb-temp">{Math.round(weather.now.temp)}°</div>
            <div className="tb-wx-foot">
              <WeatherIcon code={weather.now.code} isDay={weather.now.isDay} size={16} />
              <span className="tb-wx-sky">{skyLabel(weather.now.code, weather.now.isDay)}</span>
              <span className="tb-wx-range" aria-label={`High ${Math.round(weather.today.high)}°, low ${Math.round(weather.today.low)}°`}>
                H:{Math.round(weather.today.high)}° L:{Math.round(weather.today.low)}°
              </span>
            </div>
          </div>
        ) : (
          <div className="tb-card tb-weather" data-card="weather">
            <div className="tb-cap">Weather</div>
            <div className="tb-card-main tb-quiet">{weather === 'none' ? 'Weather isn’t available' : ' '}</div>
          </div>
        )
      case 'clock': {
        // The day, like the Calendar app's icon: the weekday in red, a big date, the time, and what's next today.
        const ne = s.glance.nextEvent && s.glance.nextEvent.start > now ? s.glance.nextEvent : null
        return (
          <button className="tb-card hg-card hg-day" data-card="clock" onClick={() => open('calendar')}>
            <div className="hg-day-top">
              <span className="hg-day-name">{d.toLocaleDateString(undefined, { weekday: 'long' })}</span>
              <span className="hg-day-time">{d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</span>
            </div>
            <div className="hg-day-num">{d.getDate()}</div>
            <div className="hg-day-next">
              {ne ? (
                <>
                  <i aria-hidden />
                  <span>{ne.title}</span>
                  <b>{clockTime(ne.start)}</b>
                </>
              ) : (
                <span className="tb-quiet">{d.toLocaleDateString(undefined, { month: 'long' })} · nothing else today</span>
              )}
            </div>
          </button>
        )
      }
      case 'agenda': {
        const next = (events ?? []).filter((e) => e.end > now).sort((a, b) => a.start - b.start).slice(0, span === 2 ? 3 : 2)
        return (
          <button className="tb-card hg-card" data-card="agenda" onClick={() => open('calendar')}>
            <div className="tb-cap">Up next</div>
            {next.length ? (
              <ul className="hg-rows">
                {next.map((e) => (
                  <li key={`${e.id ?? e.title}-${e.start}`}>
                    <i style={{ background: e.color || 'var(--accent)' }} aria-hidden />
                    <span className="hg-row-main">{e.title || 'Event'}</span>
                    <span className="tb-time">{e.allDay ? 'All day' : new Date(e.start).toDateString() === d.toDateString() ? clockTime(e.start) : `Tmrw ${clockTime(e.start)}`}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="tb-card-main tb-quiet">{events ? 'Nothing coming up' : ' '}</div>
            )}
          </button>
        )
      }
      case 'reminders': {
        const end = new Date(now)
        end.setHours(23, 59, 59, 999)
        const list = [...(rems ?? [])].sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity)).slice(0, span === 2 ? 4 : 3)
        const due = (rems ?? []).filter((r) => r.due && r.due <= end.getTime()).length
        return (
          <div className="tb-card hg-card" data-card="reminders">
            <button className="tb-cap hg-cap-btn" onClick={() => open('reminders')}>
              Reminders{due ? <span className="tb-cap-n">{due}</span> : null}
            </button>
            {list.length ? (
              <ul className="hg-rows">
                {list.map((r) => (
                  <li key={r.id}>
                    <button
                      className="hg-check"
                      style={{ color: r.color || undefined }}
                      aria-label={`Done: ${r.title}`}
                      title="Mark done"
                      onClick={() => {
                        // Gone at once; back (with the reason) if it didn't go through.
                        setRems((x) => x?.filter((y) => y.id !== r.id) ?? x)
                        void window.watson
                          .completeReminder(r.title, r.id)
                          .catch(() => ({ ok: false, error: 'Couldn’t check it off.' }))
                          .then((res) => {
                            if (!res.ok) setRemError(res.error ?? 'Couldn’t check it off.')
                            loadRems()
                          })
                      }}
                    />
                    <span className="hg-row-main">{r.title}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="tb-card-main tb-quiet">{remError || (rems ? 'All done' : ' ')}</div>
            )}
          </div>
        )
      }
      case 'focus': {
        const t = s.timers.find((x) => x.kind === 'timer' && x.endsAt > now)
        return (
          <div className="tb-card hg-card hg-focus" data-card="focus" data-on={t ? 'yes' : 'no'}>
            <div className="tb-cap">{t ? (t.label ? t.label : 'Timer') : 'Focus'}</div>
            {t ? (
              <>
                <div className="tb-card-main">
                  <div className="tb-clock-time">{countdownText(t.endsAt - now)}</div>
                </div>
                <div className="hg-actions">
                  <button className="tb-btn wide small" onClick={() => window.watson.cancelTimer(t.id)}>
                    Stop
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="tb-card-main hg-focus-ring" aria-hidden>
                  <span />
                </div>
                <div className="hg-actions">
                  <button className="tb-btn wide small main" onClick={() => window.watson.toolbox.startTimer(25)}>
                    25 min
                  </button>
                  <button className="tb-btn wide small" onClick={() => window.watson.toolbox.startTimer(5)}>
                    5
                  </button>
                </div>
              </>
            )}
          </div>
        )
      }
      case 'shelf': {
        const files = s.shelf ?? []
        return (
          <button className="tb-card hg-card" data-card="shelf" onClick={() => open('shelf')}>
            <div className="tb-cap">Shelf{files.length ? <span className="tb-cap-n">{files.length}</span> : null}</div>
            {files.length ? (
              <ul className="hg-rows">
                {files.slice(0, span === 2 ? 3 : 2).map((f) => (
                  <li key={f.path}>
                    <KindBadge kind={f.kind} />
                    <span className="hg-row-main">{f.name}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="tb-card-main tb-quiet">Drop files on the notch to keep them here</div>
            )}
          </button>
        )
      }
      case 'clipboard': {
        const c = clips?.[0]
        return (
          <button className="tb-card hg-card" data-card="clipboard" onClick={() => open('clipboard')}>
            <div className="tb-cap">Clipboard</div>
            <div className={`tb-card-main hg-clip${c ? '' : ' tb-quiet'}`}>{c ? c.text : 'Nothing copied yet'}</div>
            {c && <div className="tb-foot"><span className="tb-time">{c.app ? `${c.app} · ` : ''}{agoShort(c.at, now)}</span></div>}
          </button>
        )
      }
      case 'news': {
        const [top, ...more] = news ?? []
        return (
          <div className="tb-card hg-card hg-news" data-card="news">
            <div className="hg-news-head">
              <span className="hg-news-mark" aria-hidden>
                N
              </span>
              News
            </div>
            {top ? (
              <>
                <button className="hg-news-top" onClick={() => window.watson.openExternal(top.url)} title={top.title}>
                  {top.title}
                </button>
                {span === 2 && more.length > 0 && (
                  <ul className="hg-news-more">
                    {more.slice(0, 2).map((h) => (
                      <li key={h.url}>
                        <button onClick={() => window.watson.openExternal(h.url)} title={h.title}>
                          {h.title}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="hg-news-src">
                  {top.source} · {agoShort(top.at, now)}
                </div>
              </>
            ) : (
              <div className="tb-card-main hg-news-quiet">{news ? 'No headlines right now' : ' '}</div>
            )}
          </div>
        )
      }
      case 'alerts': {
        const list = (alerts ?? []).slice(0, span === 2 ? 3 : 2)
        return (
          <button className="tb-card hg-card" data-card="alerts" onClick={() => open('alerts')}>
            <div className="tb-cap">Notifications</div>
            {list.length ? (
              <ul className="hg-rows">
                {list.map((a) => (
                  <li key={a.key}>
                    <AgentMark name={`src:${a.source}|${a.label}`} size={14} />
                    <span className="hg-row-main">
                      <b>{a.from || a.label}</b> {a.text}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="tb-card-main tb-quiet">{alerts ? 'Nothing new' : ' '}</div>
            )}
          </button>
        )
      }
    }
  }

  // Watson's own widgets, first in the gallery (its group "Watson"): each with Add (a square) and Add wide.
  const watsonExtras: GalleryExtra[] = grid
    ? (Object.keys(HOME_WIDGETS) as HomeWidget[]).map((id) => ({
        id: `hw:${id}`,
        name: HOME_WIDGETS[id].name,
        group: 'Watson',
        icon: <span className={`hw-icon hw-${id}`}>{WIDGET_GLYPH[id]}</span>,
        render: () => {
          const on = grid.some((g) => g.id === id)
          const free = GRID_UNITS - unitsOf(grid)
          const wide = (HOME_WIDGETS[id].spans as readonly number[]).includes(2)
          const add = (span: 1 | 2) => {
            save(addWidget(grid, id, span))
            setGallery(false)
          }
          const canAdd = !on && free >= 1
          // The real widget, live, in each size it comes in: a click on one adds it in that size.
          const preview = (span: 1 | 2) => (
            <button
              className={`hw-prev span-${span}`}
              disabled={!canAdd || (span === 2 && free < 2)}
              onClick={() => add(span)}
              aria-label={`Add ${HOME_WIDGETS[id].name}${span === 2 ? ' wide' : ''}`}
              title={canAdd ? (span === 2 ? 'Add wide' : 'Add') : undefined}
            >
              <span className="hw-prev-card" aria-hidden>
                {card(id, span)}
              </span>
              <span className="hw-prev-size">{span === 2 ? 'Wide' : 'Square'}</span>
            </button>
          )
          return (
            <div className="hw-pane">
              <header className="hw-head">
                <span className={`hw-icon hw-${id}`}>{WIDGET_GLYPH[id]}</span>
                <span>
                  <h3>{HOME_WIDGETS[id].name}</h3>
                  <p>{WIDGET_ABOUT[id]}</p>
                </span>
              </header>
              <div className="hw-previews">
                {preview(1)}
                {wide && preview(2)}
              </div>
              {on ? (
                <span className="hw-note">Already on Today</span>
              ) : free < 1 ? (
                <span className="hw-note">Today is full: remove a widget first</span>
              ) : (
                <div className="hw-actions">
                  <button className="btn primary" onClick={() => add(1)}>
                    Add
                  </button>
                  {wide && free >= 2 && (
                    <button className="btn" onClick={() => add(2)}>
                      Add wide
                    </button>
                  )}
                </div>
              )}
            </div>
          )
        },
      }))
    : []
  // The panel frames the widgets: one row of them = a shorter panel (Home listens).
  const rowsNow = grid ? gridRows(unitsOf(grid), editing && GRID_UNITS - unitsOf(grid) > 0) : 2
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('today:rows', { detail: rowsNow }))
  }, [rowsNow])
  useEffect(() => () => void window.dispatchEvent(new CustomEvent('today:rows', { detail: 2 })), [])
  if (!grid) return <div className="hg" />
  const free = GRID_UNITS - unitsOf(grid)
  const rows = gridRows(unitsOf(grid), editing && free > 0)
  const layoutKey = grid.map((g) => `${g.id}:${g.span}`).join(',')
  return (
    <div className={`hg${editing ? ' editing' : ''}`}>
      <div className="hg-grid" ref={gridRef} style={{ "--rows": rows } as React.CSSProperties}>
        {grid.map((g) => (
          <motion.div
            layout
            key={g.id}
            data-id={g.id}
            className={`hg-cell span-${g.span}${dragId === g.id ? ' dragging' : ''}`}
            // Only a change to the grid itself (an order, a size, one added or taken away) glides the cards; anything else
            // (new data, the panel opening) never animates them.
            layoutDependency={layoutKey}
            transition={{ type: 'spring', visualDuration: 0.32, bounce: 0.12 }}
            onPointerDown={(e) => down(e, g.id)}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={cancel}
            onContextMenu={(e) => {
              e.preventDefault()
              setMenu({ id: g.id, x: e.clientX, y: e.clientY })
            }}
            onClickCapture={(e) => {
              if (!swallowClick.current) return
              swallowClick.current = false
              e.preventDefault()
              e.stopPropagation()
            }}
          >
            {isGallery(g) ? <WidgetCard c={{ id: g.id, kind: 'widget', size: g.span === 2 ? 'half' : 'quarter', tile: g.span === 2 ? 'medium' : 'small', widget: g.widget }} editing={editing} /> : card(g.id as HomeWidget, g.span)}
            {editing && (
              <>
                <button className="hg-remove" aria-label={`Remove ${isGallery(g) ? g.widget.kind : HOME_WIDGETS[g.id as HomeWidget].name}`} title="Remove" onClick={() => save(removeWidget(grid, g.id))}>
                  <Minus size={10} />
                </button>
                {canWiden(grid, g.id) && (
                  <button className="hg-size" onClick={() => save(resizeWidget(grid, g.id))} title={g.span === 2 ? 'Make it a square' : 'Make it wide'}>
                    {g.span === 2 ? 'Square' : 'Wide'}
                  </button>
                )}
              </>
            )}
          </motion.div>
        ))}
        {editing && free > 0 && (
          <button className="hg-add" onClick={() => setGallery(true)}>
            <Plus size={14} />
            <span>Add widget</span>
          </button>
        )}
      </div>
      {menu &&
        (() => {
          const g = grid.find((x) => x.id === menu.id)
          if (!g) return null
          const rect = gridRef.current?.getBoundingClientRect()
          const left = Math.min(Math.max(8, menu.x - (rect?.left ?? 0)), (rect?.width ?? 400) - 196)
          const top = Math.min(Math.max(8, menu.y - (rect?.top ?? 0)), (rect?.height ?? 300) - 150)
          const items: { label: string; act: () => void; danger?: boolean }[] = [
            ...(isGallery(g) ? [{ label: 'Change…', act: () => setEditingWidget(g.id) }] : []),
            ...(canWiden(grid, g.id) ? [{ label: g.span === 2 ? 'Make it a square' : 'Make it wide', act: () => save(resizeWidget(grid, g.id)) }] : []),
            { label: 'Move and edit widgets', act: () => setEditing(true) },
            { label: 'Add a widget…', act: () => (setEditing(true), setGallery(true)) },
            { label: 'Remove', act: () => save(removeWidget(grid, g.id)), danger: true },
          ]
          return (
            <>
              <div className="hg-menu-back" onPointerDown={() => setMenu(null)} />
              <div className="hg-menu" role="menu" style={{ left, top }}>
                <div className="hg-menu-title">{isGallery(g) ? g.widget.kind : HOME_WIDGETS[g.id as HomeWidget].name}</div>
                {items.map((it) => (
                  <button
                    key={it.label}
                    role="menuitem"
                    className={it.danger ? 'danger' : ''}
                    onClick={() => {
                      setMenu(null)
                      it.act()
                    }}
                  >
                    {it.label}
                  </button>
                ))}
              </div>
            </>
          )
        })()}
      {editingWidget &&
        (() => {
          const g = grid.find((x) => x.id === editingWidget)
          if (!g || !isGallery(g)) return null
          return (
            <WidgetGallery
              looks
              label="Change widget"
              edit={{ id: g.id, kind: g.widget.kind as GalleryPick['kind'], params: g.widget.params, size: g.span === 2 ? 'medium' : 'small' }}
              onAdd={() => setEditingWidget(null)}
              onSave={(_id, params, size) => {
                save(grid.map((x) => (x.id === g.id ? { ...x, span: size === 'small' || unitsOf(grid) - x.span + 2 > GRID_UNITS ? 1 : 2, widget: { kind: g.widget.kind, params } } : x)))
                setEditingWidget(null)
              }}
              onClose={() => setEditingWidget(null)}
            />
          )
        })()}
      {gallery && (
        <WidgetGallery
          looks
          extras={watsonExtras}
          hideKinds={['weather', 'nowPlaying', 'reminders']}
          start={`hw:${(addable(grid)[0] ?? 'news') as string}`}
          label="Add to Today"
          onAdd={(pick) => {
            save(addGalleryWidget(grid, { kind: pick.kind, params: pick.params }, pick.size === 'small' ? 1 : 2, `w:${Date.now().toString(36)}`))
            setGallery(false)
          }}
          onSave={() => setGallery(false)}
          onClose={() => setGallery(false)}
        />
      )}
    </div>
  )
}

/** Each of Watson's widgets' little picture in the gallery. */
const WIDGET_GLYPH: Record<HomeWidget, ReactNode> = {
  music: <MusicNote size={14} />,
  ai: <Sparkle size={14} />,
  weather: <WeatherIcon code={2} isDay size={15} />,
  clock: <Clock size={14} />,
  agenda: <CalendarIcon size={14} />,
  reminders: <Checklist size={14} />,
  focus: <Hourglass size={14} />,
  shelf: <ShelfTray size={14} />,
  clipboard: <Clipboard size={14} />,
  alerts: <Bell size={14} />,
  news: <b>N</b>,
}

/** One line under each widget's name in the gallery. */
const WIDGET_ABOUT: Record<HomeWidget, string> = {
  music: 'What’s playing, with controls',
  ai: 'What your AIs are doing or just did',
  weather: 'Here, now, and today’s high and low',
  clock: 'The time and the date',
  agenda: 'Your next events',
  reminders: 'What’s due, to tick off',
  focus: 'A 25-minute focus timer in one tap',
  shelf: 'Files you kept on the shelf',
  clipboard: 'The last thing you copied',
  alerts: 'The latest notifications',
  news: 'Top headlines, a tap opens the story',
}

const clockTime = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
/** "24:59" / "1:02:03" for a running timer. */
function countdownText(ms: number): string {
  const t = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(t / 3600)
  const m = Math.floor((t % 3600) / 60)
  const sec = String(t % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

// ---------- AI work ----------

function Empty({ children }: { children: ReactNode }) {
  return <div className="tb-empty">{children}</div>
}

function Chips<T extends string>({ items, value, onPick }: { items: { id: T; label: string; count: number }[]; value: T; onPick: (id: T) => void }) {
  return (
    <div className="tb-chips">
      {items.map((c) => (
        <button key={c.id} className={c.id === value ? 'tb-chip on' : 'tb-chip'} onClick={() => onPick(c.id)} aria-pressed={c.id === value}>
          <span className="tb-chip-label">{c.label}</span>
          <span className="tb-chip-n">{c.count}</span>
        </button>
      ))}
    </div>
  )
}

// ---------- Home: four cards ----------

/**
 * The Notifications page: on the left, what was done for you lately (Watson's own answers and what your AIs finished),
 * each with a way back to it; on the right, the notifications Watson saw (chips per app, a click opens one).
 */
function AlertsTab({ list, s }: { list: ToolboxAlert[] | null; s: UIState }) {
  const [source, setSource] = useState('all')
  const [turns, setTurns] = useState<HistoryTurn[]>([])
  const [jobs, setJobs] = useState<HistoryData['jobs']>([])
  useEffect(() => {
    const load = (h: HistoryData) => {
      setTurns(h.turns)
      setJobs(h.jobs)
    }
    void window.watson.getHistory().then(load)
    return window.watson.onHistory(load)
  }, [])
  const now = useNow(true, 30_000)
  if (!list) return <Empty> </Empty>
  const chips = alertChips(list)
  const shown = filterAlerts(list, chips.some((c) => c.id === source) ? source : 'all')
  const open = (tab: string) => window.dispatchEvent(new CustomEvent('watson:open-tab', { detail: tab }))
  // Done for you: the AIs' finished work and Watson's own answers, newest first (a day back, 8 at most).
  const merged = new Map(jobs.map((j) => [j.jobId, j]))
  for (const j of s.jobs) merged.set(j.jobId, { ...merged.get(j.jobId), ...j } as HistoryData['jobs'][number])
  const ais = recentAi([...merged.values()], s.coding?.sessions ?? [], 8).map((x) => ({ key: x.key, at: x.at, kind: 'ai' as const, x }))
  const said = turns
    .filter((t) => t.you && t.watson && !t.watson.startsWith('⚠︎') && now - t.at < 24 * 3600_000)
    .slice(-8)
    .map((t) => ({ key: `turn-${t.id}`, at: t.at, kind: 'watson' as const, t }))
  const done = [...ais, ...said].filter((d) => now - d.at < 24 * 3600_000).sort((a, b) => b.at - a.at).slice(0, 8)
  return (
    <div className="tb-activity">
      <section className="tb-card tb-act-card" aria-label="Done for you">
        <header className="tb-act-head">
          <b>Done for you</b>
          <span className="tb-sub">today</span>
        </header>
        {done.length ? (
          <div className="tb-scroll tb-rows">
            {done.map((d) =>
              d.kind === 'ai' ? (
                <button key={d.key} className="tb-row tb-done-row" onClick={() => open('handoffs')} title={d.x.line ? `${d.x.task}\n${d.x.line}` : d.x.task}>
                  <AgentMark name={d.x.mark} size={22} />
                  <span className="tb-row-text">
                    <span className="tb-line">
                      {d.x.agent} · {d.x.ok ? 'done' : 'didn’t finish'} · {agoShort(d.at, now)}
                    </span>
                    <span className="tb-row-main">{d.x.task}</span>
                  </span>
                  <span className="tb-row-go" aria-hidden>
                    <Chevron size={10} />
                  </span>
                </button>
              ) : (
                <button key={d.key} className="tb-row tb-done-row" onClick={() => open('chat')} title={d.t.watson}>
                  <span className="tb-watson-mark" aria-hidden />
                  <span className="tb-row-text">
                    <span className="tb-line">Watson · {agoShort(d.at, now)}</span>
                    <span className="tb-row-main">{d.t.title || d.t.you}</span>
                  </span>
                  <span className="tb-row-go" aria-hidden>
                    <Chevron size={10} />
                  </span>
                </button>
              ),
            )}
          </div>
        ) : (
          <Empty>What Watson and your AIs finish shows here</Empty>
        )}
      </section>
      <section className="tb-card tb-act-card" aria-label="Notifications">
        <header className="tb-act-head">
          <b>Notifications</b>
          <span className="tb-big-n tb-act-n">{list.length}</span>
        </header>
        {list.length ? (
          <>
            <Chips items={chips} value={source} onPick={setSource} />
            <div className="tb-scroll tb-rows">
              {shown.map((a) => (
                <div key={a.key} className={`tb-row tb-alert${a.reminder ? ' rem' : ''}`}>
                  <button className="tb-alert-open" onClick={() => window.watson.openAlert(a.key)} title={a.reminder ? 'Open Reminders' : 'Open'}>
                    <AgentMark name={`src:${a.source}|${a.label}`} size={22} />
                    <span className="tb-row-text">
                      <span className="tb-line">
                        {a.reminder ? 'Reminder' : a.label}
                        {!a.reminder && a.from ? ` · ${a.from}` : ''} · {agoShort(a.at, now)}
                      </span>
                      <span className="tb-row-main">{a.reminder ? a.from : readable(a.text) || ' '}</span>
                      {a.reminder && <span className="tb-row-sub">{a.text}</span>}
                    </span>
                  </button>
                  <span className="tb-alert-acts">
                    {a.reminder && (
                      <button className="tb-btn small tb-alert-done" onClick={() => void window.watson.alertDone(a.key)} aria-label={`Mark “${a.from}” done`} title="Mark done">
                        <Check size={11} />
                      </button>
                    )}
                    <button className="tb-btn small tb-alert-x" onClick={() => window.watson.dismissAlert(a.key)} aria-label="Dismiss" title="Dismiss">
                      <Close size={9} />
                    </button>
                  </span>
                </div>
              ))}
            </div>
          </>
        ) : (
          <Empty>No notifications</Empty>
        )}
      </section>
    </div>
  )
}

// ---------- Clipboard ----------

function ClipsTab({ data }: { data: { on: boolean; clips: ToolboxClip[] } | null }) {
  const [filter, setFilter] = useState<ClipFilter>('all')
  const [picked, setPicked] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  // A copy that didn't go through (the clip aged out, or the clipboard refused): an × for a moment, never silence.
  const [failed, setFailed] = useState<string | null>(null)
  const now = Date.now()
  if (!data) return <Empty> </Empty>
  if (!data.on) return <Empty>Clipboard history is off (Settings → On the pill → Remember what I copy)</Empty>
  if (!data.clips.length) return <Empty>Nothing copied yet</Empty>
  const counts = clipCounts(data.clips)
  const shown = filterClips(data.clips, filter)
  const sel = data.clips.find((c) => c.id === picked) ?? shown[0] ?? data.clips[0]
  const selUrl = clipUrl(sel.text)
  const copy = (c: ToolboxClip) =>
    void window.watson.toolbox
      .copyClip(c.id)
      .catch(() => false)
      .then((ok) => {
        const set = ok ? setCopied : setFailed
        set(c.id)
        setTimeout(() => set((x) => (x === c.id ? null : x)), 1600)
      })
  return (
    <div className="tb-split">
      <div className="tb-card tb-summary tb-clip-sel">
        <div className="tb-cap">{selUrl ? <LinkIcon size={11} /> : <TextLines size={11} />}{selUrl ? 'Link' : 'Text'}</div>
        <div className={selUrl ? 'tb-clip-preview link' : 'tb-clip-preview'}>{sel.text}</div>
        <div className="tb-foot">
          <span className="tb-step">
            {sel.app ? `${sel.app} · ` : ''}
            {agoShort(sel.at, now)}
          </span>
          <span className="tb-actions">
            {selUrl && (
              <button className="tb-btn" onClick={() => window.watson.openExternal(selUrl)} aria-label="Open the link" title="Open the link">
                <ArrowOut size={12} />
              </button>
            )}
            <button
              className={copied === sel.id ? 'tb-btn on' : failed === sel.id ? 'tb-btn failed' : 'tb-btn'}
              onClick={() => copy(sel)}
              aria-label={failed === sel.id ? 'Couldn’t copy that one' : 'Copy again'}
              title={failed === sel.id ? 'Couldn’t copy that one: it may have expired' : 'Copy again'}
            >
              {copied === sel.id ? <Check size={12} /> : failed === sel.id ? <Close size={10} /> : <Clipboard size={12} />}
            </button>
          </span>
        </div>
      </div>
      <div className="tb-side">
        <Chips
          items={[
            { id: 'all' as ClipFilter, label: 'All', count: counts.all },
            { id: 'text' as ClipFilter, label: 'Text', count: counts.text },
            { id: 'link' as ClipFilter, label: 'Links', count: counts.link },
          ]}
          value={filter}
          onPick={setFilter}
        />
        <div className="tb-scroll tb-grid two">
          {shown.length ? (
            shown.map((c) => {
              const link = clipKind(c.text) === 'link'
              return (
                <button key={c.id} className={c.id === sel.id ? 'tb-tile tb-clip on' : 'tb-tile tb-clip'} onClick={() => setPicked(c.id)} onDoubleClick={() => copy(c)} title="Double-click to copy">
                  <span className="tb-tile-icon">{link ? <LinkIcon size={13} /> : <TextLines size={13} />}</span>
                  <span className="tb-row-text">
                    <span className="tb-row-main">{clipTitle(c.text) || ' '}</span>
                    <span className="tb-line">
                      {link ? 'Link' : 'Text'}
                      {c.app ? ` · ${c.app}` : ''}
                    </span>
                  </span>
                </button>
              )
            })
          ) : (
            <Empty>{filter === 'link' ? 'No links copied' : 'No text copied'}</Empty>
          )}
        </div>
      </div>
    </div>
  )
}

// ---------- Shelf ----------

function ShelfTab({ s }: { s: UIState }) {
  const [filter, setFilter] = useState<FileFilter>('all')
  const files = s.shelf ?? []
  const [over, setOver] = useState(false)
  const [sure, setSure] = useState(false)
  useEffect(() => {
    if (!sure) return
    const t = setTimeout(() => setSure(false), 3000)
    return () => clearTimeout(t)
  }, [sure])
  // Files dropped right here (from Finder, a screenshot's thumbnail) join the shelf.
  const dropProps = {
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes('Files')) return
      e.preventDefault()
      e.stopPropagation()
      setOver(true)
    },
    onDragLeave: (e: DragEvent) => {
      if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null)) setOver(false)
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault()
      e.stopPropagation()
      setOver(false)
      const paths = Array.from(e.dataTransfer.files).map((f) => window.watson.files.pathFor(f)).filter(Boolean)
      if (paths.length) window.watson.shelfAdd(paths)
    },
  }
  if (!files.length)
    return (
      <div className={over ? 'tb-shelf-empty over' : 'tb-shelf-empty'} {...dropProps}>
        <span className="tb-shelf-ic">
          <ShelfTray size={22} />
        </span>
        <div className="tb-shelf-title">Drop files here</div>
        <button className="tb-btn wide" onClick={() => void window.watson.shelfPick()}>
          Add files…
        </button>
        <div className="tb-handy" aria-label="Keep handy">
          {KEEP_HANDY.map((d) => (
            <button key={d} className="tb-handy-chip" onClick={() => void window.watson.shelfPick(d)}>
              + {d}
            </button>
          ))}
        </div>
      </div>
    )
  const c = fileCounts(files)
  const shown = filterFiles(files, filter)
  return (
    <div className="tb-split">
      <div className="tb-card tb-summary">
        <div className="tb-big-n">{files.length}</div>
        <div className="tb-sub">{files.length === 1 ? 'file within reach' : 'files within reach'}</div>
        <div className="tb-line tb-shelf-line">{shelfLine(files)}</div>
        <div className="tb-foot">
          <button className="tb-btn wide" onClick={() => window.watson.shelfAsk()}>
            <Sparkle size={11} /> Ask Watson
          </button>
          <button className="tb-btn" onClick={() => void window.watson.shelfPick()} title="Add files" aria-label="Add files">
            +
          </button>
        </div>
        <button
          className={sure ? 'tb-btn quiet tb-shelf-clear sure' : 'tb-btn quiet tb-shelf-clear'}
          onClick={() => {
            // Two steps: the first click asks (it names how many), a second within 3 s clears.
            if (!sure) return setSure(true)
            setSure(false)
            window.watson.shelfClear()
          }}
          onBlur={() => setSure(false)}
        >
          {sure ? `Clear all ${files.length}?` : 'Clear'}
        </button>
      </div>
      <div className={over ? 'tb-side over' : 'tb-side'} {...dropProps}>
        <Chips
          items={[
            { id: 'all' as FileFilter, label: 'All', count: c.all },
            { id: 'image' as FileFilter, label: 'Images', count: c.image },
            { id: 'document' as FileFilter, label: 'Documents', count: c.document },
          ]}
          value={filter}
          onPick={setFilter}
        />
        <div className="tb-scroll tb-grid files">
          {shown.length ? (
            shown.map((f) => (
              <div
                key={f.path}
                className="tb-file"
                draggable
                title={`${f.name} (drag it out)`}
                onDragStart={(e) => {
                  e.preventDefault()
                  window.watson.shelfDrag(f.path)
                }}
              >
                <span className="tb-file-thumb">{f.thumb ? <img src={f.thumb} alt="" draggable={false} /> : <KindBadge kind={f.kind} large />}</span>
                <span className="tb-file-name">{f.name}</span>
                <button className="tb-file-x" onClick={() => window.watson.shelfRemove(f.path)} aria-label={`Remove ${f.name}`} title="Remove from the shelf">
                  <Close size={7} />
                </button>
                <span className="tb-line">
                  {KIND_WORD[f.kind]}
                  {f.size > 0 ? ` · ${sizeLabel(f.size)}` : ''}
                </span>
              </div>
            ))
          ) : (
            <Empty>{filter === 'image' ? 'No images on the shelf' : 'No documents on the shelf'}</Empty>
          )}
        </div>
      </div>
    </div>
  )
}

// ---------- Reminders ----------

function dueWord(due: number | undefined, now: number): string {
  if (!due) return ''
  const d = new Date(due)
  const today = new Date(now)
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  if (d.toDateString() === today.toDateString()) return due < now ? `Overdue · ${time}` : `Today · ${time}`
  const tomorrow = new Date(now + 86_400_000)
  if (d.toDateString() === tomorrow.toDateString()) return `Tomorrow · ${time}`
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
}

function RemindersTab({ data, reload }: { data: { items: Reminder[]; note?: string } | null; reload: () => void }) {
  const [done, setDone] = useState<Set<string>>(new Set())
  const [adding, setAdding] = useState(false)
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [added, setAdded] = useState<string[]>([])
  const now = Date.now()
  if (!data) return <Empty> </Empty>
  // What you just added stays on top (an undated reminder would sort to the bottom of a long list).
  const rank = (r: Reminder) => {
    const i = added.lastIndexOf(r.title)
    return i < 0 ? Infinity : added.length - i
  }
  const items = data.items.filter((r) => !done.has(r.id)).sort((a, b) => rank(a) - rank(b))
  const tick = (r: Reminder) => {
    setDone((d) => new Set(d).add(r.id))
    setError('')
    void window.watson
      .completeReminder(r.title, r.id)
      .catch(() => ({ ok: false, error: 'Couldn’t check it off.' }))
      .then((res) => {
      // It comes back with the reason, never silently.
      if (!res.ok) {
        setDone((d) => new Set([...d].filter((x) => x !== r.id)))
        setError(res.error ?? 'Couldn’t check it off.')
      }
      reload()
    })
  }
  const add = () => {
    const t = text.trim()
    if (!t || busy) return
    setBusy(true)
    setError('')
    void window.watson
      .addTodayReminder(t)
      .then((r) => {
        if (r.ok) {
          setText('')
          setAdded((a) => [...a, t])
          reload()
        } else setError(r.error ?? 'That reminder wasn’t added.')
      })
      .catch(() => setError('That reminder wasn’t added.'))
      .finally(() => setBusy(false))
  }
  // The summary beside the list: what's open, what's due today, what's late.
  const dayEnd = new Date(now)
  dayEnd.setHours(23, 59, 59, 999)
  const dayStart = new Date(now)
  dayStart.setHours(0, 0, 0, 0)
  const dueToday = items.filter((r) => r.due && r.due >= dayStart.getTime() && r.due <= dayEnd.getTime()).length
  const late = items.filter((r) => r.due && r.due < dayStart.getTime()).length
  return (
    <div className="tb-split tb-rem-split">
    <div className="tb-card tb-summary tb-rem-summary">
      <div className="tb-big-n">{items.length}</div>
      <div className="tb-sub">Open reminders</div>
      <div className="tb-rem-counts">
        <span>
          <b>{dueToday}</b> due today
        </span>
        <span className={late ? 'late' : ''}>
          <b>{late}</b> overdue
        </span>
      </div>
    </div>
    <div className="tb-reminders-tab">
      <div className="tb-add">
        {adding ? (
          <>
            <span className="tb-check ghost" aria-hidden />
            <input
              autoFocus
              className="tb-add-input"
              value={text}
              placeholder="New reminder"
              aria-label="New reminder"
              disabled={busy}
              onFocus={() => window.watson.focus()}
              onChange={(e) => {
                setText(e.target.value)
                setError('')
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) add()
                // Esc with words clears them first (they'd be lost with the toolbox); a second Esc closes the box.
                if (e.key === 'Escape') {
                  e.stopPropagation()
                  if (text) setText('')
                  else setAdding(false)
                }
              }}
            />
            {error && <span className="tb-add-error">{error}</span>}
            <button className="tb-btn wide small" onClick={add} disabled={!text.trim() || busy}>
              Add
            </button>
          </>
        ) : (
          <button className="tb-add-open" onClick={() => setAdding(true)}>
            <span className="tb-btn small" aria-hidden>
              +
            </span>
            New reminder
          </button>
        )}
      </div>
      {error && !adding && <span className="tb-add-error">{error}</span>}
      {!items.length ? (
        <Empty>{data.note ?? 'No open reminders'}</Empty>
      ) : (
        <div className="tb-scroll tb-rows tb-reminders">
          {items.slice(0, 40).map((r) => (
            <div key={r.id} className="tb-row tb-reminder">
              <button className="tb-check" style={{ color: r.color || undefined }} onClick={() => tick(r)} aria-label={`Done: ${r.title}`} title="Mark done" />
              <span className="tb-row-text">
                <span className="tb-row-main">{r.title}</span>
                <span className="tb-line">{[dueWord(r.due, now), r.list].filter(Boolean).join(' · ')}</span>
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
    </div>
  )
}

// ---------- Calendar: the month on the left, the picked day on the right ----------

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
const WEEK = ['S', 'M', 'T', 'W', 'T', 'F', 'S']

function CalendarTab({ changed = 0 }: { changed?: number }) {
  const today = new Date()
  const [month, setMonth] = useState({ y: today.getFullYear(), m: today.getMonth() })
  const [day, setDay] = useState(today.getDate())
  const [events, setEvents] = useState<CalEvent[] | null>(null)
  const [note, setNote] = useState<string | undefined>()
  const now = useNow(true, 30_000)
  useEffect(() => {
    let on = true
    setEvents(null)
    void window.watson.toolbox
      .month(month.y, month.m)
      .then((r) => {
        if (!on) return
        setEvents(r.events)
        setNote(r.note)
      })
      .catch(() => on && setEvents([]))
    return () => {
      on = false
    }
  }, [month.y, month.m, changed])
  const cells = monthCells(month.y, month.m)
  const busy = busyDays(events ?? [], month.y, month.m)
  const isThisMonth = month.y === today.getFullYear() && month.m === today.getMonth()
  const go = (delta: number) => {
    const d = new Date(month.y, month.m + delta, 1)
    setMonth({ y: d.getFullYear(), m: d.getMonth() })
    setDay(d.getFullYear() === today.getFullYear() && d.getMonth() === today.getMonth() ? today.getDate() : 1)
  }
  const goToday = () => {
    setMonth({ y: today.getFullYear(), m: today.getMonth() })
    setDay(today.getDate())
  }
  const d0 = new Date(month.y, month.m, day).getTime()
  const d1 = new Date(month.y, month.m, day + 1).getTime()
  const dayEvents = (events ?? []).filter((e) => e.start < d1 && e.end > d0).sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start - b.start)
  const picked = new Date(month.y, month.m, day)
  const pickedIsToday = dayKey(picked) === dayKey(today)
  const time = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  // The day's list opens on what's on now or next, not on the morning that's over.
  const listRef = useRef<HTMLDivElement>(null)
  const ready = events != null
  useEffect(() => {
    const list = listRef.current
    if (!list) return
    const next = list.querySelector<HTMLElement>('.tb-event:not(.over)')
    list.scrollTop = next ? Math.max(0, next.offsetTop - list.offsetTop - 2) : 0
  }, [ready, day, month.y, month.m])
  return (
    <div className="tb-cal">
      <div className="tb-month">
        <div className="tb-month-head">
          <span className="tb-month-name">{new Date(month.y, month.m, 1).toLocaleDateString(undefined, { month: 'long', year: isThisMonth || month.y === today.getFullYear() ? undefined : 'numeric' })}</span>
          <button className="tb-btn small" onClick={() => go(-1)} aria-label="Previous month" title="Previous month">
            <span className="tb-flip">
              <Chevron size={11} />
            </span>
          </button>
          <button className="tb-btn small" onClick={() => go(1)} aria-label="Next month" title="Next month">
            <Chevron size={11} />
          </button>
        </div>
        <div className="tb-days" role="grid" aria-label="Month">
          {WEEK.map((w, i) => (
            <span key={`w${i}`} className="tb-wd">
              {w}
            </span>
          ))}
          {cells.map((n, i) =>
            n == null ? (
              <span key={i} />
            ) : (
              <button
                key={i}
                className={['tb-day', n === day ? 'on' : '', isThisMonth && n === today.getDate() ? 'today' : '', busy.has(n) ? 'busy' : ''].filter(Boolean).join(' ')}
                onClick={() => setDay(n)}
                aria-pressed={n === day}
                aria-label={new Date(month.y, month.m, n).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }) + (busy.has(n) ? ', has events' : '')}
              >
                {n}
              </button>
            ),
          )}
        </div>
      </div>
      <div className="tb-agenda">
        <div className="tb-agenda-head">
          <span className="tb-agenda-day">{pickedIsToday ? 'Today' : picked.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}</span>
          {!pickedIsToday && (
            <button className="tb-btn wide small" onClick={goToday}>
              Today
            </button>
          )}
        </div>
        {events == null ? (
          <Empty> </Empty>
        ) : !dayEvents.length ? (
          <Empty>{note ?? 'Nothing planned'}</Empty>
        ) : (
          <div className="tb-scroll tb-rows" ref={listRef}>
            {dayEvents.map((e, i) => {
              const live = e.allDay ? null : joinWindow(e, now)
              const over = !e.allDay && e.end <= now
              return (
                <div key={`${e.id ?? e.title}-${e.start}-${i}`} className={['tb-row', 'tb-event', over ? 'over' : '', live === 'live' ? 'live' : ''].filter(Boolean).join(' ')}>
                  <span className="tb-ev-bar" style={{ background: e.color || undefined }} />
                  <span className="tb-row-text">
                    <span className="tb-row-main">{e.title || 'Event'}</span>
                    <span className="tb-line">
                      {live === 'live' ? <span className="tb-live">Live</span> : e.allDay ? 'All day' : `${time(e.start)} – ${time(e.end)}`}
                      {e.join ? ` · ${e.join.name}` : e.location ? ` · ${readable(e.location)}` : e.calendar ? ` · ${e.calendar}` : ''}
                    </span>
                  </span>
                  {e.join && live && (
                    <button className="tb-btn wide join" onClick={() => window.watson.openExternal(e.join!.url)} title={`Join on ${e.join.name}`}>
                      Join
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

// ---------- Timer ----------

function TimerTab({ s }: { s: UIState }) {
  const now = useNow(s.timers.length > 0, 1000)
  const [mins, setMins] = useState(lastMinutes)
  const pick = (m: number) => {
    lastMinutes = Math.max(1, Math.min(180, m))
    setMins(lastMinutes)
  }
  // A double click never starts the same timer twice.
  const lastStart = useRef(0)
  const start = (m: number) => {
    if (Date.now() - lastStart.current < 1000) return
    lastStart.current = Date.now()
    window.watson.toolbox.startTimer(m)
  }
  const left = (end: number) => {
    const sec = Math.max(0, Math.ceil((end - now) / 1000))
    const h = Math.floor(sec / 3600)
    const m = Math.floor((sec % 3600) / 60)
    return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}` : `${m}:${String(sec % 60).padStart(2, '0')}`
  }
  // The soonest timer fills the dial; with none, the dial shows the length you're about to start.
  const next = [...s.timers].filter((t) => t.kind !== 'alarm').sort((a, b) => a.endsAt - b.endsAt)[0]
  const total = next ? Math.max(1000, next.durationSec * 1000) : 1
  const frac = next ? Math.max(0, Math.min(1, (next.endsAt - now) / total)) : mins / 60
  const R = 46
  const C = 2 * Math.PI * R
  return (
    <div className="tb-timer2">
      <div className="tb-card tb-dial-card">
        <svg viewBox="0 0 110 110" className="tb-dial" aria-hidden>
          <circle cx="55" cy="55" r={R} className="tb-dial-track" />
          <circle cx="55" cy="55" r={R} className="tb-dial-fill" strokeDasharray={C} strokeDashoffset={C * (1 - Math.min(1, frac))} transform="rotate(-90 55 55)" />
        </svg>
        <div className="tb-dial-mid">
          {next ? (
            <>
              <div className="tb-dial-time">{left(next.endsAt)}</div>
              <div className="tb-sub one">{next.label || 'Timer'}</div>
            </>
          ) : (
            <>
              <div className="tb-dial-time">
                <button className="tb-dial-step" onClick={() => pick(mins - (mins > 10 ? 5 : 1))} aria-label="Less">
                  −
                </button>
                {mins}
                <button className="tb-dial-step" onClick={() => pick(mins + (mins >= 10 ? 5 : 1))} aria-label="More">
                  +
                </button>
              </div>
              <div className="tb-sub">minutes</div>
            </>
          )}
        </div>
        {next ? (
          <button className="tb-btn wide tb-dial-go" onClick={() => window.watson.cancelTimer(next.id)}>
            Cancel
          </button>
        ) : (
          <button className="tb-btn wide primary tb-dial-go" onClick={() => start(mins)}>
            <Play size={10} /> Start
          </button>
        )}
      </div>
      <div className="tb-side">
        <div className="tb-presets">
          {TIMER_PRESETS.map((m) => (
            <button key={m} className={m === mins && !next ? 'tb-preset on' : 'tb-preset'} onClick={() => (next ? start(m) : pick(m))} onDoubleClick={() => start(m)}>
              <b>{m >= 60 ? m / 60 : m}</b>
              <span>{m >= 60 ? 'hour' : 'min'}</span>
            </button>
          ))}
        </div>
        {s.timers.length > (next ? 1 : 0) ? (
          <div className="tb-scroll tb-grid timers">
            {s.timers
              .filter((t) => t.id !== next?.id)
              .map((t) => (
                <div key={t.id} className="tb-card tb-timer-card" data-kind={t.kind}>
                  <div className="tb-cap">{t.label || (t.kind === 'alarm' ? 'Alarm' : 'Timer')}</div>
                  <div className="tb-clock-time">{t.kind === 'alarm' ? new Date(t.endsAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : left(t.endsAt)}</div>
                  <button className="tb-btn tb-timer-x" onClick={() => window.watson.cancelTimer(t.id)} aria-label={`Cancel ${t.label || 'the timer'}`} title="Cancel">
                    <Close size={9} />
                  </button>
                </div>
              ))}
          </div>
        ) : (
          <div className="tb-focus-row">
            <button className="tb-card tb-focus" onClick={() => start(25)}>
              <b>Focus</b>
              <span>25 min</span>
            </button>
            <button className="tb-card tb-focus" onClick={() => start(5)}>
              <b>Break</b>
              <span>5 min</span>
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
let lastMinutes = 10

// ---------- Prompter: paste a script, then Start (it opens wide under the notch; Space plays, Esc closes) ----------

/** What you typed in the Prompter tab, kept while the toolbox lives (switching tabs never loses it). */
let prompterDraft: { text: string; title: string } | null = null

function PrompterTab() {
  const [text, setTextState] = useState<string | null>(prompterDraft?.text ?? null)
  const [title, setTitleState] = useState(prompterDraft?.title ?? '')
  const setText = (t: string) => {
    prompterDraft = { text: t, title: prompterDraft?.title ?? title }
    setTextState(t)
  }
  const setTitle = (t: string) => {
    prompterDraft = { text: prompterDraft?.text ?? text ?? '', title: t }
    setTitleState(t)
  }
  useEffect(() => {
    if (prompterDraft) return
    void window.watson.prompter
      .last()
      .then((l) => {
        setTextState(l.text)
        setTitleState(l.title)
      })
      .catch(() => setTextState(''))
  }, [])
  // Esc in a box with words in it only leaves the box (it never closes the toolbox and its script with it).
  const keepEsc = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Escape' && (e.currentTarget as HTMLInputElement).value) {
      e.stopPropagation()
      ;(e.currentTarget as HTMLElement).blur()
    }
  }
  if (text === null) return null
  const words = text.split(/\s+/).filter(Boolean).length
  return (
    <div className="tb-prompter tb-prompter-page">
      <div className="tb-card tb-prompter-edit">
        <input className="tb-prompter-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title (for you)" spellCheck={false} onFocus={() => window.watson.focus()} onKeyDown={keepEsc} />
        <textarea
          className="tb-prompter-text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={'Paste or type your script here.\n\n# Intro\nHi everyone, thanks for coming…\n\n# The demo\nLet me show you…'}
          onFocus={() => window.watson.focus()}
          onKeyDown={keepEsc}
        />
        <div className="tb-foot">
          <span className="tb-sub">{words ? `${words.toLocaleString()} words · about ${Math.max(1, Math.round(words / 140))} min to read` : 'Nothing to read yet'}</span>
          <button className="tb-btn wide primary" disabled={!text.trim()} onClick={() => window.watson.prompter.start(text, title)}>
            <Play size={10} /> Start
          </button>
        </div>
      </div>
      {/* How it works, in four short steps (the teleprompter itself has no hints). */}
      <aside className="tb-card tb-prompter-how" aria-label="How the teleprompter works">
        <b>How it works</b>
        <ol>
          <li>
            <span>Paste your script.</span> Lines starting with <code>#</code> become sections you can jump between.
          </li>
          <li>
            <span>Start.</span> It scrolls right under the notch, next to your camera, so your eyes stay up.
          </li>
          <li>
            <span>While reading:</span> <kbd>Space</kbd> pause · <kbd>↑</kbd> <kbd>↓</kbd> speed · <kbd>←</kbd> <kbd>→</kbd> sections · <kbd>Esc</kbd> close.
          </li>
          <li>
            <span>Or just say</span> “open the teleprompter with my talk note”.
          </li>
        </ol>
      </aside>
    </div>
  )
}
