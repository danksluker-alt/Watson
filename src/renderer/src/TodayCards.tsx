// Today's cards (Today.tsx lays them out): what's live, the schedule from the view's calendars, reminders, the inbox,
// your people, what Watson did, widgets, the AI team and the week; plus the moment card when a
// class or meeting is on ("Record it into notes").
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Block, DashKind, DashTile, DelegationData, HistoryData, MailMessage, TileSize, UIState } from '@shared/types'
import type { Mode } from '@shared/modes'
import { dueLabel, widgetTitle, type Moment, type TodayCard } from '@shared/today'
import { desks, drivingFrom, lookOf } from '@shared/agentRoom'
import { AgentMark, STATUS } from './widgets/Delegation'
import { TileActions, TileBody } from './widgets/DashTile'
import { Orb } from './components/Orb'
import { Worker } from './components/Worker'
import { Check, Close, Envelope, Mic, Plus, Sparkle } from './components/Icons'
import { AnimatePresence, motion } from 'motion/react'
import { play } from './sounds'
import { DuePicker } from './DuePicker'
import { dueLabel as whenLabel, dueOf, dueString, parseDueText, type Due } from '@shared/reminderDue'

export type OpenTab = 'chat' | 'handoffs' | 'widgets' | 'modes' | 'partners'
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
          onClick={() => window.watson.askRecording(m.event.title, m.kind === 'class' ? 'lecture' : 'meeting')}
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
  const busy = useRef(false)
  const add = async () => {
    const t = text.trim()
    if (!t || busy.current) return
    busy.current = true
    setErr('')
    const r = await window.watson.addTodayReminder(t, list).finally(() => (busy.current = false))
    // Words stay in the box until the reminder is really saved, so a refusal never loses them.
    if (r.ok) {
      setText((now) => (now.trim() === t ? '' : now))
      setAdded((a) => [...a, t])
    } else setErr(r.error ?? 'Couldn’t add it.')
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

// The Schedule card (day bar + agenda you can edit in place) lives in Schedule.tsx.
export { EventsCard } from './Schedule'

type Rem = { id: string; title: string; due?: number; list: string; color: string }

/** A calendar page with a small clock: "pick a date and time". */
const CalendarClock = () => (
  <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" aria-hidden>
    <path d="M7 13.2H3.6a1.6 1.6 0 0 1-1.6-1.6V4.6A1.6 1.6 0 0 1 3.6 3h7.8A1.6 1.6 0 0 1 13 4.6v1.6M2 6.4h11M5.2 1.8v2.4M9.8 1.8v2.4" />
    <circle cx="11.6" cy="11.6" r="3" />
    <path d="M11.6 10.2v1.5l.9.7" />
  </svg>
)

/** Open reminders (one list or all), soonest first: tick one off, or add one at the bottom. */
export function RemindersCard({ list, now, editing, onOverdue }: { list?: string; now: Date; editing: boolean; onOverdue?: (n: number) => void }) {
  const [items, setItems] = useState<Rem[] | null>(null)
  const [note, setNote] = useState<string | undefined>()
  const [all, setAll] = useState(false)
  const [ticking, setTicking] = useState<Set<string>>(new Set())
  const [text, setText] = useState('')
  const [err, setErr] = useState('')
  // When the next one is due: picked in the date picker, else read from the words ("…tomorrow at 5pm").
  const [due, setDue] = useState<Due | null>(null)
  // Which date picker is open: 'add' (the new one) or a reminder's id.
  const [picking, setPicking] = useState<string | null>(null)
  const typed = useMemo(() => parseDueText(text), [text])
  const box = useRef<HTMLInputElement>(null)
  const nextDue = due ?? typed.due
  // What you just added stays at the top (a long list sorted by date would hide one with no date at the end).
  const [added, setAdded] = useState<string[]>([])
  // Rows still celebrating stay in place through a reload (checking one off makes Calendar report a change at once).
  const celebrating = useRef<Set<string>>(new Set())
  const load = useCallback(() => {
    void window.watson.todayReminders(list).then((r) => {
      setItems((prev) => {
        const next = [...r.items]
        prev?.forEach((x, i) => {
          if (celebrating.current.has(x.id) && !next.some((y) => y.id === x.id)) next.splice(Math.min(i, next.length), 0, x)
        })
        return next
      })
      setNote(r.note)
    })
  }, [list])
  useReload(load, [load])

  const tick = async (r: Rem) => {
    setTicking((t) => new Set(t).add(r.id))
    celebrating.current.add(r.id)
    const res = await window.watson.completeReminder(r.title, r.id)
    // A soft "done" in Watson's own sound style once it really is done (off when Sounds is off).
    if (res.ok) {
      setErr('')
      void window.watson.getSettings().then((st) => st.sounds && play('check', st.soundStyle ?? 'chirps')).catch(() => {})
      // That was the last one due today (or overdue): Watson cheers.
      const end = new Date(now)
      end.setHours(23, 59, 59, 999)
      const today = (x: Rem) => x.due !== undefined && x.due <= end.getTime()
      if (today(r) && !items?.some((x) => x.id !== r.id && today(x) && !ticking.has(x.id))) window.watson.allDone()
    }
    if (!res.ok) {
      celebrating.current.delete(r.id)
      setErr(res.error ?? 'Couldn’t check it off.')
      setTicking((t) => {
        const n = new Set(t)
        n.delete(r.id)
        return n
      })
      return
    }
    // The celebration plays (the check draws, sparks, a glow, the words crossed out), then the row folds away.
    setTimeout(() => {
      celebrating.current.delete(r.id)
      setItems((xs) => xs?.filter((x) => x.id !== r.id) ?? xs)
      load()
    }, 1150)
  }
  const adding = useRef(false)
  const add = async () => {
    if (!text.trim() || adding.current) return
    adding.current = true
    // A date picked by hand keeps the words as typed; a date read from the words leaves them out of the title.
    const t = due ? text.trim() : typed.title
    const when = due ?? typed.due
    const typedNow = text
    setPicking(null)
    const res = await window.watson.addTodayReminder(t, list, when ? dueString(when) : undefined).finally(() => (adding.current = false))
    // The words and the date stay until it's really saved, so a refusal never loses them.
    if (!res.ok) setErr(res.error ?? 'Couldn’t add it.')
    else {
      setText((now) => (now === typedNow ? '' : now))
      setDue(null)
      setAdded((a) => [t.toLowerCase(), ...a].slice(0, 5))
    }
    load()
  }
  const reschedule = async (r: Rem, d: Due | null) => {
    setPicking(null)
    setItems((xs) => xs?.map((x) => (x.id === r.id ? { ...x, due: d ? new Date(`${d.date}T${d.time ?? '09:00'}`).getTime() : undefined } : x)) ?? xs)
    const res = await window.watson.setReminderDue(r.id, d ? dueString(d) : null)
    if (!res.ok) setErr(res.error ?? 'Couldn’t change the date.')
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
          <AnimatePresence initial={false}>
          {shown.map((r) => {
            const d = r.due ? dueLabel(r.due, now.getTime()) : null
            const done = ticking.has(r.id)
            return (
              <motion.li
                key={r.id}
                layout="position"
                className={`${done ? 'done' : ''}${isNew(r) ? ' fresh' : ''}${picking === r.id ? ' picking' : ''}`}
                style={{ '--c': r.color } as React.CSSProperties}
                // Folds away once it's done: fades, slides a touch and closes its height.
                exit={{ opacity: 0, height: 0, paddingTop: 0, paddingBottom: 0, x: 12, transition: { duration: 0.34, ease: [0.4, 0, 0.2, 1] } }}
                transition={{ layout: { type: 'spring', visualDuration: 0.32, bounce: 0.1 } }}
              >
                <button
                  className="rem-check"
                  role="checkbox"
                  aria-checked={done}
                  aria-label={`Check off ${r.title}`}
                  onClick={() => !done && void tick(r)}
                  disabled={editing}
                >
                  <i />
                  <svg className="rem-tick" viewBox="0 0 12 12" aria-hidden>
                    <path d="M2.6 6.3l2.3 2.3 4.6-5" />
                  </svg>
                  {done && (
                    <span className="rem-burst" aria-hidden>
                      {Array.from({ length: 8 }, (_, i) => (
                        <i key={i} style={{ '--a': `${i * 45 + 22}deg` } as React.CSSProperties} />
                      ))}
                    </span>
                  )}
                </button>
                <span className="rem-text">
                  <b>
                    {r.title}
                    {isNew(r) && <i className="rem-fresh">Added</i>}
                  </b>
                  {(d || !list || !editing) && (
                    <span className={d?.overdue ? 'overdue' : d?.soon ? 'soon' : ''}>
                      {!editing && !done ? (
                        <button type="button" className={`rem-when${d ? '' : ' empty'}`} onClick={() => setPicking(picking === r.id ? null : r.id)} aria-label={d ? `Change when: ${d.text}` : `Add a date to ${r.title}`} aria-expanded={picking === r.id}>
                          {d ? d.text : 'Add date'}
                        </button>
                      ) : (
                        d?.text
                      )}
                      {!list && r.list ? `${d ? ' · ' : ''}${r.list}` : ''}
                    </span>
                  )}
                </span>
                <AnimatePresence>
                  {picking === r.id && <DuePicker key="pick" value={dueOf(r.due)} onPick={(x) => void reschedule(r, x)} onClose={() => setPicking(null)} />}
                </AnimatePresence>
              </motion.li>
            )
          })}
          </AnimatePresence>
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
          <input ref={box} value={text} onChange={(e) => (setText(e.target.value), setErr(''))} placeholder={`Add to ${list ?? 'Reminders'}…`} aria-label={`Add to ${list ?? 'Reminders'}`} />
          <AnimatePresence initial={false}>
            {nextDue && (
              <motion.span
                key="chip"
                className={`rem-due-chip${due ? '' : ' read'}`}
                initial={{ opacity: 0, scale: 0.85 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.85 }}
                transition={{ type: 'spring', visualDuration: 0.22, bounce: 0.2 }}
              >
                <button type="button" onClick={() => setPicking(picking === 'add' ? null : 'add')} title={due ? 'Change when' : 'Read from what you typed: click to change'}>
                  {whenLabel(nextDue)}
                </button>
                {due && (
                  <button type="button" className="x" aria-label="No date" onClick={() => setDue(null)}>
                    <Close size={8} />
                  </button>
                )}
              </motion.span>
            )}
          </AnimatePresence>
          <button type="button" className={`rem-due-btn${picking === 'add' ? ' on' : ''}`} aria-label="Pick a date and time" title="Pick a date and time" aria-expanded={picking === 'add'} onClick={() => setPicking(picking === 'add' ? null : 'add')}>
            <CalendarClock />
          </button>
        </form>
      )}
      <AnimatePresence>
        {!editing && picking === 'add' && (
          <DuePicker
            key="pick-add"
            value={nextDue}
            onPick={(x) => {
              // A date read from the words and then changed here: the words leave the title, the pick wins.
              if (!due && typed.due) setText(typed.title)
              setDue(x)
              setPicking(null)
              box.current?.focus()
            }}
            onClose={() => setPicking(null)}
          />
        )}
      </AnimatePresence>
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
          setErr('')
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

/** A bell with a slash: a muted place. */
export function BellOff({ size = 12 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M6 16V11a6 6 0 0 1 9.5-4.9M18 11v5l1.5 2h-15" />
      <path d="M10 20.5a2 2 0 0 0 4 0M4 4l16 16" />
    </svg>
  )
}

type PersonView = { name: string; found: boolean; full?: string; phone?: boolean; email?: boolean; photo?: string }
type AutoPerson = { id: string; name: string; photo?: string; line: string }
type PeopleSort = 'top' | 'recent'

/** Your people: who you text most (or most lately), read from Messages, plus anyone you pinned. A tap opens their chat. */
export function PeopleCard({
  people,
  editing,
  onAdd,
  onRemove,
  find = 0,
  sort = 'top',
  onSort,
}: {
  people: string[]
  editing: boolean
  onAdd: (name: string) => void
  onRemove: (name: string) => void
  /** Bumped by the setup's "Your people": the card scrolls into view with its search open. */
  find?: number
  sort?: PeopleSort
  onSort?: (s: PeopleSort) => void
}) {
  const [info, setInfo] = useState<PersonView[]>([])
  const [auto, setAuto] = useState<{ access: 'ok' | 'denied' | 'none'; people: AutoPerson[] } | null>(null)
  const [adding, setAdding] = useState(false)
  const [q, setQ] = useState('')
  const [found, setFound] = useState<{ name: string; detail: string }[]>([])
  const [missed, setMissed] = useState('')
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
    let live = true
    const load = (fresh = false) => void window.watson.autoPeople(sort, fresh).then((a: typeof auto) => live && setAuto(a))
    load()
    // Back from System Settings with Full Disk Access on: read again.
    const onFocus = () => auto?.access === 'denied' && load(true)
    window.addEventListener('focus', onFocus)
    return () => {
      live = false
      window.removeEventListener('focus', onFocus)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sort, auto?.access])
  useEffect(() => {
    if (!adding || q.trim().length < 2) return setFound([])
    const t = setTimeout(() => void window.watson.findPeople(q).then(setFound), 220)
    return () => clearTimeout(t)
  }, [q, adding])
  const pinned = people.map((n) => info.find((i) => i.name === n) ?? { name: n, found: true })
  const pinnedNames = new Set(pinned.flatMap((p) => [p.name.toLowerCase(), (p.full ?? p.name).toLowerCase()]))
  const autoShown = (auto?.people ?? []).filter((p) => !pinnedNames.has(p.name.toLowerCase())).slice(0, Math.max(0, 8 - pinned.length))
  const open = async (who: { id?: string; name: string }) => {
    if (editing) return
    const ok = await window.watson.openPerson(who)
    if (!ok) {
      setMissed(`No number or address for ${who.name.split(' ')[0]} in Contacts.`)
      setTimeout(() => setMissed(''), 3500)
    }
  }
  const face = (name: string, photo?: string) => (
    <span className="person-face" style={{ '--h': `${[...name].reduce((n, c) => n + c.charCodeAt(0), 0) % 360}` } as React.CSSProperties}>
      {photo ? <img src={photo} alt="" /> : name.trim()[0]?.toUpperCase()}
    </span>
  )
  const hasAuto = auto?.access === 'ok' && (auto.people.length > 0 || sort === 'recent')
  return (
    <>
      <header className="card-head">
        <span className="card-icon">
          <span className="people-glyph" aria-hidden />
        </span>
        <h3>People</h3>
        {hasAuto && onSort && (
          <div className="people-sort" role="radiogroup" aria-label="Order people by">
            {(['top', 'recent'] as const).map((k) => (
              <button key={k} role="radio" aria-checked={sort === k} className={sort === k ? 'on' : ''} onClick={() => onSort(k)}>
                {k === 'top' ? 'Most' : 'Recent'}
              </button>
            ))}
          </div>
        )}
      </header>
      <div className="people-row" ref={root}>
        {pinned.map((p) => (
          <div key={`pin:${p.name}`} className={`person${p.found ? '' : ' missing'}`}>
            <button
              className="person-btn"
              onClick={() => void open({ name: p.full ?? p.name })}
              title={p.found ? `Open your chat with ${p.full ?? p.name}` : `${p.name} isn’t in Contacts`}
              aria-label={`Open your chat with ${p.name}`}
            >
              {face(p.name, p.photo)}
              <span className="person-name">{p.name.split(' ')[0]}</span>
            </button>
            {editing && (
              <button className="person-x" aria-label={`Remove ${p.name}`} onClick={() => onRemove(p.name)}>
                <Close size={7} />
              </button>
            )}
          </div>
        ))}
        {autoShown.map((p) => (
          <div key={`auto:${p.id}`} className="person auto" data-person={p.id}>
            <button className="person-btn" onClick={() => void open({ id: p.id, name: p.name })} title={`${p.name} · ${p.line}`} aria-label={`Open your chat with ${p.name}`}>
              {face(p.name, p.photo)}
              <span className="person-name">{p.name.split(' ')[0]}</span>
            </button>
          </div>
        ))}
        {pinned.length + autoShown.length < 8 && (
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
      {auto?.access === 'denied' && (
        <div className="people-allow">
          <p>Let Watson see who you text most. It reads only names and times, never your messages.</p>
          <button className="glass-btn" onClick={() => window.watson.todayOpen('fullDisk')}>
            Allow Full Disk Access
          </button>
        </div>
      )}
      {auto?.access !== 'denied' && !pinned.length && !autoShown.length && !adding && <p className="card-empty">Add the people you talk to most.</p>}
      {missed && <p className="people-sent missed">{missed}</p>}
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

/** One widget as its own card, drawn like the dashboard's at the look you chose: Small (a square quarter of the row),
 *  Medium (half, one cell high), Large (half, two cells high) or Wide (the whole row). It scales with the page. A click
 *  opens its app (a website widget opens its page; a note opens that note). */
export function WidgetCard({ c, editing }: { c: TodayCard; editing?: boolean }) {
  const w = c.widget!
  const [b, setB] = useState<Block | null>(null)
  const kind = w.kind as DashKind
  const tile: TileSize = c.tile ?? (c.size === 'quarter' ? 'small' : 'medium')
  const key = JSON.stringify(w)
  const clip = w.params.clip
  const load = useCallback(
    () =>
      void (kind === 'web' ? (clip ? window.watson.refreshWidget(clip) : Promise.resolve(null)) : window.watson.dashPreview(kind, w.params))
        .then((x) => x && setB(x))
        .catch(() => undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  )
  useReload(load, [load])
  // Refresh from the card's menu.
  useEffect(() => {
    const on = (e: Event) => (e as CustomEvent<string>).detail === c.id && load()
    window.addEventListener('today:refresh', on)
    return () => window.removeEventListener('today:refresh', on)
  }, [load, c.id])
  // Now playing follows the pill: a new song or play/pause (what main read back from the player) reloads it at once.
  useEffect(() => {
    if (kind !== 'nowPlaying') return
    let last = ''
    return window.watson.onState((st) => {
      const np = st.nowPlaying
      const k = np ? `${np.app}|${np.title}|${np.playing}` : ''
      if (k === last) return
      const first = last === '' && k !== ''
      last = k
      if (!first) load()
    })
  }, [kind, load])
  // Live ones refresh every minute; weather, stocks and websites every ten.
  useEffect(() => {
    const t = setInterval(load, ['timers', 'nowPlaying', 'battery', 'clock'].includes(kind) ? 60_000 : 600_000)
    return () => clearInterval(t)
  }, [load, kind])
  // The cell it's drawn on, from the card's own width: a quarter is one cell; a half two; a wide card four.
  const [width, setWidth] = useState(0)
  const ro = useRef<ResizeObserver | null>(null)
  const ref = useCallback((el: HTMLDivElement | null) => {
    ro.current?.disconnect()
    if (!el) return
    ro.current = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    ro.current.observe(el)
  }, [])
  const GAP = 14
  const cols = c.size === 'quarter' ? 1 : c.size === 'half' ? 2 : 4
  const cell = width ? (width - GAP * (cols - 1)) / cols : 150
  const height = tile === 'large' ? cell * 2 + GAP : cell
  const k = Math.max(0.62, Math.min(1.25, cell / 150))
  const open = () => {
    if (editing) return
    if (kind === 'web' && clip) return window.watson.openWebClip(clip)
    if (kind === 'notes' && w.params.note) return window.watson.noteShow(w.params.note)
    window.watson.openKind(kind)
  }
  return (
    <TileActions.Provider value={editing ? null : { refresh: load }}>
      {/* Not a <button>: some widgets hold their own boxes and buttons (a note's add line). */}
      <div
        ref={ref}
        role="button"
        tabIndex={0}
        className={`today-widget wt-tile t-${tile}`}
        data-type={kind}
        data-key={kind === 'weather' ? `weather:${w.params.location?.toLowerCase() || 'here'}` : kind === 'stock' ? `stock:${w.params.symbol}` : kind}
        data-id={kind === 'web' ? (w.params.clip ?? c.id) : c.id}
        data-look={c.size === 'full' ? 'wide' : tile}
        onClick={(e) => (e.target as HTMLElement).closest('input, textarea, button, a') === null && open()}
        onKeyDown={(e) => e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), open())}
        title={widgetTitle(w)}
        style={{ height: width ? height : undefined, fontSize: 13 * k, borderRadius: 22 * k }}
      >
        <TileBody kind={kind} b={b} size={tile} k={k} look={w.params.look} onSignIn={() => clip && window.watson.openWebClip(clip)} />
      </div>
    </TileActions.Provider>
  )
}

export function WidgetsCard({ onOpen, skip = [] }: { onOpen: (t: OpenTab) => void; skip?: string[] }) {
  const [tiles, setTiles] = useState<DashTile[] | null>(null)
  const skipKey = skip.join(',')
  // Only a layout the user already has: reading it first would set it up (from past answers) too early. What already has
  // its own card on Today (Reminders, the calendar, mail) isn't shown twice: the next widgets fill in.
  useReload(
    () =>
      void window.watson
        .getSettings()
        .then((st) => {
          if (!st.dashboardWidgets?.length) return setTiles([])
          void window.watson.dashboard().then(async (t) => {
            const mine = t.filter((x) => !skip.includes(x.widget.kind) && !skip.includes(`id:${x.widget.id}`))
            // A widget whose data was slow (weather finding where you are) is asked again rather than left blank; one that
            // still has nothing gives its place to the next widget.
            const filled = await Promise.all(
              mine.slice(0, 6).map(async (x) => (x.block ? x : { ...x, block: await window.watson.refreshWidget(x.widget.id).catch(() => null) })),
            )
            setTiles(filled.filter((x) => x.block).slice(0, 4))
          })
        }),
    [skipKey],
  )
  if (tiles && !tiles.length)
    return (
      <div className="card-cta">
        <span>Widgets Watson adds for you show here.</span>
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
    driving: drivingFrom(s?.watch?.list),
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
