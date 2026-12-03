// Today's Schedule card: a slim day bar (every event at a glance, "now" marked) over an agenda you can edit in place.
// A click on an event opens it right there; Save writes it into the Mac's Calendar (iCloud, Google, Exchange… wherever
// it lives) and Today reads it back. Read-only calendars (subscribed ones, linked feeds) open to read only.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { CalEvent } from '@shared/types'
import { changeOf, changed, draftOf, timeRange, whenLabel, type EventDraft } from '@shared/eventEdit'
import { Calendar } from './components/Icons'

type Cal = { name: string; color: string; editable: boolean; account: string }
const keyOf = (e: CalEvent) => `${e.id ?? e.title}|${e.occ ?? e.start}`
const color = (e: CalEvent) => e.color || 'rgb(var(--accent-rgb))'

/** The Mac's calendars, read once per dashboard (for moving an event to another one). */
let calsCache: Promise<Cal[]> | null = null
const calendars = () => (calsCache ??= window.watson.calendarList().catch(() => []))

export function EventsCard({
  events,
  now,
  calendars: shownCals,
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
  const [open, setOpen] = useState<string | null>(null)
  const [showPast, setShowPast] = useState(false)
  const t = now.getTime()
  const timed = (events ?? []).filter((e) => !e.allDay)
  const allDay = (events ?? []).filter((e) => e.allDay)
  const past = timed.filter((e) => e.end <= t)
  const ahead = timed.filter((e) => e.end > t)
  // Earlier events fold away once there are a few, unless one of them is open.
  const fold = past.length > 2 && !showPast && !past.some((e) => keyOf(e) === open)
  const rows = [...allDay, ...(fold ? [] : past), ...ahead]
  const openOne = (e: CalEvent) => setOpen((o) => (o === keyOf(e) ? null : keyOf(e)))
  return (
    <>
      <header className="card-head">
        <span className="card-icon">
          <Calendar size={12} />
        </span>
        <h3>Schedule</h3>
        {ahead.length > 0 && <span className="today-count" title={`${ahead.length} still ahead today`}>{ahead.length}</span>}
        <button className={`cal-dots${pickerOpen ? ' on' : ''}`} onClick={onCalendars} title="Which calendars this view shows" aria-label="Choose calendars" aria-expanded={Boolean(pickerOpen)}>
          {shownCals.slice(0, 5).map((c) => (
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
          {timed.length > 0 && <DayBar events={timed} now={now} open={open} onOpen={openOne} />}
          {fold && (
            <button className="sched-earlier" onClick={() => setShowPast(true)}>
              {past.length} earlier today
            </button>
          )}
          <ul className="sched-list">
            {rows.map((e) => {
              const k = keyOf(e)
              const isOpen = open === k
              const when = whenLabel(e, t)
              return (
                <li key={k} className={`sched-row${e.end <= t ? ' past' : ''}${when === 'now' ? ' current' : ''}${isOpen ? ' open' : ''}`} style={{ '--c': color(e) } as React.CSSProperties}>
                  <button className="sched-main" onClick={() => openOne(e)} aria-expanded={isOpen} title={e.editable ? 'Edit' : `${e.calendar} · read-only`}>
                    <span className="sched-time">{timeRange(e)}</span>
                    <span className="sched-what">
                      <b>{e.title}</b>
                      {(e.location || e.calendar) && <small>{[e.location, e.calendar].filter(Boolean).join(' · ')}</small>}
                    </span>
                    {when && <em className={when === 'now' ? 'now' : ''}>{when}</em>}
                  </button>
                  {isOpen && <EventEditor e={e} onDone={() => setOpen(null)} />}
                </li>
              )
            })}
          </ul>
        </>
      )}
    </>
  )
}

/** Today from the first to the last hour on one slim line: each event a coloured block, "now" a fine line. */
function DayBar({ events, now, open, onOpen }: { events: CalEvent[]; now: Date; open: string | null; onOpen: (e: CalEvent) => void }) {
  const day0 = new Date(now)
  day0.setHours(0, 0, 0, 0)
  const hourOf = (ms: number) => (ms - day0.getTime()) / 3_600_000
  const startH = Math.max(0, Math.floor(Math.min(now.getHours(), ...events.map((e) => hourOf(e.start)))) - 1)
  const endH = Math.min(24, Math.ceil(Math.max(now.getHours() + 1, ...events.map((e) => hourOf(e.end)))) + 1)
  const x = (ms: number) => Math.min(100, Math.max(0, ((hourOf(ms) - startH) / (endH - startH)) * 100))
  const step = endH - startH > 12 ? 4 : endH - startH > 6 ? 2 : 1
  const hours = Array.from({ length: endH - startH + 1 }, (_, i) => startH + i).filter((h) => h % step === 0)
  // Overlapping events stack on up to three thin lines.
  const lanes: number[] = []
  const placed = [...events]
    .sort((a, b) => a.start - b.start)
    .map((e) => {
      let lane = lanes.findIndex((end) => end <= e.start)
      if (lane < 0) lane = lanes.length < 3 ? lanes.length : lanes.indexOf(Math.min(...lanes))
      lanes[lane] = e.end
      return { e, lane }
    })
  const label = (h: number) => (h === 0 || h === 24 ? '12a' : h === 12 ? '12p' : h > 12 ? `${h - 12}p` : `${h}a`)
  const n = Math.max(1, lanes.length)
  return (
    <div className="day-bar" style={{ '--lanes': n } as React.CSSProperties} aria-label="Today's events">
      <div className="day-track">
        {hours.map((h) => (
          <i key={h} className="day-tick" style={{ left: `${x(day0.getTime() + h * 3_600_000)}%` }} />
        ))}
        {placed.map(({ e, lane }) => (
          <button
            key={keyOf(e)}
            className={`strip-event day-block${e.end < now.getTime() ? ' past' : ''}${open === keyOf(e) ? ' on' : ''}`}
            style={{ left: `${x(e.start)}%`, width: `max(6px, ${x(e.end) - x(e.start)}%)`, top: `calc(${lane} * (100% / var(--lanes)))`, '--c': color(e) } as React.CSSProperties}
            title={`${e.title} · ${timeRange(e)}`}
            aria-label={`${e.title}, ${timeRange(e)}`}
            onClick={() => onOpen(e)}
          />
        ))}
        <i className="day-now" style={{ left: `${x(now.getTime())}%` }} aria-hidden />
      </div>
      <div className="day-hours" aria-hidden>
        {hours.map((h) => (
          <span key={h} style={{ left: `${x(day0.getTime() + h * 3_600_000)}%` }}>
            {label(h)}
          </span>
        ))}
      </div>
    </div>
  )
}

/** One event, opened in place: change it and Save (straight into Calendar), or Delete with a second click. */
function EventEditor({ e, onDone }: { e: CalEvent; onDone: () => void }) {
  const [d, setD] = useState<EventDraft>(() => draftOf(e))
  const [cals, setCals] = useState<Cal[]>([])
  const [span, setSpan] = useState<'this' | 'future'>('this')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [sure, setSure] = useState(false)
  const first = useRef<HTMLInputElement>(null)
  const editable = Boolean(e.editable && e.id)
  useEffect(() => {
    if (editable) void calendars().then(setCals)
    first.current?.focus()
  }, [editable])
  useEffect(() => {
    if (!sure) return
    const t = setTimeout(() => setSure(false), 4000)
    return () => clearTimeout(t)
  }, [sure])
  const choices = useMemo(() => cals.filter((c) => c.editable || c.name === e.calendar), [cals, e.calendar])
  const { change, error } = changeOf(e, d)
  const dirty = changed(change)
  const set = (p: Partial<EventDraft>) => (setD((x) => ({ ...x, ...p })), setErr(''))

  const save = async () => {
    if (error) return setErr(error)
    if (!dirty) return onDone()
    setBusy(true)
    const r = await window.watson.updateEvent(e, { ...change, span })
    setBusy(false)
    if (!r.ok) return setErr(r.error ?? 'Calendar didn’t take the change.')
    onDone()
  }
  const remove = async () => {
    if (!sure) return setSure(true)
    setBusy(true)
    const r = await window.watson.deleteEvent(e, span)
    setBusy(false)
    if (!r.ok) return setErr(r.error ?? 'Calendar didn’t delete it.')
    onDone()
  }

  if (!editable)
    return (
      <div className="ev-edit readonly">
        <p>
          On <b>{e.feed ? 'a linked calendar' : e.calendar}</b>, which can only be read here. To change it from Watson, add its account in System Settings → Internet Accounts.
        </p>
        <div className="ev-actions">
          <button className="btn" onClick={onDone}>
            Close
          </button>
        </div>
      </div>
    )

  return (
    <form
      className="ev-edit"
      onSubmit={(x) => {
        x.preventDefault()
        void save()
      }}
      onKeyDown={(x) => {
        if (x.key === 'Escape') {
          x.stopPropagation()
          onDone()
        }
      }}
    >
      <input ref={first} className="ev-title" value={d.title} onChange={(x) => set({ title: x.target.value })} aria-label="Title" placeholder="Title" />
      <div className="ev-when">
        <input type="date" value={d.date} onChange={(x) => set({ date: x.target.value, ...(d.allDay && d.endDate < x.target.value ? { endDate: x.target.value } : {}) })} aria-label="Day" />
        {d.allDay ? (
          <>
            <span className="ev-to">to</span>
            <input type="date" value={d.endDate} min={d.date} onChange={(x) => set({ endDate: x.target.value })} aria-label="Last day" />
          </>
        ) : (
          <>
            <input type="time" value={d.start} onChange={(x) => set({ start: x.target.value })} aria-label="Starts" />
            <span className="ev-to">to</span>
            <input type="time" value={d.end} onChange={(x) => set({ end: x.target.value })} aria-label="Ends" />
          </>
        )}
        <label className="ev-allday">
          <input type="checkbox" checked={d.allDay} onChange={(x) => set({ allDay: x.target.checked })} />
          All day
        </label>
      </div>
      <div className="ev-where">
        <input value={d.location} onChange={(x) => set({ location: x.target.value })} aria-label="Place" placeholder="Add a place" />
        {choices.length > 1 && (
          <span className="ev-cal" style={{ '--c': choices.find((c) => c.name === d.calendar)?.color ?? color(e) } as React.CSSProperties}>
            <select value={d.calendar} onChange={(x) => set({ calendar: x.target.value })} aria-label="Calendar">
              {choices.map((c) => (
                <option key={`${c.account}|${c.name}`} value={c.name}>
                  {c.name}
                  {c.account ? ` · ${c.account}` : ''}
                </option>
              ))}
            </select>
          </span>
        )}
      </div>
      {e.recurring && (
        <div className="ev-span" role="radiogroup" aria-label="Which days">
          <button type="button" className={span === 'this' ? 'on' : ''} aria-pressed={span === 'this'} onClick={() => setSpan('this')}>
            Only this one
          </button>
          <button type="button" className={span === 'future' ? 'on' : ''} aria-pressed={span === 'future'} onClick={() => setSpan('future')}>
            This and later ones
          </button>
        </div>
      )}
      {(err || (error && dirty)) && <p className="ev-err">{err || error}</p>}
      <div className="ev-actions">
        <button type="button" className={`btn ev-delete${sure ? ' sure' : ''}`} onClick={() => void remove()} disabled={busy}>
          {sure ? 'Delete it?' : 'Delete'}
        </button>
        <span className="ev-gap" />
        <button type="button" className="btn" onClick={onDone} disabled={busy}>
          Cancel
        </button>
        <button type="submit" className="btn primary" disabled={busy || Boolean(error)}>
          {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
    </form>
  )
}
