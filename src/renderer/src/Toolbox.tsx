// Watson's tools as pages of the one notch panel (the dashboard's dock: Calendar, Reminders, Notifications, Clipboard,
// Shelf, Timer, Prompter). Everything here is read locally; nothing calls the model. Pure rules (filters, groupings) are
// in shared/toolbox.ts.
import { Fragment, useCallback, useEffect, useRef, useState, type DragEvent, type ReactNode, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import type { CalEvent, UIState, WeatherData } from '@shared/types'
import { joinWindow } from '@shared/meeting'
import { sizeLabel } from '@shared/files'
import { readable } from '@shared/linkText'
import { skyLabel, skyOf } from '@shared/weather'
import {
  agoShort,
  recentAi,
  aiItems,
  busyDays,
  cardOrder,
  moveCard,
  nearestSlot,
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
  timelineDots,
  type AiItem,
  type ClipFilter,
  type FileFilter,
  type ToolboxAlert,
  type ToolboxCard,
  type ToolboxClip,
} from '@shared/toolbox'
import { ArrowOut, Check, Chevron, Clipboard, Close, LinkIcon, Next, Pause, Play, Prev, ShelfTray, Sparkle, TextLines, WeatherIcon } from './components/Icons'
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
  useEffect(() => void (tab === 'reminders' && loadReminders()), [tab, loadReminders])
  return (
    <div className="toolbox tool-page" data-tab={tab}>
      <div className="tb-body" role="region" aria-label={TAB_LABEL[tab]}>
        {tab === 'alerts' && <AlertsTab list={alerts} />}
        {tab === 'clipboard' && <ClipsTab data={clips} />}
        {tab === 'shelf' && <ShelfTab s={s} />}
        {tab === 'reminders' && <RemindersTab data={reminders} reload={loadReminders} />}
        {tab === 'calendar' && <CalendarTab />}
        {tab === 'timer' && <TimerTab s={s} />}
        {tab === 'prompter' && <PrompterTab />}
      </div>
    </div>
  )
}

/**
 * The toolbox's Home cards (now playing, your AIs at work, the weather, the clock), kept as the top row of the panel's
 * Home page: the same cards, drag to reorder (saved as toolboxCards).
 */
export function HomeCards({ s, idea }: { s: UIState; idea?: HomeIdea | null }) {
  return <HomeTab s={s} ai={aiItems(s.jobs, s.coding?.sessions ?? [])} idea={idea ?? null} />
}

/** One small, proactive suggestion for the AI work card ("Record HIST 201?"), from what's going on now. */
export type HomeIdea = { key: string; text: string; go: string; act: () => void; dismiss: () => void }

function MusicCard({ s }: { s: UIState }) {
  const np = s.nowPlaying?.title ? s.nowPlaying : null
  const song = np ?? (s.lastSong?.title ? { ...s.lastSong, playing: false } : null)
  const cover = useCover(s.lastSong?.art)
  const same = Boolean(song && s.lastSong && s.lastSong.title === song.title && s.lastSong.artist === song.artist)
  const art = same ? cover : null
  return (
    <div className="tb-card tb-music" data-card="music" data-playing={np?.playing ? 'yes' : 'no'}>
      {art && <div className="tb-music-tint" style={{ backgroundImage: `url("${art}")` }} aria-hidden />}
      <div className="tb-music-top">
        <div className="tb-cover">
          {art ? <img src={art} alt="" draggable={false} /> : <span className="tb-cover-empty">{song ? <MusicMark app={song.app} size={20} /> : <MusicMark app="music" size={20} />}</span>}
          {song && art && (
            <span className="tb-cover-app">
              <MusicMark app={song.app} size={12} />
            </span>
          )}
        </div>
      </div>
      <div className="tb-card-main tb-music-text">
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
  )
}


