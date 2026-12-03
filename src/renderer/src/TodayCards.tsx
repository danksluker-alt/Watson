// Today's cards (Today.tsx lays them out): what's live, the schedule from the view's calendars, reminders, the inbox,
// your people, what Watson did, modes, widgets, the AI team, the week and a suggestion; plus the moment card when a
// class or meeting is on ("Record it into notes").
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Block, CalEvent, DashKind, DashTile, DelegationData, HistoryData, MailMessage, UIState } from '@shared/types'
import type { Mode } from '@shared/modes'
import { dueLabel, widgetTitle, type Moment } from '@shared/today'
import { desks, lookOf } from '@shared/agentRoom'
import { AgentMark, STATUS } from './widgets/Delegation'
import { TileBody } from './widgets/DashTile'
import { Orb } from './components/Orb'
import { Worker } from './components/Worker'
import { Bell, Calendar, Check, Close, Envelope, Mic, Plus, Sparkle } from './components/Icons'
import { MODE_LINE, type AlertMode } from '@shared/notifyPolicy'

export type OpenTab = 'chat' | 'handoffs' | 'widgets' | 'modes'
export const hm = (ms: number) => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
const isToday = (ms: number, now = new Date()) => new Date(ms).toDateString() === now.toDateString()

/** Seconds left on a timer, as m:ss or h:mm:ss. */
function left(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

/** Reloads on mount, when the dashboard data changes and when the window comes back to the front. */
export function useReload(load: () => void, deps: unknown[]) {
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

export function CardHead({ title, count, action, onAction, dot, icon }: { title: string; count?: number | string; action?: string; onAction?: () => void; dot?: string; icon?: React.ReactNode }) {
  return (
    <header className="card-head">
      {icon && <span className="card-icon">{icon}</span>}
      {dot && !icon && <i className="card-dot" style={{ background: dot }} aria-hidden />}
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

export function NowCard({ s, now, onOpen }: { s: UIState | null; now: Date; onOpen: (t: OpenTab) => void }) {
  const live = (s?.jobs ?? []).filter((j) => !['done', 'failed'].includes(j.status))
  const asks = (s?.asks ?? []).filter((a) => a.state === 'open' || a.state === 'sending')
  const timers = s?.timers ?? []
  const coding = (s?.coding?.sessions ?? []).filter((c) => c.working)
  if (!live.length && !asks.length && !timers.length && !coding.length)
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
      {coding.map((c) => (
        <button key={c.id} className="now-card" onClick={() => onOpen('handoffs')}>
          <AgentMark name={c.kind === 'codex' ? 'ChatGPT' : c.kind === 'claude-code' ? 'Claude' : c.name} size={22} />
          <span className="now-text">
            <b>
              {c.name} · {c.project}
            </b>
            <span>{c.steps?.at(-1)?.text ?? c.task ?? 'Working'}</span>
          </span>
          <span className="now-status">{c.startedAt ? `${Math.max(1, Math.round((now.getTime() - c.startedAt) / 60_000))} min` : 'Working'}</span>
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

/** The class or meeting on now: one tap records it, and the notes come after (the recording card asks how). */
export function MomentCard({ m, s, now, onDismiss }: { m: Moment; s: UIState | null; now: Date; onDismiss: () => void }) {
  if (m.phase === 'after') return <AfterCard m={m} onDismiss={onDismiss} />
  const rec = s?.recording
  const mine = rec && rec.title === m.event.title
  const mins = Math.max(0, Math.round((m.event.end - now.getTime()) / 60_000))
  const what = m.kind === 'class' ? 'class' : 'meeting'
  if (mine) {
    const ms = now.getTime() - rec.startedAt - (rec.pausedMs ?? 0) - (rec.pausedAt ? now.getTime() - rec.pausedAt : 0)
    return (
      <section className={`moment-card recording ${m.kind}`} aria-label={`Recording ${m.event.title}`}>
        <span className="moment-rec" aria-hidden>
          <i />
        </span>
        <div className="moment-text">
          <b>Recording {m.event.title}</b>
          <span>
            {rec.state === 'paused' ? 'Paused' : left(ms)} · {rec.words.toLocaleString()} words so far. Stop when it ends, then pick how you want the notes.
          </span>
        </div>
        <div className="moment-actions">
          {rec.state === 'paused' ? (
            <button className="btn small" onClick={() => window.watson.resumeRecording()}>
              Resume
            </button>
          ) : (
            <button className="btn small" onClick={() => window.watson.pauseRecording()}>
              Pause
            </button>
          )}
          <button className="btn small primary moment-stop" onClick={() => window.watson.finishRecording()}>
            Stop &amp; make notes
          </button>
        </div>
      </section>
    )
  }
  return (
    <section className={`moment-card ${m.kind}`} aria-label={`${m.event.title} is on`}>
      <span className="moment-icon" aria-hidden>
        <Mic size={16} />
      </span>
      <div className="moment-text">
        <b>
          {m.event.title} {m.live ? <em>{mins ? `· ${mins} min left` : '· ending'}</em> : <em>· starts at {hm(m.event.start)}</em>}
        </b>
        <span>
          {m.kind === 'class' ? 'Record the lecture and get the main takeaways in Notes, written by your AI.' : 'Record the room and get what was discussed, decisions and next steps, in Notes.'}
        </span>
      </div>
      <div className="moment-actions">
        <button
          className="moment-go"
          disabled={Boolean(rec)}
          title={rec ? 'Something is already recording' : undefined}
          onClick={() => window.watson.startRecording(m.kind === 'class' ? 'lecture' : 'meeting', m.event.title)}
        >
          <i aria-hidden /> Record {what}
        </button>
        <button className="moment-x" aria-label="Not now" title="Not now" onClick={onDismiss}>
          <Close size={9} />
        </button>
      </div>
    </section>
  )
}

/** A class or meeting just ended: write down the homework or follow-ups while you remember (into School or Work). */
function AfterCard({ m, onDismiss }: { m: Moment; onDismiss: () => void }) {
  const [text, setText] = useState('')
  const [added, setAdded] = useState<string[]>([])
  const [err, setErr] = useState('')
  const list = m.kind === 'class' ? 'School' : 'Work'
  const add = async () => {
    const t = text.trim()
    if (!t) return
    setText('')
    const r = await window.watson.addTodayReminder(t, list)
    if (r.ok) setAdded((a) => [...a, t])
    else setErr(r.error ?? 'Couldn’t add it.')
  }
  return (
    <section className={`moment-card after ${m.kind}`} aria-label={`${m.event.title} just ended`}>
      <span className="moment-icon" aria-hidden>
        <Check size={16} />
      </span>
      <div className="moment-text">
        <b>
          {m.event.title} <em>· just ended</em>
        </b>
        <form
          className="moment-add"
          onSubmit={(e) => {
            e.preventDefault()
            void add()
          }}
        >
          <input
            value={text}
            onChange={(e) => (setText(e.target.value), setErr(''))}
            placeholder={m.kind === 'class' ? 'Any homework? Add it to School…' : 'Any follow-ups? Add them to Work…'}
            aria-label={m.kind === 'class' ? 'Homework' : 'Follow-ups'}
          />
        </form>
        {added.length > 0 && (
          <span className="moment-added">
            <Check size={10} /> Added to {list}: {added.join(', ')}
          </span>
        )}
        {err && <span className="card-err">{err}</span>}
      </div>
      <div className="moment-actions">
        <button className="moment-x" aria-label="Done" title="Done" onClick={onDismiss}>
          <Close size={9} />
        </button>
      </div>
    </section>
  )
}

/** Today's events from the view's calendars on a time line, then what's next. */
export function EventsCard({
  events,
  now,
  calendars,
  onCalendars,
  picker,
  pickerOpen,
}: {
  events: CalEvent[] | null
  now: Date
  calendars: { name: string; color: string }[]
  onCalendars: () => void
  picker?: React.ReactNode
  pickerOpen?: boolean
}) {
  const timed = (events ?? []).filter((e) => !e.allDay)
  const allDay = (events ?? []).filter((e) => e.allDay)
  const next = timed.filter((e) => e.end > now.getTime()).slice(0, 4)
  return (
    <>
      <header className="card-head">
        <span className="card-icon">
          <Calendar size={12} />
        </span>
        <h3>Schedule</h3>
        {next.length > 0 && <span className="today-count">{next.length} ahead</span>}
        <button className={`cal-dots${pickerOpen ? ' on' : ''}`} onClick={onCalendars} title="Which calendars this view shows" aria-label="Choose calendars" aria-expanded={Boolean(pickerOpen)}>
          {calendars.slice(0, 5).map((c) => (
            <i key={c.name} style={{ background: c.color }} />
          ))}
          <span>Calendars</span>
        </button>
      </header>
      {pickerOpen && picker}
      {events === null ? (
        <div className="card-skeleton" aria-hidden />
      ) : !events.length ? (
        <p className="card-empty">Nothing on these calendars today.</p>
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
                <li key={`${e.start}-${i}`} style={{ '--c': e.color || 'rgb(var(--accent-rgb))' } as React.CSSProperties} title={e.calendar}>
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
export function RemindersCard({ list, now, editing, onOverdue }: { list?: string; now: Date; editing: boolean; onOverdue?: (n: number) => void }) {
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
  useEffect(() => {
    if (items && !list) onOverdue?.(overdue)
  }, [items, list, overdue, onOverdue])
  return (
    <>
      <CardHead title={list ?? 'Reminders'} dot={items?.[0]?.color ?? '#ff9f0a'} count={items ? items.length : undefined} />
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
                <button
                  className="rem-check"
                  role="checkbox"
                  aria-checked={done}
                  aria-label={`Check off ${r.title}`}
                  onClick={() => !done && void tick(r)}
                  disabled={editing}
                  style={{ '--c': r.color } as React.CSSProperties}
                >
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

const ago = (ms: number, now: number) => {
  const m = Math.round((now - ms) / 60_000)
  if (m < 60) return `${Math.max(1, m)}m`
  if (m < 24 * 60) return `${Math.round(m / 60)}h`
  return new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

/** Your newest mail (from Mail: iCloud, Gmail, Outlook… whatever accounts Mail has), unread first. */
export function InboxCard({ now, onUnread }: { now: Date; onUnread?: (n: number) => void }) {
  const [mail, setMail] = useState<{ unread: number; messages: MailMessage[] } | null>(null)
  const [err, setErr] = useState('')
  useReload(
    () =>
      void window.watson
        .dashPreview('mail', {})
        .then((b: Block | null) => {
          const m = b?.type === 'mail' ? b.data : { unread: 0, messages: [] }
          setMail(m)
          onUnread?.(m.unread)
        })
        .catch((e: unknown) => setErr(e instanceof Error ? e.message : 'Mail couldn’t be read.')),
    [],
  )
  const msgs = [...(mail?.messages ?? [])].sort((a, b) => Number(Boolean(b.unread)) - Number(Boolean(a.unread)) || b.date - a.date).slice(0, 5)
  return (
    <>
      <CardHead title="Inbox" icon={<Envelope size={12} />} count={mail?.unread ? `${mail.unread} unread` : undefined} action="Mail" onAction={() => window.watson.openKind('mail')} />
      {err ? (
        <p className="card-empty">{err}</p>
      ) : mail === null ? (
        <div className="card-skeleton" aria-hidden />
      ) : !msgs.length ? (
        <p className="card-empty">Inbox zero. Nothing new.</p>
      ) : (
        <ul className="inbox-list">
          {msgs.map((m) => (
            <li key={m.id}>
              <button className={m.unread ? 'unread' : ''} onClick={() => window.watson.openExternal(`message://%3c${encodeURIComponent(m.id)}%3e`)} title={m.subject}>
                <span className="inbox-avatar" aria-hidden style={{ '--h': `${[...m.sender].reduce((n, c) => n + c.charCodeAt(0), 0) % 360}` } as React.CSSProperties}>
                  {m.sender.trim()[0]?.toUpperCase() ?? '?'}
                </span>
                <span className="inbox-text">
                  <b>{m.sender}</b>
                  <span>{m.subject || m.snippet}</span>
                </span>
                <time>{ago(m.date, now.getTime())}</time>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

type AlertsData = Awaited<ReturnType<typeof window.watson.alerts>>

/** A bell with a slash: a muted place. */
export function BellOff({ size = 12 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M6 16V11a6 6 0 0 1 9.5-4.9M18 11v5l1.5 2h-15" />
      <path d="M10 20.5a2 2 0 0 0 4 0M4 4l16 16" />
    </svg>
  )
}

/**
 * Notifications: one switch (pop up on the pill, or stay quiet), the places they came from with a mute each, and the
 * newest ones (a click opens it). The rules for what pops up are in shared/notifyPolicy.ts; macOS still shows its own.
 */
export function AlertsCard({ mode, onMode, changed, now }: { mode: AlertMode; onMode: (m: AlertMode) => void; changed?: number; now: Date }) {
  const [d, setD] = useState<AlertsData | null>(null)
  const load = useCallback(() => void window.watson.alerts().then(setD).catch(() => setD({ sources: [], recent: [] })), [])
  useReload(load, [changed])
  // A tap shows at once; the main process saves it and the next load agrees.
  const toggle = (id: string, m: boolean) => {
    window.watson.muteAlerts(id, m)
    setD((v) => v && { ...v, sources: v.sources.map((x) => (x.id === id ? { ...x, muted: m } : x)) })
  }
  const on = mode === 'on'
  return (
    <>
      <header className="card-head">
        <span className="card-icon">{on ? <Bell size={12} /> : <BellOff size={12} />}</span>
        <h3>Notifications</h3>
        <button
          role="switch"
          aria-checked={on}
          aria-label={on ? 'Notifications on the pill: on' : 'Notifications on the pill: off'}
          title={on ? 'Turn off: nothing pops up' : 'Turn on: messages from people pop up'}
          className={`toggle alerts-switch${on ? ' on' : ''}`}
          onClick={() => onMode(on ? 'off' : 'on')}
        />
      </header>
      <p className="alerts-line">{MODE_LINE[mode]}</p>
      {d === null ? (
        <div className="card-skeleton" aria-hidden />
      ) : (
        <>
          {d.sources.length > 0 && (
            <div className="alert-sources" aria-label="Where they come from">
              {d.sources.map((x) => {
                const m = x.muted
                return (
                  <button
                    key={x.id}
                    className={`alert-source${m ? ' muted' : ''}`}
                    data-source={x.id}
                    aria-pressed={!m}
                    title={m ? `${x.label} is muted: tap to let it pop up` : `Mute ${x.label}`}
                    onClick={() => toggle(x.id, !m)}
                  >
                    <AgentMark name={`src:${x.id}|${x.label}`} size={16} />
                    <span>{x.label}</span>
                    {m ? <BellOff size={11} /> : x.count > 0 && <b>{x.count}</b>}
                  </button>
                )
              })}
            </div>
          )}
          {d.recent.length ? (
            <ul className="inbox-list alert-list">
              {d.recent.slice(0, 4).map((x) => (
                <li key={x.key}>
                  <button className={x.shown ? '' : 'held'} onClick={() => window.watson.openAlert(x.key)} title={`Open in ${x.label}`}>
                    <AgentMark name={`src:${x.source}|${x.label}`} size={26} />
                    <span className="inbox-text">
                      <b>{x.from || x.label}</b>
                      <span>{x.text || x.label}</span>
                    </span>
                    <time>{ago(x.at, now.getTime())}</time>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="card-empty">Nothing in the last two hours.</p>
          )}
        </>
      )}
    </>
  )
}

type PersonView = { name: string; found: boolean; full?: string; phone?: boolean; email?: boolean; photo?: string }

/** Your favorite people: a tap opens a little message box (Watson shows the message for your OK before sending). */
export function PeopleCard({
  people,
  editing,
  onAdd,
  onRemove,
  find = 0,
}: {
  people: string[]
  editing: boolean
  onAdd: (name: string) => void
  onRemove: (name: string) => void
  /** Bumped by the setup's "Your people": the card scrolls into view with its search open. */
  find?: number
}) {
  const [info, setInfo] = useState<PersonView[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const [msg, setMsg] = useState('')
  const [sent, setSent] = useState('')
  const [adding, setAdding] = useState(false)
  const [q, setQ] = useState('')
  const [found, setFound] = useState<{ name: string; detail: string }[]>([])
  const box = useRef<HTMLInputElement>(null)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!find) return
    setAdding(true)
    // After the frame lays out (the card may have just been added): bring it into view.
    requestAnimationFrame(() => root.current?.closest('.today-card2')?.scrollIntoView({ behavior: 'smooth', block: 'center' }))
  }, [find])
  const key = people.join('|')
  useEffect(() => {
    if (!people.length) return setInfo([])
    void window.watson.todayPeople(people).then(setInfo)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  useEffect(() => {
    if (!adding || q.trim().length < 2) return setFound([])
    const t = setTimeout(() => void window.watson.findPeople(q).then(setFound), 220)
    return () => clearTimeout(t)
  }, [q, adding])
  useEffect(() => {
    if (open) box.current?.focus()
  }, [open])
  const send = () => {
    const t = msg.trim()
    if (!open || !t) return
    window.watson.ask(`Text ${open}: ${t}`)
    setSent(`Watson will show it to you before it goes to ${open}.`)
    setMsg('')
    setOpen(null)
    setTimeout(() => setSent(''), 4000)
  }
  const shown = people.map((n) => info.find((i) => i.name === n) ?? { name: n, found: true })
  return (
    <>
      <CardHead title="People" icon={<span className="people-glyph" aria-hidden />} />
      <div className="people-row" ref={root}>
        {shown.map((p) => (
          <div key={p.name} className={`person${open === p.name ? ' on' : ''}${p.found ? '' : ' missing'}`}>
            <button
              className="person-btn"
              onClick={() => (editing ? undefined : setOpen(open === p.name ? null : p.name))}
              title={p.found ? `Message ${p.full ?? p.name}` : `${p.name} isn’t in Contacts`}
              aria-label={`Message ${p.name}`}
            >
              <span className="person-face" style={{ '--h': `${[...p.name].reduce((n, c) => n + c.charCodeAt(0), 0) % 360}` } as React.CSSProperties}>
                {p.photo ? <img src={p.photo} alt="" /> : p.name.trim()[0]?.toUpperCase()}
              </span>
              <span className="person-name">{p.name.split(' ')[0]}</span>
            </button>
            {editing && (
              <button className="person-x" aria-label={`Remove ${p.name}`} onClick={() => onRemove(p.name)}>
                <Close size={7} />
              </button>
            )}
          </div>
        ))}
        {people.length < 8 && (
          <button className="person-add" onClick={() => setAdding(!adding)} aria-expanded={adding} aria-label="Add a person" title="Add a person">
            <span className="person-face add">
              <Plus size={12} />
            </span>
            <span className="person-name">Add</span>
          </button>
        )}
      </div>
      {adding && (
        <div className="people-find">
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search your contacts…"
            aria-label="Search your contacts"
            onKeyDown={(e) => e.key === 'Escape' && setAdding(false)}
          />
          {found.map((f) => (
            <button
              key={f.name}
              onClick={() => {
                onAdd(f.name)
                setAdding(false)
                setQ('')
              }}
            >
              <b>{f.name}</b>
              <span>{f.detail}</span>
            </button>
          ))}
          {q.trim().length >= 2 && !found.length && <p className="card-empty">No one by that name in Contacts.</p>}
        </div>
      )}
      {open && (
        <form
          className="people-msg"
          onSubmit={(e) => {
            e.preventDefault()
            send()
          }}
        >
          <input
            ref={box}
            value={msg}
            onChange={(e) => setMsg(e.target.value)}
            placeholder={`Message ${open}…`}
            aria-label={`Message ${open}`}
            onKeyDown={(e) => e.key === 'Escape' && setOpen(null)}
          />
          <button className="btn small primary" disabled={!msg.trim()}>
            Send
          </button>
        </form>
      )}
      {!people.length && !adding && <p className="card-empty">Add the people you talk to most.</p>}
      {sent && (
        <p className="people-sent">
          <Check size={10} /> {sent}
        </p>
      )}
    </>
  )
}

export function DoneCard({ h, now, onOpen }: { h: HistoryData; now: Date; onOpen: (t: OpenTab) => void }) {
  const done = useMemo(() => {
    const turns = h.turns.filter((t) => isToday(t.at, now) && t.you.trim()).map((t) => ({ at: t.at, what: t.title || t.you, agent: '' }))
    const jobs = h.jobs.filter((j) => isToday(j.at, now) && j.status === 'done').map((j) => ({ at: j.at, what: j.prompt, agent: j.agent }))
    return [...turns, ...jobs].sort((a, b) => b.at - a.at)
  }, [h, now])
  return (
    <div className="today-done">
      <CardHead title="Done for you" icon={<Check size={11} />} count={done.length || undefined} action={done.length > 6 ? `${done.length - 6} more` : undefined} onAction={() => onOpen('chat')} />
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

/** Modes: start or stop one with a click; "All modes" opens the full list (make, share, import). */
export function ModesCard({ s, onOpen }: { s: UIState | null; onOpen: (t: OpenTab) => void }) {
  const [list, setList] = useState<Mode[]>([])
  useEffect(() => {
    const load = () => void window.watson.modes().then((r) => setList(r.modes))
    load()
    return window.watson.onModes(load)
  }, [])
  const on = s?.mode?.id ?? null
  return (
    <>
      <CardHead title="Modes" icon={<Sparkle size={11} />} action="All modes" onAction={() => onOpen('modes')} />
      <div className="mode-chips">
        {list.map((m) => {
          const isOn = on === m.id
          return (
            <button
              key={m.id}
              className={`mode-chip${isOn ? ' on' : ''}`}
              style={{ ['--mode' as string]: m.color }}
              title={m.description}
              aria-pressed={isOn}
              onClick={() => (isOn ? window.watson.stopMode() : window.watson.startMode(m.id))}
              data-mode-id={m.id}
            >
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

/** One widget as its own card (weather, a clock, a stock…), drawn like the dashboard's; a click opens its app. */
export function WidgetCard({ w }: { w: { kind: string; params: Record<string, string> } }) {
  const [b, setB] = useState<Block | null>(null)
  const kind = w.kind as DashKind
  const key = JSON.stringify(w)
  const load = useCallback(
    () =>
      void window.watson
        .dashPreview(kind, w.params)
        .then(setB)
        .catch(() => setB(null)),
    [key],
  )
  useReload(load, [load])
  // Live ones refresh every minute; weather and stocks every ten.
  useEffect(() => {
    const t = setInterval(load, ['timers', 'nowPlaying', 'battery', 'clock'].includes(kind) ? 60_000 : 600_000)
    return () => clearInterval(t)
  }, [load, kind])
  return (
    <button className="today-widget" data-type={kind} onClick={() => window.watson.openKind(kind)} title={widgetTitle(w)}>
      <TileBody kind={kind} b={b} size="medium" k={1} />
    </button>
  )
}

export function WidgetsCard({ onOpen }: { onOpen: (t: OpenTab) => void }) {
  const [tiles, setTiles] = useState<DashTile[] | null>(null)
  // Only a layout the user already has: reading it first would set it up (from past answers) too early.
  useReload(() => void window.watson.getSettings().then((st) => (st.dashboardWidgets?.length ? void window.watson.dashboard().then((t) => setTiles(t.slice(0, 4))) : setTiles([]))), [])
  if (tiles && !tiles.length)
    return (
      <div className="card-cta">
        <span>Weather, stocks, a clock, any website: your widgets show here.</span>
        <button className="btn small" onClick={() => onOpen('widgets')}>
          Add widgets
        </button>
      </div>
    )
  return (
    <div className="today-tiles" aria-label="Widgets">
      {(tiles ?? []).map((t) => (
        <button
          key={t.widget.id}
          className="today-tile"
          data-type={t.widget.kind}
          onClick={() => (t.widget.kind === 'web' ? window.watson.openWebClip(t.widget.id) : window.watson.openKind(t.widget.kind))}
        >
          <TileBody kind={t.widget.kind} b={t.block} size="small" k={0.82} look={t.widget.params.look} onSignIn={() => window.watson.openWebClip(t.widget.id)} />
        </button>
      ))}
    </div>
  )
}

/** Your AI team in a line each: who's working (your own coding sessions too), a click opens the room. */
export function AgentsCard({ s, h, onOpen }: { s: UIState | null; h: HistoryData; onOpen: (t: OpenTab) => void }) {
  const agents = s?.handTo?.length ? s.handTo : (s?.agents ?? [])
  const team = desks(agents, h.jobs, Date.now(), new Set((s?.asks ?? []).filter((a) => a.state === 'open').map((a) => a.agentId)), s?.jobs ?? [], {
    musicPlaying: Boolean(s?.nowPlaying?.playing),
    coding: s?.coding?.sessions,
  }).slice(0, 5)
  const working = team.filter((d) => d.pose !== 'idle' && d.pose !== 'cheer').length
  return (
    <>
      <CardHead title="AI team" icon={<span className="team-glyph" aria-hidden />} count={working ? `${working} working` : undefined} action="Open room" onAction={() => onOpen('handoffs')} />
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
                  <span>{d.fromCoding && d.coding?.[0] ? `${d.coding[0].name} · ${d.coding[0].project}` : d.say || (d.enabled ? 'Ready' : 'Turned off')}</span>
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

export function SuggestionCard() {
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
            title={`${e.title} · ${hm(e.start)}${e.calendar ? ` · ${e.calendar}` : ''}`}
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
export function Insights({ h, now, plan }: { h: HistoryData; now: Date; plan: boolean }) {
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
  if (!requests && !jobs.length) return <p className="card-empty">Your week shows here once you’ve asked Watson a few things.</p>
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
