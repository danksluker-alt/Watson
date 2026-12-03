// Today's Schedule card: a slim day bar (every event at a glance, "now" marked) over an agenda you can edit in place.
// A click on an event opens it right there; Save writes it into the Mac's Calendar (iCloud, Google, Exchange… wherever
// it lives) and Today reads it back. Read-only calendars (subscribed ones, linked feeds) open to read only.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { CalEvent } from '@shared/types'
import { changeOf, changed, dayColumns, draftOf, snapMinutes, timeRange, type EventDraft } from '@shared/eventEdit'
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
  // A just-made event (double-click) opens as soon as Calendar shows it.
  const [fresh, setFresh] = useState<CalEvent | null>(null)
  const t = now.getTime()
  const list = events ?? []
  const allDay = list.filter((e) => e.allDay)
  const timed = list.filter((e) => !e.allDay)
  const ahead = timed.filter((e) => e.end > t)
  const opened = list.find((e) => keyOf(e) === open) ?? (fresh && keyOf(fresh) === open ? fresh : null)
  useEffect(() => {
    if (fresh && list.some((e) => keyOf(e) === keyOf(fresh))) setFresh(null)
  }, [list, fresh])
  const toggle = (e: CalEvent) => setOpen((o) => (o === keyOf(e) ? null : keyOf(e)))
  return (
    <>
      <header className="card-head">
        <span className="card-icon">
          <Calendar size={12} />
        </span>
        <h3>Schedule</h3>
        {ahead.length > 0 && (
          <span className="today-count" title={`${ahead.length} still ahead today`}>
            {ahead.length}
          </span>
        )}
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
      ) : (
        <div className="cal-day">
          {allDay.length > 0 && (
            <div className="cal-allday">
              <span className="cal-gutter-label">all-day</span>
              <div className="cal-allday-list">
                {allDay.map((e) => (
                  <button key={keyOf(e)} className={`cal-chip${open === keyOf(e) ? ' on' : ''}`} style={{ '--c': color(e) } as React.CSSProperties} onClick={() => toggle(e)} title={e.calendar}>
                    {e.title}
                  </button>
                ))}
              </div>
            </div>
          )}
          <DayGrid
            events={timed}
            now={now}
            open={open}
            onOpen={toggle}
            onMade={(e) => {
              setFresh(e)
              setOpen(keyOf(e))
            }}
          />
          {!list.length && <p className="cal-empty">Nothing today. Double-click a time to add something.</p>}
          {opened && <EventEditor key={keyOf(opened)} e={opened} fresh={fresh !== null && keyOf(fresh) === keyOf(opened)} onDone={() => setOpen(null)} />}
        </div>
      )}
    </>
  )
}

const HOUR = 44
/** Hours as Calendar labels them: "9 AM", "Noon". */
const hourLabel = (h: number) => (h % 24 === 12 ? 'Noon' : `${h % 12 || 12} ${h % 24 < 12 ? 'AM' : 'PM'}`)

/**
 * The day as Calendar draws it: hour lines with their labels, each event a tinted block with its calendar's colour down
 * the left, overlapping ones side by side, the red line for now. Drag a block to move it, its lower edge to change how
 * long it is, click to open it, double-click an empty time to make a new event.
 */
