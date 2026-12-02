// The dashboard's first page, a workspace: a greeting, a view (Everything, School, Work, Personal, or
// following the Mac's Focus), and that view's cards in your order and sizes: what's live, the schedule,
// reminders you can tick off and add to (one card per list if you like), what Watson did, modes, widgets,
// your AI team, the week, a suggestion. Customize moves, resizes, removes and adds cards per view
// (src/shared/today.ts, saved in settings `today`).
import { Mascot } from './components/Mascot'
import { moodOf } from '@shared/mascot'
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import type { Block, CalEvent, DashTile, DelegationData, HistoryData, Settings, UIState } from '@shared/types'
import type { Mode } from '@shared/modes'
import {
  activeView,
  addCard,
  addable,
  CARD_INFO,
  cleanToday,
  dueLabel,
  moveCard,
  removeCard,
  resetView,
  resizeCard,
  setCardList,
  shownSizes,
  VIEW_LABEL,
  VIEWS,
  type CardKind,
  type TodayCard,
  type TodayPrefs,
  type TodayView,
} from '@shared/today'
import { desks, lookOf } from '@shared/agentRoom'
import { AgentMark, STATUS } from './widgets/Delegation'
import { TileBody } from './widgets/DashTile'
import { Orb } from './components/Orb'
import { Worker } from './components/Worker'
import { Close, Plus, Sparkle } from './components/Icons'

type OpenTab = 'chat' | 'handoffs' | 'widgets' | 'modes'
const hm = (ms: number) => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
const isToday = (ms: number, now = new Date()) => new Date(ms).toDateString() === now.toDateString()

function greeting(now: Date, s: Settings | null): string {
  const h = now.getHours()
  const part = h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
  const who = s?.address === 'name' && s.userName ? `, ${s.userName}` : s?.address === 'sir' ? ', sir' : s?.address === 'maam' ? ', ma’am' : ''
  return `${part}${who}`
}