function HomeTab({ s, ai, idea }: { s: UIState; ai: AiItem[]; idea: HomeIdea | null }) {
  const [weather, setWeather] = useState<WeatherData | null | 'none'>(null)
  useEffect(() => {
    let on = true
    void window.watson
      .dashPreview('weather', {})
      .then((b) => on && setWeather(b?.type === 'weather' ? b.data : 'none'))
      .catch(() => on && setWeather('none'))
    return () => {
      on = false
    }
  }, [])
  const now = useNow(true, ai.length ? 1000 : 15_000)
  const first = ai[0]
  const done = first ? [] : recentAi(s.jobs, s.coding?.sessions ?? [], 3)
  const d = new Date(now)
  const homeRef = useRef<HTMLDivElement>(null)
  const [order, setOrder] = useState<ToolboxCard[]>(savedCards)
  useEffect(() => {
    let on = true
    void window.watson.getSettings().then((st) => {
      savedCards = cardOrder(st.toolboxCards)
      if (on) setOrder(savedCards)
    })
    return () => {
      on = false
    }
  }, [])
  useCardDrag(homeRef, (next) => {
    savedCards = next
    flushSync(() => setOrder(next))
    void window.watson.setSettings({ toolboxCards: next })
  })
  const cards: Record<ToolboxCard, ReactNode> = {
    music: <MusicCard s={s} />,
    ai: (
      <div className="tb-card tb-ai-card" data-card="ai">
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
          // Nothing running: what your AIs finished lately, one line each (newest first), then one suggestion that fits now.
          <div className="tb-card-main tb-ai-recent">
            {done.length ? (
              <ul className="tb-done-list">
                {done.map((x) => (
                  <li key={x.key} className={x.ok ? '' : 'failed'} title={x.line ? `${x.task}\n${x.line}` : x.task}>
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
        {!first && idea && (
          <div className="tb-idea" key={idea.key}>
            <button className="tb-idea-go" onClick={idea.act} title={idea.text}>
              <Sparkle size={11} />
              <span>{idea.text}</span>
            </button>
            <button className="tb-idea-x" onClick={idea.dismiss} aria-label="Not now" title="Not now">
              <Close size={7} />
            </button>
          </div>
        )}
      </div>
    ),
    weather:
      weather && weather !== 'none' ? (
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
      ),
    clock: (
      <div className="tb-card tb-clock" data-card="clock">
        <div className="tb-cap">{d.toLocaleDateString(undefined, { weekday: 'long' })}</div>
        <div className="tb-card-main">
          <div className="tb-clock-time">{d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }).replace(/\s?[AP]M$/i, '')}</div>
          <div className="tb-sub">{d.toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}</div>
        </div>
        <div className="tb-foot">
          <span className="tb-step">{s.glance.nextEvent && s.glance.nextEvent.start > now ? `${s.glance.nextEvent.title} · ${new Date(s.glance.nextEvent.start).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}` : 'Nothing else today'}</span>
        </div>
      </div>
    ),
  }
  return (
    <div className="tb-home" ref={homeRef} title="Press and hold a card to move it">
      {order.map((k) => (
        <Fragment key={k}>{cards[k]}</Fragment>
      ))}
    </div>
  )
}


/** The Home cards' order (kept here between openings; settings are the saved copy). */
let savedCards: ToolboxCard[] = cardOrder(undefined)

/**
 * Press and hold a Home card (not on its buttons) for a moment, then drag it sideways: the others make room, and on
 * release it settles into its new place (saved). Esc while dragging puts everything back. DOM transforms only while
 * dragging, so nothing re-renders per move and nothing runs at rest.
 */
function useCardDrag(ref: RefObject<HTMLDivElement | null>, onDrop: (order: ToolboxCard[]) => void) {
  const drop = useRef(onDrop)
  drop.current = onDrop
  useEffect(() => {
    const home = ref.current
    if (!home) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let drag: { card: HTMLElement; key: ToolboxCard; x0: number; y0: number; id: number; lifted: boolean; cards: HTMLElement[]; lefts: number[]; centres: number[]; from: number; live: ToolboxCard[]; to: number; dx: number } | null = null
    const keyOf = (el: HTMLElement) => el.dataset.card as ToolboxCard
    const clear = () => {
      for (const c of drag?.cards ?? []) {
        c.style.transform = ''
        c.classList.remove('lifted')
      }
      home.classList.remove('arranging')
    }
    const end = (commit: boolean) => {
      clearTimeout(timer)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('keydown', key, true)
      const d = drag
      drag = null
      if (!d?.lifted) return
      const changed = commit && d.live.join() !== d.cards.map(keyOf).join()
      // No sliding back for the others: they already stand where the new order puts them.
      home.classList.add('settling')
      for (const c of d.cards) c.style.transform = ''
      if (changed) drop.current(d.live)
      // The dragged card glides from where it was let go into its slot.
      const off = commit ? d.dx - (d.lefts[d.to] - d.lefts[d.from]) : d.dx
      d.card.style.transform = `translateX(${off}px)`
      void d.card.offsetWidth
      home.classList.remove('settling', 'arranging')
      d.card.classList.remove('lifted')
      d.card.style.transform = ''
    }
    const lift = () => {
      if (!drag) return
      const cards = [...home.querySelectorAll<HTMLElement>(':scope > .tb-card[data-card]')]
      const rects = cards.map((c) => c.getBoundingClientRect())
      drag.cards = cards
      drag.lefts = rects.map((r) => r.left)
      drag.centres = rects.map((r) => r.left + r.width / 2)
      drag.from = cards.indexOf(drag.card)
      drag.to = drag.from
      drag.live = cards.map(keyOf)
      drag.lifted = true
      home.classList.add('arranging')
      drag.card.classList.add('lifted')
      try {
        drag.card.setPointerCapture(drag.id)
      } catch {
        /* a synthetic pointer (tests) can't be captured */
      }
    }
    const move = (e: PointerEvent) => {
      const d = drag
      if (!d || e.pointerId !== d.id) return
      const dx = e.clientX - d.x0
      const dy = e.clientY - d.y0
      if (!d.lifted) {
        if (Math.hypot(dx, dy) > 6) end(false)
        return
      }
      e.preventDefault()
      // The card stays within the row (past either end it would be clipped by the island).
      const dxIn = Math.max(d.lefts[0] - d.lefts[d.from], Math.min(d.lefts[d.lefts.length - 1] - d.lefts[d.from], dx))
      d.dx = dxIn
      d.to = nearestSlot(d.centres, d.centres[d.from] + dxIn)
      d.live = moveCard(d.cards.map(keyOf), d.key, d.to)
      d.card.style.transform = `translate(${dxIn}px, ${Math.max(-6, Math.min(6, dy * 0.15))}px)`
      d.cards.forEach((c, i) => {
        if (c === d.card) return
        c.style.transform = `translateX(${d.lefts[d.live.indexOf(keyOf(c))] - d.lefts[i]}px)`
      })
    }
    const up = (e: PointerEvent) => drag && e.pointerId === drag.id && end(true)
    const cancel = () => end(false)
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !drag?.lifted) return
      e.preventDefault()
      e.stopImmediatePropagation()
      end(false)
    }
    const down = (e: PointerEvent) => {
      if (e.button !== 0 || drag) return
      const t = e.target as HTMLElement
      if (t.closest('button, a, input, textarea, select, [role="button"]')) return
      const card = t.closest<HTMLElement>('.tb-card[data-card]')
      if (!card || card.parentElement !== home) return
      drag = { card, key: keyOf(card), x0: e.clientX, y0: e.clientY, id: e.pointerId, lifted: false, cards: [], lefts: [], centres: [], from: 0, live: [], to: 0, dx: 0 }
      timer = setTimeout(lift, 380)
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', up)
      window.addEventListener('pointercancel', cancel)
      window.addEventListener('keydown', key, true)
    }
    home.addEventListener('pointerdown', down)
    return () => {
      home.removeEventListener('pointerdown', down)
      clear()
      end(false)
    }
  }, [ref])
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

function AlertsTab({ list }: { list: ToolboxAlert[] | null }) {
  const [source, setSource] = useState('all')
  const now = Date.now()
  if (!list) return <Empty> </Empty>
  const chips = alertChips(list)
  const shown = filterAlerts(list, chips.some((c) => c.id === source) ? source : 'all')
  const dots = timelineDots(list.map((a) => a.at), now)
  return (
    <div className="tb-split">
      <div className="tb-card tb-summary">
        <div className="tb-big-n">{list.length}</div>
        <div className="tb-sub">Recent notifications</div>
        <div className="tb-timeline" aria-hidden>
          <span className="tb-tl-line">
            {dots.map((x, i) => (
              <i key={i} style={{ left: `${x * 100}%` }} />
            ))}
          </span>
          <span className="tb-tl-ends">
            <span>12 h ago</span>
            <span>now</span>
          </span>
        </div>
      </div>
      <div className="tb-side">
        {list.length ? (
          <>
            <Chips items={chips} value={source} onPick={setSource} />
            <div className="tb-scroll tb-rows">
              {shown.map((a) => (
                <button key={a.key} className="tb-row tb-alert" onClick={() => window.watson.openAlert(a.key)} title="Open">
                  <AgentMark name={`src:${a.source}|${a.label}`} size={22} />
                  <span className="tb-row-text">
                    <span className="tb-line">
                      {a.label}
                      {a.from ? ` · ${a.from}` : ''} · {agoShort(a.at, now)}
                    </span>
                    <span className="tb-row-main">{readable(a.text) || ' '}</span>
                  </span>
                </button>
              ))}
            </div>
          </>
        ) : (
          <Empty>No notifications in the last 2 hours</Empty>
        )}
      </div>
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
  if (!data.on) return <Empty>Clipboard history is off (Settings → Look)</Empty>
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

function CalendarTab() {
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
  }, [month.y, month.m])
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
    <div className="tb-prompter">
      <input className="tb-prompter-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" spellCheck={false} onFocus={() => window.watson.focus()} onKeyDown={keepEsc} />
      <textarea className="tb-prompter-text" value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste or type your script" onFocus={() => window.watson.focus()} onKeyDown={keepEsc} />
      <div className="tb-foot">
        <span className="tb-sub">{words ? `${words.toLocaleString()} words · about ${Math.max(1, Math.round(words / 140))} min` : ' '}</span>
        <button className="tb-btn wide primary" disabled={!text.trim()} onClick={() => window.watson.prompter.start(text, title)}>
          <Play size={10} /> Start
        </button>
      </div>
    </div>
  )
}