function DayGrid({ events, now, open, onOpen, onMade }: { events: CalEvent[]; now: Date; open: string | null; onOpen: (e: CalEvent) => void; onMade: (e: CalEvent) => void }) {
  const day0 = useMemo(() => {
    const d = new Date(now)
    d.setHours(0, 0, 0, 0)
    return d.getTime()
  }, [now])
  const hourOf = (ms: number) => (ms - day0) / 3_600_000
  const nowH = hourOf(now.getTime())
  // From an hour before the first thing (or now) to an hour after the last; at least six hours.
  let from = Math.max(0, Math.floor(Math.min(nowH, ...events.map((e) => hourOf(e.start)))) - 1)
  let to = Math.min(24, Math.ceil(Math.max(nowH, ...events.map((e) => Math.min(24, hourOf(e.end))))) + 1)
  if (to - from < 6) to = Math.min(24, from + 6)
  if (to - from < 6) from = Math.max(0, to - 6)
  const y = (ms: number) => (hourOf(ms) - from) * HOUR
  const scroller = useRef<HTMLDivElement>(null)
  // Opens on what's now (or the next thing), like Calendar does.
  useEffect(() => {
    const el = scroller.current
    if (el) el.scrollTop = Math.max(0, (nowH - from - 1) * HOUR)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from])

  // A drag in progress (minutes moved / added) and changes saved but not read back yet (shown where they were put).
  const [drag, setDrag] = useState<{ key: string; dStart: number; dEnd: number } | null>(null)
  const [pending, setPending] = useState<Map<string, { start: number; end: number }>>(new Map())
  const [err, setErr] = useState('')
  useEffect(() => setPending(new Map()), [events])

  const shown = events.map((e) => {
    const p = pending.get(keyOf(e))
    const d = drag?.key === keyOf(e) ? drag : null
    return p ? { ...e, ...p } : d ? { ...e, start: e.start + d.dStart * 60_000, end: e.end + d.dEnd * 60_000 } : e
  })
  const placed = dayColumns(shown)

  const startDrag = (x: React.PointerEvent, e: CalEvent, mode: 'move' | 'end') => {
    if (x.button !== 0) return
    x.stopPropagation()
    const el = x.currentTarget as HTMLElement
    el.setPointerCapture(x.pointerId)
    const y0 = x.clientY
    let moved = false
    let last = { dStart: 0, dEnd: 0 }
    const k = keyOf(e)
    const onMove = (m: PointerEvent) => {
      if (!e.editable || !e.id) return
      const dy = m.clientY - y0
      if (!moved && Math.abs(dy) < 4) return
      moved = true
      const mins = snapMinutes(dy, HOUR)
      const len = (e.end - e.start) / 60_000
      last = mode === 'move' ? { dStart: mins, dEnd: mins } : { dStart: 0, dEnd: Math.max(mins, 15 - len) }
      setDrag({ key: k, ...last })
    }
    const onUp = () => {
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerup', onUp)
      el.removeEventListener('pointercancel', onUp)
      setDrag(null)
      if (!moved) return onOpen(e)
      if (!last.dStart && !last.dEnd) return
      const change = { start: e.start + last.dStart * 60_000, end: e.end + last.dEnd * 60_000 }
      setPending((p) => new Map(p).set(k, change))
      void window.watson.updateEvent(e, change).then((r) => {
        if (r.ok) return
        setErr(r.error ?? 'Calendar didn’t take the change.')
        setPending((p) => {
          const n = new Map(p)
          n.delete(k)
          return n
        })
      })
    }
    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerup', onUp)
    el.addEventListener('pointercancel', onUp)
  }

  const make = async (x: React.MouseEvent) => {
    const r = (x.currentTarget as HTMLElement).getBoundingClientRect()
    const mins = Math.floor((((x.clientY - r.top) / HOUR) * 60) / 15) * 15
    const start = day0 + from * 3_600_000 + mins * 60_000
    const res = await window.watson.addEventAt('New Event', start, start + 3_600_000)
    if (res.ok && res.event) onMade(res.event)
    else setErr(res.error ?? 'Calendar didn’t add it.')
  }

  const hours = Array.from({ length: to - from + 1 }, (_, i) => from + i)
  return (
    <>
      <div className="cal-scroll" ref={scroller} style={{ maxHeight: Math.min(8, to - from) * HOUR + 12 }}>
        <div className="cal-grid" style={{ height: (to - from) * HOUR }}>
          {hours.map((h) => (
            <div key={h} className="cal-hour" style={{ top: (h - from) * HOUR }}>
              {h < 24 && Math.abs(h - nowH) > 0.25 && <span>{hourLabel(h)}</span>}
            </div>
          ))}
          <div className="cal-lane" onDoubleClick={(x) => void make(x)}>
            {placed.map(({ e, col, cols }) => {
              const k = keyOf(e)
              const top = Math.max(0, y(e.start))
              const height = Math.max(18, Math.min((to - from) * HOUR, y(e.end)) - top - 1)
              const short = height < 34
              return (
                <div
                  key={k}
                  role="button"
                  tabIndex={0}
                  className={`cal-event strip-event${e.end <= now.getTime() ? ' past' : ''}${open === k ? ' on' : ''}${drag?.key === k ? ' dragging' : ''}${short ? ' short' : ''}${e.editable ? '' : ' readonly'}`}
                  style={{ top, height, left: `calc(${(col / cols) * 100}% + 1px)`, width: `calc(${100 / cols}% - 3px)`, '--c': color(e) } as React.CSSProperties}
                  onPointerDown={(x) => startDrag(x, e, 'move')}
                  onDoubleClick={(x) => x.stopPropagation()}
                  onKeyDown={(x) => (x.key === 'Enter' || x.key === ' ') && (x.preventDefault(), onOpen(e))}
                  title={`${e.title} · ${timeRange(e)}${e.calendar ? ` · ${e.calendar}` : ''}`}
                  aria-label={`${e.title}, ${timeRange(e)}`}
                >
                  <b>{e.title}</b>
                  {short ? <span> {timeRange(e)}</span> : <span>{timeRange(e)}</span>}
                  {!short && e.location && <span className="where">{e.location}</span>}
                  {e.editable && e.id && <i className="cal-resize" onPointerDown={(x) => startDrag(x, e, 'end')} aria-hidden />}
                </div>
              )
            })}
            {nowH >= from && nowH <= to && (
              <div className="cal-now" style={{ top: (nowH - from) * HOUR }} aria-hidden>
                <span>{now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(/\s?[AP]M$/, '')}</span>
              </div>
            )}
          </div>
        </div>
      </div>
      {err && (
        <p className="ev-err cal-err" onClick={() => setErr('')}>
          {err}
        </p>
      )}
    </>
  )
}

/** One event, opened in place: change it and Save (straight into Calendar), or Delete with a second click. */
function EventEditor({ e, fresh, onDone }: { e: CalEvent; fresh?: boolean; onDone: () => void }) {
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
    // A new event's "New Event" is selected, so typing names it.
    if (fresh) first.current?.select()
  }, [editable, fresh])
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
      <div className="ev-edit readonly" style={{ '--c': color(e) } as React.CSSProperties}>
        <b className="ev-ro-title">{e.title}</b>
        <span className="ev-ro-when">{timeRange(e)}</span>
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
      style={{ '--c': color(e) } as React.CSSProperties}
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