/** Seconds left on a timer, as m:ss or h:mm:ss. */
function left(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

/** Reloads on mount, when the dashboard data changes and when the window comes back to the front. */
function useReload(load: () => void, deps: unknown[]) {
  useEffect(() => {
    load()
    const off = window.watson.onDashboard(load)
    window.addEventListener('focus', load)
    return () => {
      off()
      window.removeEventListener('focus', load)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
}

export function TodayPage({ s, h, onOpen }: { s: UIState | null; h: HistoryData; onOpen: (tab: OpenTab) => void }) {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [prefs, setPrefs] = useState<TodayPrefs | null>(null)
  const [editing, setEditing] = useState(false)
  const [adding, setAdding] = useState(false)
  const [focusHelp, setFocusHelp] = useState(false)
  const [dragId, setDragId] = useState<string | null>(null)
  const [now, setNow] = useState(() => new Date())
  // Opening the dashboard: Watson's face says hello for a moment, then shows what Watson is doing.
  const [hello, setHello] = useState(true)
  useEffect(() => {
    const t = setTimeout(() => setHello(false), 2200)
    return () => clearTimeout(t)
  }, [])

  useReload(() => {
    void window.watson.getSettings().then((st) => {
      setSettings(st)
      setPrefs((p) => p ?? cleanToday(st.today))
    })
  }, [])
  useEffect(() => window.watson.refreshFocus(), [])
  // The clock moves only while something counts down (a timer), else once a minute.
  const counting = (s?.timers.length ?? 0) > 0
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), counting ? 1000 : 60_000)
    return () => clearInterval(t)
  }, [counting])

  const save = useCallback((next: TodayPrefs) => {
    setPrefs(next)
    void window.watson.setSettings({ today: next })
  }, [])

  const focus = s?.focus?.name ?? null
  const p = prefs ?? cleanToday(null)
  const { view, byFocus } = activeView(p, focus)
  const cards = p.layouts[view]
  const sizes = shownSizes(cards)
  const pickView = (v: TodayView | 'auto') => save({ ...p, view: v })

  const onDrop = (e: DragEvent, target: string) => {
    e.preventDefault()
    if (dragId && dragId !== target) save(moveCard(p, view, dragId, target))
    setDragId(null)
  }

  return (
    <div className={`today-page${editing ? ' editing' : ''}`} data-view={view}>
      <header className="today-hero">
        {s?.face !== false ? (
          <span className="today-face" title="Watson">
            <Mascot finish={s?.faceFinish ?? 'phosphor'} mood={hello && s?.phase === 'idle' ? 'hello' : moodOf({ phase: s?.phase ?? 'idle', error: Boolean(s?.error), needsYou: Boolean(s?.confirm || s?.held), musicPlaying: Boolean(s?.nowPlaying?.playing), modeColor: s?.mode?.color ?? s?.turnArea?.color })} size={54} modeColor={s?.mode?.color ?? s?.turnArea?.color} still={Boolean(s?.faceStill)} />
          </span>
        ) : (
          <Orb phase={s?.phase ?? 'idle'} size={44} area={s?.turnArea ?? undefined} />
        )}
        <div className="today-hero-text">
          <h1>{greeting(now, settings)}</h1>
          <p>{now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</p>
        </div>
        <button className={`btn small${editing ? ' primary' : ''} today-edit`} onClick={() => (setEditing(!editing), setAdding(false))}>
          {editing ? 'Done' : 'Customize'}
        </button>
      </header>

      <div className="today-views">
        <div className="segmented today-seg" role="tablist" aria-label="View">
          <button role="tab" aria-selected={p.view === 'auto'} className={p.view === 'auto' ? 'on' : ''} onClick={() => pickView('auto')} title="Follow your Mac's Focus">
            Auto
          </button>
          {VIEWS.map((v) => (
            <button key={v} role="tab" aria-selected={p.view === v} className={`${p.view === v ? 'on' : ''}${p.view === 'auto' && view === v ? ' auto' : ''}`} onClick={() => pickView(v)}>
              {VIEW_LABEL[v]}
            </button>
          ))}
        </div>
        <button className={`focus-chip${focus ? ' on' : ''}`} onClick={() => setFocusHelp(!focusHelp)} aria-expanded={focusHelp}>
          <i aria-hidden />
          {focus ? `${focus} Focus${byFocus ? ` · ${VIEW_LABEL[view]}` : ''}` : 'No Focus'}
        </button>
      </div>
      {focusHelp && <FocusPanel s={s} p={p} onSave={save} onClose={() => setFocusHelp(false)} />}

      <div className="today-cards">
        {cards.map((c, i) => (
          <CardFrame
            key={c.id}
            c={c}
            shown={editing ? c.size : sizes[i]}
            editing={editing}
            first={i === 0}
            last={i === cards.length - 1}
            dragging={dragId === c.id}
            onDragStart={() => setDragId(c.id)}
            onDragEnd={() => setDragId(null)}
            onDrop={(e) => onDrop(e, c.id)}
            onMove={(d) => save(moveCard(p, view, c.id, d))}
            onResize={() => save(resizeCard(p, view, c.id))}
            onRemove={() => save(removeCard(p, view, c.id))}
            onList={(l) => save(setCardList(p, view, c.id, l))}
          >
            <CardBody c={c} s={s} h={h} now={now} editing={editing} onOpen={onOpen} plan={settings?.modelSource === 'plan'} />
          </CardFrame>
        ))}
        {editing && (
          <div className="today-add-wrap">
            {adding ? (
              <AddCards kinds={addable(p, view)} onAdd={(k, list) => (save(addCard(p, view, k, list)), setAdding(false))} onClose={() => setAdding(false)} />
            ) : (
              <button className="today-add" onClick={() => setAdding(true)}>
                <Plus size={14} /> Add a card to {VIEW_LABEL[view]}
              </button>
            )}
            <button className="btn small ghost today-reset" onClick={() => save(resetView(p, view))}>
              Reset {VIEW_LABEL[view]}
            </button>
          </div>
        )}
        {!cards.length && !editing && (
          <div className="today-empty">
            <p>{VIEW_LABEL[view]} has no cards.</p>
            <button className="btn small primary" onClick={() => setEditing(true)}>
              Customize
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

/** How Watson follows the Focus: what is on now, which view it opens, and how to let Watson see it. */
function FocusPanel({ s, p, onSave, onClose }: { s: UIState | null; p: TodayPrefs; onSave: (p: TodayPrefs) => void; onClose: () => void }) {
  const f = s?.focus
  const name = f?.name ?? null
  const key = name?.trim().toLowerCase() ?? ''
  const mapped = key ? (p.focusViews[key] ?? null) : null
  const [copied, setCopied] = useState('')
  const copy = (t: string) => {
    void navigator.clipboard?.writeText(t)
    setCopied(t)
    setTimeout(() => setCopied(''), 1500)
  }
  return (
    <section className="focus-panel" aria-label="Focus">
      <header>
        <b>{name ? `${name} Focus is on` : 'No Focus is on'}</b>
        <button className="icon-btn" aria-label="Close" onClick={onClose}>
          <Close size={10} />
        </button>
      </header>
      {name && (
        <label className="focus-map">
          While it’s on, show
          <select
            value={mapped ?? ''}
            onChange={(e) => {
              const v = e.target.value as TodayView | ''
              const focusViews = { ...p.focusViews }
              if (v) focusViews[key] = v
              else delete focusViews[key]
              onSave({ ...p, focusViews, view: 'auto' })
            }}
          >
            <option value="">{`Guess from its name`}</option>
            {VIEWS.map((v) => (
              <option key={v} value={v}>
                {VIEW_LABEL[v]}
              </option>
            ))}
          </select>
        </label>
      )}
      {f?.access !== 'ok' && (
        <div className="focus-how">
          <p>Watson can’t read your Focus yet. Either:</p>
          <ol>
            <li>
              Turn on <b>Full Disk Access</b> for Watson (System Settings → Privacy &amp; Security), or
            </li>
            <li>
              In <b>Shortcuts → Automation</b>, add “When Work Focus turns on” → <b>Open URL</b>{' '}
              <button className="focus-url" onClick={() => copy('watson://focus?name=Work')}>
                {copied === 'watson://focus?name=Work' ? 'Copied' : 'watson://focus?name=Work'}
              </button>{' '}
              and “turns off” →{' '}
              <button className="focus-url" onClick={() => copy('watson://focus?off')}>
                {copied === 'watson://focus?off' ? 'Copied' : 'watson://focus?off'}
              </button>
              . Do the same for School.
            </li>
          </ol>
        </div>
      )}
    </section>
  )
}

/** The card list's "Add" picker: what each card does; a reminders card asks for its list. */
function AddCards({ kinds, onAdd, onClose }: { kinds: CardKind[]; onAdd: (k: CardKind, list?: string) => void; onClose: () => void }) {
  const [lists, setLists] = useState<string[]>([])
  const [pickList, setPickList] = useState(false)
  useEffect(() => void window.watson.todayReminders().then((r) => setLists(r.lists)), [])
  return (
    <section className="today-addsheet" aria-label="Add a card">
      <header>
        <b>{pickList ? 'Which Reminders list?' : 'Add a card'}</b>
        <button className="icon-btn" aria-label="Close" onClick={onClose}>
          <Close size={10} />
        </button>
      </header>
      <div className="today-addgrid">
        {pickList ? (
          <>
            <button className="today-addopt" onClick={() => onAdd('reminders')}>
              <b>All lists</b>
              <span>Everything due, soonest first</span>
            </button>
            {lists.map((l) => (
              <button key={l} className="today-addopt" onClick={() => onAdd('reminders', l)}>
                <b>{l}</b>
                <span>Only this list</span>
              </button>
            ))}
          </>
        ) : (
          kinds.map((k) => (
            <button key={k} className="today-addopt" data-kind={k} onClick={() => (k === 'reminders' ? setPickList(true) : onAdd(k))}>
              <b>{CARD_INFO[k].title}</b>
              <span>{CARD_INFO[k].about}</span>
            </button>
          ))
        )}
      </div>
    </section>
  )
}

/** One card's frame: in Customize, a grip to drag, arrows, a size switch, remove, and a list picker. */
function CardFrame(props: {
  c: TodayCard
  /** The size it's drawn at (a half card alone on its row fills it; Customize shows the saved size). */
  shown: 'half' | 'full'
  editing: boolean
  first: boolean
  last: boolean
  dragging: boolean
  children: ReactNode
  onDragStart: () => void
  onDragEnd: () => void
  onDrop: (e: DragEvent) => void
  onMove: (d: number) => void
  onResize: () => void
  onRemove: () => void
  onList: (l: string) => void
}) {
  const { c, editing, shown } = props
  const [over, setOver] = useState(false)
  const [lists, setLists] = useState<string[] | null>(null)
  useEffect(() => {
    if (editing && c.kind === 'reminders' && !lists) void window.watson.todayReminders().then((r) => setLists(r.lists))
  }, [editing, c.kind, lists])
  return (
    <section
      className={`today-card2 k-${c.kind} ${shown}${props.dragging ? ' dragging' : ''}${over ? ' over' : ''}`}
      data-card={c.id}
      data-kind={c.kind}
      draggable={editing}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move'
        props.onDragStart()
      }}
      onDragEnd={props.onDragEnd}
      onDragOver={(e) => {
        if (!editing) return
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        setOver(false)
        props.onDrop(e)
      }}
    >
      {editing && (
        <div className="card-tools">
          <span className="card-grip" aria-hidden>
            ⋮⋮
          </span>
          <span className="card-tools-name">{CARD_INFO[c.kind].title}</span>
          {c.kind === 'reminders' && (
            <select className="card-list" value={c.list ?? ''} onChange={(e) => props.onList(e.target.value)} aria-label="Which list">
              <option value="">All lists</option>
              {[...new Set([...(lists ?? []), ...(c.list ? [c.list] : [])])].map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
          )}
          <button className="card-tool" onClick={() => props.onMove(-1)} disabled={props.first} aria-label="Move up" title="Move up">
            ↑
          </button>
          <button className="card-tool" onClick={() => props.onMove(1)} disabled={props.last} aria-label="Move down" title="Move down">
            ↓
          </button>
          <button className="card-tool" onClick={props.onResize} aria-label={c.size === 'full' ? 'Make it half width' : 'Make it full width'} title={c.size === 'full' ? 'Half width' : 'Full width'}>
            {c.size === 'full' ? '½' : '⤢'}
          </button>
          <button className="card-tool remove" onClick={props.onRemove} aria-label={`Remove ${CARD_INFO[c.kind].title}`} title="Remove">
            <Close size={9} />
          </button>
        </div>
      )}
      <div className="card-body">{props.children}</div>
    </section>
  )
}

function CardHead({ title, count, action, onAction, dot }: { title: string; count?: number | string; action?: string; onAction?: () => void; dot?: string }) {
  return (
    <header className="card-head">
      {dot && <i className="card-dot" style={{ background: dot }} aria-hidden />}
      <h3>{title}</h3>
      {count !== undefined && <span className="today-count">{count}</span>}
      {action && (
        <button className="card-action" onClick={onAction}>
          {action}
        </button>
      )}
    </header>
  )
}

function CardBody({ c, s, h, now, editing, onOpen, plan }: { c: TodayCard; s: UIState | null; h: HistoryData; now: Date; editing: boolean; onOpen: (t: OpenTab) => void; plan: boolean }) {
  switch (c.kind) {
    case 'now':
      return <NowCard s={s} now={now} onOpen={onOpen} />
    case 'events':
      return <EventsCard now={now} />
    case 'reminders':
      return <RemindersCard list={c.list} now={now} editing={editing} />
    case 'done':
      return <DoneCard h={h} now={now} onOpen={onOpen} />
    case 'modes':
      return <ModesCard s={s} onOpen={onOpen} />
    case 'widgets':
      return <WidgetsCard />
    case 'agents':
      return <AgentsCard s={s} h={h} onOpen={onOpen} />
    case 'insights':
      return <Insights h={h} now={now} plan={plan} />
    case 'suggestion':
      return <SuggestionCard />
  }
}

function NowCard({ s, now, onOpen }: { s: UIState | null; now: Date; onOpen: (t: OpenTab) => void }) {
  const live = (s?.jobs ?? []).filter((j) => !['done', 'failed'].includes(j.status))
  const asks = (s?.asks ?? []).filter((a) => a.state === 'open' || a.state === 'sending')
  const timers = s?.timers ?? []
  if (!live.length && !asks.length && !timers.length)
    return (
      <div className="now-quiet">
        <i aria-hidden /> All quiet: nothing running, nothing waiting on you.
      </div>
    )
  return (
    <div className="today-now">
      {asks.map((a) => (
        <button key={a.id} className="now-card attention" onClick={() => onOpen('handoffs')}>
          <AgentMark name={a.agent} size={22} />
          <span className="now-text">
            <b>{a.agent}</b>
            <span>{a.question}</span>
          </span>
          <i className="now-dot amber" aria-hidden />
        </button>
      ))}
      {live.map((j: DelegationData) => (
        <button key={j.jobId} className="now-card" onClick={() => onOpen('handoffs')}>
          <AgentMark name={j.agent} size={22} />
          <span className="now-text">
            <b>{j.agent}</b>
            <span>{j.prompt}</span>
          </span>
          <span className="now-status">{STATUS[j.status]}</span>
        </button>
      ))}
      {timers.map((t) => (
        <div key={t.id} className="now-card timer">
          <span className="now-ring" style={{ '--p': t.kind === 'timer' ? Math.min(1, Math.max(0, 1 - (t.endsAt - now.getTime()) / (t.durationSec * 1000))) : 0 } as React.CSSProperties} aria-hidden />
          <span className="now-text">
            <b>{t.label ? `${t.label[0].toUpperCase()}${t.label.slice(1)}` : t.kind === 'alarm' ? 'Alarm' : 'Timer'}</b>
            <span>{t.kind === 'alarm' ? hm(t.endsAt) : left(t.endsAt - now.getTime())}</span>
          </span>
        </div>
      ))}
    </div>
  )
}

function EventsCard({ now }: { now: Date }) {
  const [events, setEvents] = useState<CalEvent[] | null>(null)
  useReload(() => void window.watson.dashPreview('calendar', { range: 'today' }).then((b: Block | null) => setEvents(b?.type === 'calendar' ? b.data.days.flatMap((d) => d.events) : [])), [])
  const timed = (events ?? []).filter((e) => !e.allDay)
  const allDay = (events ?? []).filter((e) => e.allDay)
  const next = timed.filter((e) => e.end > now.getTime()).slice(0, 4)
  return (
    <>
      <CardHead title="Schedule" count={next.length ? `${next.length} ahead` : undefined} action="Calendar" onAction={() => window.watson.openKind('calendar')} />
      {events === null ? (
        <div className="card-skeleton" aria-hidden />
      ) : !events.length ? (
        <p className="card-empty">Nothing on your calendar today.</p>
      ) : (
        <>
          {allDay.length > 0 && (
            <div className="allday">
              {allDay.map((e, i) => (
                <span key={i} className="allday-chip" style={{ '--c': e.color || 'rgb(var(--accent-rgb))' } as React.CSSProperties}>
                  {e.title}
                </span>
              ))}
            </div>
          )}
          {timed.length > 0 && <TimeStrip events={timed} now={now} />}
          {next.length > 0 && (
            <ul className="event-list">
              {next.map((e, i) => (
                <li key={`${e.start}-${i}`} style={{ '--c': e.color || 'rgb(var(--accent-rgb))' } as React.CSSProperties}>
                  <time>{hm(e.start)}</time>
                  <b>{e.title}</b>
                  {e.start <= now.getTime() && <em>now</em>}
                  {e.location && <span>{e.location}</span>}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </>
  )
}

type Rem = { id: string; title: string; due?: number; list: string; color: string }

/** Open reminders (one list or all), soonest first: tick one off, or add one at the bottom. */
function RemindersCard({ list, now, editing }: { list?: string; now: Date; editing: boolean }) {
  const [items, setItems] = useState<Rem[] | null>(null)
  const [note, setNote] = useState<string | undefined>()
  const [all, setAll] = useState(false)
  const [ticking, setTicking] = useState<Set<string>>(new Set())
  const [text, setText] = useState('')
  const [err, setErr] = useState('')
  // What you just added stays at the top (a long list sorted by date would hide one with no date at the end).
  const [added, setAdded] = useState<string[]>([])
  const load = useCallback(() => {
    void window.watson.todayReminders(list).then((r) => {
      setItems(r.items)
      setNote(r.note)
    })
  }, [list])
  useReload(load, [load])

  const tick = async (r: Rem) => {
    setTicking((t) => new Set(t).add(r.id))
    const res = await window.watson.completeReminder(r.title, r.id)
    if (!res.ok) {
      setErr(res.error ?? 'Couldn’t check it off.')
      setTicking((t) => {
        const n = new Set(t)
        n.delete(r.id)
        return n
      })
      return
    }
    // Let the tick show for a moment, then the row folds away.
    setTimeout(() => {
      setItems((xs) => xs?.filter((x) => x.id !== r.id) ?? xs)
      load()
    }, 650)
  }
  const add = async () => {
    const t = text.trim()
    if (!t) return
    setText('')
    const res = await window.watson.addTodayReminder(t, list)
    if (!res.ok) setErr(res.error ?? 'Couldn’t add it.')
    else setAdded((a) => [t.toLowerCase(), ...a].slice(0, 5))
    load()
  }

  const isNew = (r: Rem) => added.includes(r.title.trim().toLowerCase())
  const ordered = [...(items ?? []).filter(isNew), ...(items ?? []).filter((r) => !isNew(r))]
  const shown = all ? ordered : ordered.slice(0, 7)
  const overdue = (items ?? []).filter((i) => i.due && i.due < now.getTime()).length
  return (
    <>
      <CardHead title={list ?? 'Reminders'} dot={items?.[0]?.color} count={items ? items.length : undefined} />
      {overdue > 0 && <div className="rem-overdue">{overdue} overdue</div>}
      {items === null ? (
        <div className="card-skeleton" aria-hidden />
      ) : !items.length ? (
        <p className="card-empty">{note ?? (list ? `Nothing open in ${list}.` : 'Nothing to do. Nice.')}</p>
      ) : (
        <ul className="rem-list">
          {shown.map((r) => {
            const d = r.due ? dueLabel(r.due, now.getTime()) : null
            const done = ticking.has(r.id)
            return (
              <li key={r.id} className={`${done ? 'done' : ''}${isNew(r) ? ' fresh' : ''}`}>
                <button className="rem-check" role="checkbox" aria-checked={done} aria-label={`Check off ${r.title}`} onClick={() => !done && void tick(r)} disabled={editing} style={{ '--c': r.color } as React.CSSProperties}>
                  <i />
                </button>
                <span className="rem-text">
                  <b>{r.title}</b>
                  {(d || !list) && (
                    <span className={d?.overdue ? 'overdue' : d?.soon ? 'soon' : ''}>
                      {d?.text}
                      {!list && r.list ? `${d ? ' · ' : ''}${r.list}` : ''}
                    </span>
                  )}
                </span>
              </li>
            )
          })}
        </ul>
      )}
      {items && items.length > 7 && (
        <button className="today-more" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${items.length}`}
        </button>
      )}
      {!editing && (
        <form
          className="rem-add"
          onSubmit={(e) => {
            e.preventDefault()
            void add()
          }}
        >
          <Plus size={11} />
          <input value={text} onChange={(e) => (setText(e.target.value), setErr(''))} placeholder={`Add to ${list ?? 'Reminders'}…`} aria-label={`Add to ${list ?? 'Reminders'}`} />
        </form>
      )}
      {err && <div className="card-err">{err}</div>}
    </>
  )
}

function DoneCard({ h, now, onOpen }: { h: HistoryData; now: Date; onOpen: (t: OpenTab) => void }) {
  const done = useMemo(() => {
    const turns = h.turns.filter((t) => isToday(t.at, now) && t.you.trim()).map((t) => ({ at: t.at, what: t.title || t.you, agent: '' }))
    const jobs = h.jobs.filter((j) => isToday(j.at, now) && j.status === 'done').map((j) => ({ at: j.at, what: j.prompt, agent: j.agent }))
    return [...turns, ...jobs].sort((a, b) => b.at - a.at)
  }, [h, now])
  return (
    <div className="today-done">
      <CardHead title="Done for you" count={done.length || undefined} action={done.length > 6 ? `${done.length - 6} more` : undefined} onAction={() => onOpen('chat')} />
      {!done.length ? (
        <p className="card-empty">Nothing yet today. Ask Watson anything.</p>
      ) : (
        <ul>
          {done.slice(0, 6).map((d, i) => (
            <li key={`${d.at}-${i}`}>
              <time>{hm(d.at)}</time>
              {d.agent && <AgentMark name={d.agent} size={14} />}
              <span>{d.what}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Modes live here now: start or stop one with a click; "All modes" opens the full list (make, share, import). */
function ModesCard({ s, onOpen }: { s: UIState | null; onOpen: (t: OpenTab) => void }) {
  const [list, setList] = useState<Mode[]>([])
  useEffect(() => {
    const load = () => void window.watson.modes().then((r) => setList(r.modes))
    load()
    return window.watson.onModes(load)
  }, [])
  const on = s?.mode?.id ?? null
  return (
    <>
      <CardHead title="Modes" action="All modes" onAction={() => onOpen('modes')} />
      <div className="mode-chips">
        {list.map((m) => {
          const isOn = on === m.id
          return (
            <button key={m.id} className={`mode-chip${isOn ? ' on' : ''}`} style={{ ['--mode' as string]: m.color }} title={m.description} aria-pressed={isOn} onClick={() => (isOn ? window.watson.stopMode() : window.watson.startMode(m.id))} data-mode-id={m.id}>
              <span className="mode-chip-orb">
                <Orb phase={isOn ? 'speaking' : 'idle'} size={22} area={{ shape: m.shape, color: m.color }} hold />
              </span>
              <span className="mode-chip-name">{m.name}</span>
              {isOn && <span className="mode-chip-stop">Stop</span>}
            </button>
          )
        })}
      </div>
    </>
  )
}

function WidgetsCard() {
  const [tiles, setTiles] = useState<DashTile[] | null>(null)
  // Only a layout the user already has: reading it first would set it up (from past answers) too early.
  useReload(() => void window.watson.getSettings().then((st) => (st.dashboardWidgets?.length ? void window.watson.dashboard().then((t) => setTiles(t.slice(0, 4))) : setTiles([]))), [])
  if (tiles && !tiles.length) return <p className="card-empty">No widgets yet. Add some in Widgets.</p>
  return (
    <div className="today-tiles" aria-label="Widgets">
      {(tiles ?? []).map((t) => (
        <button key={t.widget.id} className="today-tile" data-type={t.widget.kind} onClick={() => (t.widget.kind === 'web' ? window.watson.openWebClip(t.widget.id) : window.watson.openKind(t.widget.kind))}>
          <TileBody kind={t.widget.kind} b={t.block} size="small" k={0.82} look={t.widget.params.look} onSignIn={() => window.watson.openWebClip(t.widget.id)} />
        </button>
      ))}
    </div>
  )
}

/** Your AI team in a line each: who's working, a little worker, a click to open the room. */
function AgentsCard({ s, h, onOpen }: { s: UIState | null; h: HistoryData; onOpen: (t: OpenTab) => void }) {
  const agents = s?.handTo?.length ? s.handTo : (s?.agents ?? [])
  const team = desks(agents, h.jobs, Date.now(), new Set((s?.asks ?? []).filter((a) => a.state === 'open').map((a) => a.agentId)), s?.jobs ?? [], { musicPlaying: Boolean(s?.nowPlaying?.playing) }).slice(0, 5)
  const working = team.filter((d) => d.pose !== 'idle' && d.pose !== 'cheer').length
  return (
    <>
      <CardHead title="AI team" count={working ? `${working} working` : undefined} action="Open room" onAction={() => onOpen('handoffs')} />
      {!team.length ? (
        <p className="card-empty">Turn on your AI apps in Settings → AI apps.</p>
      ) : (
        <ul className="team-list">
          {team.map((d) => (
            <li key={d.id}>
              <button onClick={() => onOpen('handoffs')}>
                <span className="team-worker">
                  <Worker pose={d.pose} activity={d.activity} look={lookOf(d.id, d.name)} live={false} />
                </span>
                <span className="team-text">
                  <b>{d.name}</b>
                  <span>{d.say || (d.enabled ? 'Ready' : 'Turned off')}</span>
                </span>
                {d.today > 0 && <span className="today-count">{d.today}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

function SuggestionCard() {
  const [suggestion, setSuggestion] = useState<string | null | undefined>(undefined)
  useReload(() => void window.watson.brain().then((v) => setSuggestion(v?.profile.suggestions.find((x) => !x.offered)?.text ?? v?.profile.suggestions[0]?.text ?? null)), [])
  if (!suggestion) return <p className="card-empty">{suggestion === null ? 'No suggestion right now: Watson learns more as you use it.' : ''}</p>
  return (
    <button className="today-suggest" onClick={() => window.watson.ask(suggestion.replace(/[?.]$/, '').replace(/^.*?:\s*/, ''))}>
      <Sparkle size={13} />
      <span>{suggestion}</span>
    </button>
  )
}

/** Today's events on a line from the first to the last hour, with "now" marked. */
function TimeStrip({ events, now }: { events: CalEvent[]; now: Date }) {
  const day0 = new Date(now)
  day0.setHours(0, 0, 0, 0)
  const startH = Math.max(0, Math.min(now.getHours(), ...events.map((e) => new Date(e.start).getHours())) - 1)
  const endH = Math.min(24, Math.max(now.getHours() + 2, ...events.map((e) => Math.ceil((e.end - day0.getTime()) / 3_600_000))) + 1)
  const span = (endH - startH) * 3_600_000
  const x = (ms: number) => Math.min(100, Math.max(0, ((ms - day0.getTime() - startH * 3_600_000) / span) * 100))
  const hours = Array.from({ length: endH - startH + 1 }, (_, i) => startH + i).filter((_, i, a) => a.length <= 10 || i % 2 === 0)
  // Each event is at least wide enough for its title; ones that would overlap go on a second line.
  const lanes: number[] = []
  const placed = [...events]
    .sort((a, b) => a.start - b.start)
    .map((e) => {
      const l = x(e.start)
      const width = Math.min(Math.max(x(e.end) - l, 11), 100 - l)
      let lane = lanes.findIndex((end) => end <= l)
      if (lane < 0 || lane > 1) lane = lanes.length < 2 ? lanes.length : lanes.indexOf(Math.min(...lanes))
      lanes[lane] = l + width + 0.6
      return { e, left: l, width, lane }
    })
  const rows = Math.max(1, lanes.length)
  return (
    <section className="today-strip" aria-label="Today's events">
      <div className="strip-track" style={{ height: rows * 42 + 24, '--strip-h': `${rows * 42 + 6}px` } as React.CSSProperties}>
        {hours.map((hh) => (
          <span key={hh} className="strip-hour" style={{ left: `${x(day0.getTime() + hh * 3_600_000)}%` }}>
            {hh === 0 || hh === 24 ? '12a' : hh === 12 ? '12p' : hh > 12 ? `${hh - 12}p` : `${hh}a`}
          </span>
        ))}
        {placed.map(({ e, left: l, width: w, lane }, i) => (
          <div
            key={`${e.start}-${i}`}
            className={`strip-event${e.end < now.getTime() ? ' past' : ''}`}
            style={{ left: `${l}%`, width: `${w}%`, top: lane * 42 + 2, animationDelay: `${i * 0.04}s`, '--c': e.color || 'rgb(var(--accent-rgb))' } as React.CSSProperties}
            title={`${e.title} · ${hm(e.start)}`}
          >
            <b>{e.title}</b>
            <span>{hm(e.start)}</span>
          </div>
        ))}
        <i className="strip-now" style={{ left: `${x(now.getTime())}%` }} aria-hidden />
      </div>
    </section>
  )
}

/** A number that counts up once when it first shows (instantly with Reduce Motion). */
function CountUp({ value, format = (v: number) => String(Math.round(v)) }: { value: number; format?: (v: number) => string }) {
  const [shown, setShown] = useState(0)
  const from = useRef(0)
  useEffect(() => {
    const start = from.current
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || start === value) {
      from.current = value
      return setShown(value)
    }
    const t0 = performance.now()
    let raf = 0
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / 700)
      const eased = 1 - Math.pow(1 - p, 3)
      setShown(start + (value - start) * eased)
      if (p < 1) raf = requestAnimationFrame(tick)
      else from.current = value
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value])
  return <>{format(shown)}</>
}

type UsageDay = { date: string; usd: number; calls: number; planRuns?: number }

/** The last 7 days at a glance: requests, hand-offs (by AI), days in a row, and what the API cost (or plan runs). */
function Insights({ h, now, plan }: { h: HistoryData; now: Date; plan: boolean }) {
  const [usage, setUsage] = useState<UsageDay[]>([])
  useEffect(() => {
    void window.watson.usageDays(7).then(setUsage)
  }, [h.turns.length])
  const dayKey = now.toDateString()
  const days = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) => {
        const d = new Date(dayKey)
        d.setDate(d.getDate() - (6 - i))
        return d
      }),
    [dayKey],
  )
  const key = (ms: number) => new Date(ms).toDateString()
  const perDay = days.map((d) => h.turns.filter((t) => t.you.trim() && key(t.at) === d.toDateString()).length + h.jobs.filter((j) => key(j.at) === d.toDateString()).length)
  const weekStart = days[0].getTime()
  const requests = h.turns.filter((t) => t.you.trim() && t.at >= weekStart).length
  const jobs = h.jobs.filter((j) => j.at >= weekStart)
  const counts = new Map<string, number>()
  for (const j of jobs) counts.set(j.agent, (counts.get(j.agent) ?? 0) + 1)
  const byAgent = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3)
  // Days in a row with at least one request, counting back from today (or yesterday, early in the day).
  const active = new Set(h.turns.filter((t) => t.you.trim()).map((t) => key(t.at)))
  let streak = 0
  const d = new Date(now)
  if (!active.has(d.toDateString())) d.setDate(d.getDate() - 1)
  while (active.has(d.toDateString())) {
    streak++
    d.setDate(d.getDate() - 1)
  }
  const spend = usage.reduce((n, u) => n + u.usd, 0)
  const runs = usage.reduce((n, u) => n + (u.planRuns ?? 0), 0)
  const max = Math.max(1, ...perDay)
  if (!requests && !jobs.length) return null
  return (
    <section className="today-insights" aria-label="This week">
      <div className="stat">
        <b>
          <CountUp value={requests} />
        </b>
        <span>Requests</span>
        <div className="stat-bars" aria-hidden>
          {perDay.map((n, i) => (
            <i key={i} className={i === 6 ? 'today' : ''} style={{ height: `${Math.max(8, (n / max) * 100)}%`, opacity: n ? 1 : 0.35 }} />
          ))}
        </div>
      </div>
      <div className="stat">
        <b>
          <CountUp value={jobs.length} />
        </b>
        <span>Hand-offs</span>
        {byAgent.length > 0 && (
          <div className="stat-agents">
            {byAgent.map(([a, n]) => (
              <span key={a} title={`${a}: ${n}`}>
                <AgentMark name={a} size={14} />
                <em>{n}</em>
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="stat">
        <b>
          <CountUp value={streak} />
        </b>
        <span>{streak === 1 ? 'Day in a row' : 'Days in a row'}</span>
      </div>
      <div className="stat">
        <b>{plan ? <CountUp value={runs} /> : <CountUp value={spend} format={(v) => `$${v.toFixed(v < 1 ? 3 : 2)}`} />}</b>
        <span>{plan ? 'On your Claude plan' : 'API this week'}</span>
      </div>
    </section>
  )
}
