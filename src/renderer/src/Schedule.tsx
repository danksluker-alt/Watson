// Today's Schedule card, laid out like Calendar's large widget: today on the left (weekday in red, the date, its hours
// with the red line for now), the next three days beside it, all-day events as pills under each day's name. A click on
// an event opens it under the widget; Save writes it into the Mac's Calendar (iCloud, Google, Exchange… wherever it
// lives) and Today reads it back. Drag to move, drag the lower edge to lengthen, double-click an empty time for a new
// event. Read-only calendars (subscribed ones, linked feeds) open to read only.
import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import type { CalEvent } from '@shared/types'
import { changeOf, changed, dayColumns, draftOf, snapMinutes, timeRange, type EventDraft } from '@shared/eventEdit'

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
  hours,
}: {
  events: CalEvent[] | null
  now: Date
  calendars: { name: string; color: string }[]
  onCalendars: () => void
  picker?: React.ReactNode
  pickerOpen?: boolean
  /** Hours shown (the card's height, dragged from its corner); unset = fit to the day. */
  hours?: number
}) {
  const [open, setOpen] = useState<string | null>(null)
  // A just-made event (double-click) opens as soon as Calendar shows it.
  const [fresh, setFresh] = useState<CalEvent | null>(null)
  // Which opened event is one just made (kept after Calendar shows it, so Cancel still takes it out again).
  const [madeKey, setMadeKey] = useState<string | null>(null)
  const list = events ?? []
  const dayKey = now.toDateString()
  const days = useMemo(() => {
    const d0 = new Date(dayKey)
    return Array.from({ length: 4 }, (_, i) => new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + i).getTime())
  }, [dayKey])
  const onDay = (d: number) => list.filter((e) => e.start < d + 86_400_000 && e.end > d)
  const opened = list.find((e) => keyOf(e) === open) ?? (fresh && keyOf(fresh) === open ? fresh : null)
  useEffect(() => {
    if (fresh && list.some((e) => keyOf(e) === keyOf(fresh))) setFresh(null)
  }, [list, fresh])
  const toggle = (e: CalEvent) => (setMadeKey(null), setOpen((o) => (o === keyOf(e) ? null : keyOf(e))))
  const made = (e: CalEvent) => {
    setFresh(e)
    setMadeKey(keyOf(e))
    setOpen(keyOf(e))
  }
  // The next three days share one hour range: from their first event to their last (at least six hours).
  const later = days.slice(1).flatMap(onDay).filter((e) => !e.allDay)
  const laterRange = hourRange(later, null, days[1])
  const todays = onDay(days[0])
  // Today starts just before now, like Calendar's widget (what's over is above it).
  const todayOwn = hourRange(todays.filter((e) => !e.allDay && e.end > now.getTime()), now, days[0])
  // Both sides run the same number of hours, so the widget is one even height.
  const span = hours ?? Math.max(todayOwn.to - todayOwn.from, laterRange.to - laterRange.from)
  const grow = (r: { from: number; to: number }) => {
    const to = Math.min(24, r.from + span)
    return { from: Math.max(0, to - span), to }
  }
  const todayRange = grow(todayOwn)
  const nextRange = grow(laterRange)
  const name = (d: number) => new Date(d).toLocaleDateString('en-US', { weekday: 'long' }).toUpperCase()
  return (
    <>
      <div className="cal-widget-tools">
        <button className={`cal-dots${pickerOpen ? ' on' : ''}`} onClick={onCalendars} title="Which calendars this view shows" aria-label="Choose calendars" aria-expanded={Boolean(pickerOpen)}>
          {shownCals.slice(0, 5).map((c) => (
            <i key={c.name} style={{ background: c.color }} />
          ))}
        </button>
      </div>
      {pickerOpen && picker}
      {events === null ? (
        <div className="card-skeleton" aria-hidden />
      ) : (
        <div className="sched-day">
          <div className="cal-widget">
            <section className="cal-today" aria-label="Today">
              <header className="cal-dayhead today">
                <span className="cal-dayname">{name(days[0])}</span>
                <span className="cal-datenum">{new Date(days[0]).getDate()}</span>
              </header>
              <AllDay events={todays.filter((e) => e.allDay)} open={open} onOpen={toggle} />
              <DayGrid columns={[{ day: days[0], events: todays.filter((e) => !e.allDay) }]} range={todayRange} now={now} open={open} onOpen={toggle} onMade={made} />
            </section>
            <section className="cal-next" aria-label="The next three days">
              <div className="cal-nexthead">
                {days.slice(1).map((d) => (
                  <header key={d} className="cal-dayhead">
                    <span className="cal-dayname">{name(d)}</span>
                    <AllDay events={onDay(d).filter((e) => e.allDay)} open={open} onOpen={toggle} />
                  </header>
                ))}
              </div>
              <DayGrid columns={days.slice(1).map((d) => ({ day: d, events: onDay(d).filter((e) => !e.allDay) }))} range={nextRange} now={null} open={open} onOpen={toggle} onMade={made} />
            </section>
          </div>
          <AnimatePresence initial={false} mode="popLayout">
            {opened && (
              <motion.div
                key={keyOf(opened)}
                className="ev-wrap"
                initial={{ opacity: 0, height: 0, scale: 0.97, y: -8 }}
                animate={{ opacity: 1, height: 'auto', scale: 1, y: 0, transition: { type: 'spring', visualDuration: 0.38, bounce: 0.18 } }}
                exit={{ opacity: 0, height: 0, scale: 0.97, y: -6, transition: { duration: 0.24, ease: [0.4, 0, 0.2, 1] } }}
                style={{ transformOrigin: '50% 0%', overflow: 'hidden' }}
              >
                <EventEditor e={opened} fresh={madeKey === keyOf(opened)} onDone={() => (setOpen(null), setMadeKey(null))} />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}
    </>
  )
}

/** The hours a grid shows: an hour before the first event (or now) to the end of the last; six to ten hours. */
function hourRange(events: CalEvent[], now: Date | null, day: number): { from: number; to: number } {
  const h = (ms: number) => (ms - day) / 3_600_000
  const starts = events.map((e) => Math.max(0, h(e.start)))
  const ends = events.map((e) => Math.min(24, h(e.end)))
  const nowH = now ? h(now.getTime()) : null
  const firsts = [...starts, ...(nowH !== null ? [nowH - 0.6] : [])]
  let from = Math.max(0, firsts.length ? Math.floor(Math.min(...firsts)) : 9)
  const to = Math.min(24, from + 10, Math.ceil(Math.max(from + 6, ...ends, ...(nowH !== null ? [nowH + 1] : []))))
  if (to - from < 6) from = Math.max(0, to - 6)
  return { from, to }
}

function AllDay({ events, open, onOpen }: { events: CalEvent[]; open: string | null; onOpen: (e: CalEvent) => void }) {
  if (!events.length) return null
  return (
    <div className="cal-allday-list">
      {events.map((e) => (
        <button key={keyOf(e)} className={`cal-chip${open === keyOf(e) ? ' on' : ''}`} style={{ '--c': color(e) } as React.CSSProperties} onClick={() => onOpen(e)} title={`${e.title} · ${e.calendar}`}>
          {e.title}
        </button>
      ))}
    </div>
  )
}

const HOUR = 36
/** Hours as Calendar's widget labels them: just the number. */
const hourLabel = (h: number) => String(h % 12 || 12)

/**
 * Hour lines with their numbers and, beside them, one column per day: each event a tinted block with its calendar's
 * colour down the left, overlapping ones side by side, the red line for now. Drag a block to move it, its lower edge
 * to change how long it is, click to open it, double-click an empty time to make a new event. What doesn't fit the
 * hours shown is counted at the column's foot.
 */
function DayGrid({
  columns,
  range,
  now,
  open,
  onOpen,
  onMade,
}: {
  columns: { day: number; events: CalEvent[] }[]
  range: { from: number; to: number }
  now: Date | null
  open: string | null
  onOpen: (e: CalEvent) => void
  onMade: (e: CalEvent) => void
}) {
  const { from, to } = range
  // A drag in progress (minutes moved / added) and changes saved but not read back yet (shown where they were put).
  const [drag, setDrag] = useState<{ key: string; dStart: number; dEnd: number } | null>(null)
  const [pending, setPending] = useState<Map<string, { start: number; end: number }>>(new Map())
  const [err, setErr] = useState('')
  const all = columns.flatMap((c) => c.events)
  useEffect(() => setPending(new Map()), [all.length, all.map((e) => `${keyOf(e)}@${e.start}-${e.end}`).join(',')])

  const startDrag = (x: React.PointerEvent, e: CalEvent, mode: 'move' | 'end') => {
    if (x.button !== 0) return
    x.stopPropagation()
    // Listened for on the window: an event dragged past the grid's edge stops being drawn (its element goes away), and
    // the drag must still end.
    const pid = x.pointerId
    const y0 = x.clientY
    let moved = false
    let last = { dStart: 0, dEnd: 0 }
    const k = keyOf(e)
    const onMove = (m: PointerEvent) => {
      if (m.pointerId !== pid) return
      if (!e.editable || !e.id) return
      const dy = m.clientY - y0
      if (!moved && Math.abs(dy) < 4) return
      moved = true
      const mins = snapMinutes(dy, HOUR)
      const len = (e.end - e.start) / 60_000
      last = mode === 'move' ? { dStart: mins, dEnd: mins } : { dStart: 0, dEnd: Math.max(mins, 15 - len) }
      setDrag({ key: k, ...last })
    }
    const onUp = (u: PointerEvent) => {
      if (u.pointerId !== pid) return
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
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
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  const make = async (x: React.MouseEvent, day: number) => {
    const r = (x.currentTarget as HTMLElement).getBoundingClientRect()
    const mins = Math.floor((((x.clientY - r.top) / HOUR) * 60) / 15) * 15
    const start = day + from * 3_600_000 + mins * 60_000
    const res = await window.watson.addEventAt('New Event', start, start + 3_600_000)
    if (res.ok && res.event) onMade(res.event)
    else setErr(res.error ?? 'Calendar didn’t add it.')
  }

  const hours = Array.from({ length: to - from + 1 }, (_, i) => from + i)
  const nowH = now ? (now.getTime() - columns[0].day) / 3_600_000 : null
  return (
    <>
      <div className="cal-grid" style={{ height: (to - from) * HOUR, '--cols': columns.length } as React.CSSProperties}>
        {hours.map((h) => (
          <div key={h} className="cal-hour" style={{ top: (h - from) * HOUR }}>
            {h < 24 && (nowH === null || Math.abs(h - nowH) > 0.3) && <span>{hourLabel(h)}</span>}
          </div>
        ))}
        <div className="cal-cols">
          {columns.map(({ day, events }) => {
            const y = (ms: number) => ((ms - day) / 3_600_000 - from) * HOUR
            const shown = events.map((e) => {
              const p = pending.get(keyOf(e))
              const d = drag?.key === keyOf(e) ? drag : null
              return p ? { ...e, ...p } : d ? { ...e, start: e.start + d.dStart * 60_000, end: e.end + d.dEnd * 60_000 } : e
            })
            const fits = shown.filter((e) => y(e.end) > 0 && y(e.start) < (to - from) * HOUR)
            // Counted at the foot: only what comes after the hours shown (what's over is simply above them).
            const hidden = shown.filter((e) => y(e.start) >= (to - from) * HOUR).length
            return (
              <div key={day} className="cal-lane" onDoubleClick={(x) => void make(x, day)}>
                {dayColumns(fits).map(({ e, col, cols }) => {
                  const k = keyOf(e)
                  const top = Math.max(0, y(e.start))
                  const height = Math.max(16, Math.min((to - from) * HOUR, y(e.end)) - top - 2)
                  const short = height < 40
                  return (
                    <div
                      key={k}
                      role="button"
                      tabIndex={0}
                      className={`cal-event strip-event${now && e.end <= now.getTime() ? ' past' : ''}${open === k ? ' on' : ''}${drag?.key === k ? ' dragging' : ''}${short ? ' short' : ''}${e.editable ? '' : ' readonly'}`}
                      style={{ top, height, left: `calc(${(col / cols) * 100}% + 1px)`, width: `calc(${100 / cols}% - 3px)`, '--c': color(e) } as React.CSSProperties}
                      onPointerDown={(x) => startDrag(x, e, 'move')}
                      onDoubleClick={(x) => x.stopPropagation()}
                      onKeyDown={(x) => (x.key === 'Enter' || x.key === ' ') && (x.preventDefault(), onOpen(e))}
                      title={`${e.title} · ${timeRange(e)}${e.calendar ? ` · ${e.calendar}` : ''}`}
                      aria-label={`${e.title}, ${timeRange(e)}`}
                    >
                      <b>{e.title}</b>
                      {!short && <span>{new Date(e.start).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</span>}
                      {!short && e.location && <span className="where">{e.location}</span>}
                      {e.editable && e.id && <i className="cal-resize" onPointerDown={(x) => startDrag(x, e, 'end')} aria-hidden />}
                    </div>
                  )
                })}
                {hidden > 0 && <span className="cal-more">{hidden} more</span>}
              </div>
            )
          })}
        </div>
        {nowH !== null && nowH >= from && nowH <= to && (
          <div className="sched-now" style={{ top: (nowH - from) * HOUR }} aria-hidden />
        )}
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
function EventEditor({ e, fresh: freshProp, onDone }: { e: CalEvent; fresh?: boolean; onDone: () => void }) {
  // Fixed when the editor opens: a reload that brings the new event in must not turn it into an ordinary one.
  const [fresh] = useState(Boolean(freshProp))
  const [d, setD] = useState<EventDraft>(() => draftOf(e))
  const [cals, setCals] = useState<Cal[]>([])
  const [span, setSpan] = useState<'this' | 'future'>('this')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const first = useRef<HTMLInputElement>(null)
  const editable = Boolean(e.editable && e.id)
  useEffect(() => {
    if (editable) void calendars().then(setCals)
    first.current?.focus()
    // A new event's "New Event" is selected, so typing names it.
    if (fresh) first.current?.select()
  }, [editable])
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
  // Cancel on an event just made by a double-click takes it out of Calendar again (it was only a draft to you).
  const cancel = () => {
    if (fresh) void window.watson.deleteEvent(e)
    onDone()
  }
  // Asks with Watson's OK card first (shown at the top of the dashboard); Cancel there leaves the event as it was.
  const remove = async () => {
    setBusy(true)
    const r = await window.watson.deleteEvent(e, span)
    setBusy(false)
    if (r.declined) return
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
      className="ev-edit ios"
      style={{ '--c': color(e) } as React.CSSProperties}
      onSubmit={(x) => {
        x.preventDefault()
        void save()
      }}
      onKeyDown={(x) => {
        if (x.key === 'Escape') {
          x.stopPropagation()
          cancel()
        }
      }}
    >
      {/* Like the iPhone's event screen: Cancel and Done on top, grouped rows, Delete Event at the foot. */}
      <div className="ev-actions ev-top">
        <button type="button" className="btn ev-cancel" onClick={cancel} disabled={busy}>
          Cancel
        </button>
        <span className="ev-top-title">{fresh ? 'New Event' : 'Edit Event'}</span>
        <button type="submit" className="btn primary ev-done" disabled={busy || Boolean(error)}>
          {busy ? 'Saving…' : 'Done'}
        </button>
      </div>
      <div className="ev-group">
        <input ref={first} className="ev-title" value={d.title} onChange={(x) => set({ title: x.target.value })} aria-label="Title" placeholder="Title" />
        <input className="ev-place" value={d.location} onChange={(x) => set({ location: x.target.value })} aria-label="Place" placeholder="Location" />
      </div>
      <div className="ev-group">
        <label className="ev-row">
          <span>All-day</span>
          <input type="checkbox" className="ev-switch" checked={d.allDay} onChange={(x) => set({ allDay: x.target.checked })} />
        </label>
        <div className="ev-row">
          <span>Starts</span>
          <span className="ev-vals">
            <input type="date" value={d.date} onChange={(x) => set({ date: x.target.value, ...(d.allDay && d.endDate < x.target.value ? { endDate: x.target.value } : {}) })} aria-label="Day" />
            {!d.allDay && <input type="time" value={d.start} onChange={(x) => set({ start: x.target.value })} aria-label="Starts" />}
          </span>
        </div>
        <div className="ev-row">
          <span>Ends</span>
          <span className="ev-vals">
            {d.allDay ? (
              <input type="date" value={d.endDate} min={d.date} onChange={(x) => set({ endDate: x.target.value })} aria-label="Last day" />
            ) : (
              <input type="time" value={d.end} onChange={(x) => set({ end: x.target.value })} aria-label="Ends" />
            )}
          </span>
        </div>
      </div>
      {choices.length > 1 && (
        <div className="ev-group">
          <label className="ev-row">
            <span>Calendar</span>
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
          </label>
        </div>
      )}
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
      <button type="button" className="ev-delete" onClick={() => void remove()} disabled={busy}>
        Delete Event
      </button>
    </form>
  )
}
