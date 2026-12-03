// Today's sheets (opened from Today.tsx): a view's settings (name, icon, which Focus opens it, its calendars), adding a
// calendar (Google, Outlook, iCloud, or an account on the Mac), Focus sync, and the panes Today adds to the widget gallery
// (its own cards, a section).
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { CalendarFeedInfo, UIState } from '@shared/types'
import {
  CARD_INFO,
  calendarShown,
  focusForView,
  renameView,
  removeView,
  setViewFocus,
  toggleCalendar,
  VIEW_ICONS,
  viewDef,
  type CalendarKey,
  type CardKind,
  type TodayPrefs,
  type TodayView,
  type ViewIcon,
} from '@shared/today'
import { CalLogo } from './components/CalLogo'
import { Calendar, Check, Close, Envelope, Lock, Moon, Plus, Sparkle, Trash } from './components/Icons'

export type Calendars = { apple: { name: string; color: string }[]; feeds: CalendarFeedInfo[] }

/** A small line drawing for a view (16 px, currentColor). */
export function ViewGlyph({ icon, size = 14 }: { icon: ViewIcon; size?: number }) {
  const p = {
    width: size,
    height: size,
    viewBox: '0 0 16 16',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.4,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  }
  switch (icon) {
    case 'all':
      return (
        <svg {...p}>
          <rect x="2" y="2" width="5" height="5" rx="1.4" />
          <rect x="9" y="2" width="5" height="5" rx="1.4" />
          <rect x="2" y="9" width="5" height="5" rx="1.4" />
          <rect x="9" y="9" width="5" height="5" rx="1.4" />
        </svg>
      )
    case 'school':
      return (
        <svg {...p}>
          <path d="M1.5 6 8 3l6.5 3L8 9 1.5 6Z" />
          <path d="M4.2 7.4v3.2c1 .9 2.3 1.4 3.8 1.4s2.8-.5 3.8-1.4V7.4M14.5 6v4" />
        </svg>
      )
    case 'work':
      return (
        <svg {...p}>
          <rect x="2" y="5" width="12" height="8.5" rx="1.8" />
          <path d="M5.8 5V3.8c0-.6.4-1 1-1h2.4c.6 0 1 .4 1 1V5M2 8.6h12" />
        </svg>
      )
    case 'personal':
      return (
        <svg {...p}>
          <circle cx="8" cy="5.4" r="2.6" />
          <path d="M3 13.6c.7-2.4 2.7-3.8 5-3.8s4.3 1.4 5 3.8" />
        </svg>
      )
    case 'home':
      return (
        <svg {...p}>
          <path d="M2.5 7.2 8 2.8l5.5 4.4V13a.8.8 0 0 1-.8.8H3.3a.8.8 0 0 1-.8-.8V7.2Z" />
          <path d="M6.4 13.8V10h3.2v3.8" />
        </svg>
      )
    case 'heart':
      return (
        <svg {...p}>
          <path d="M8 13.4S2.2 10 2.2 6.2A2.9 2.9 0 0 1 8 5.1a2.9 2.9 0 0 1 5.8 1.1C13.8 10 8 13.4 8 13.4Z" />
        </svg>
      )
    case 'gym':
      return (
        <svg {...p}>
          <path d="M5 5v6M11 5v6M3 6.5v3M13 6.5v3M5 8h6" />
        </svg>
      )
    case 'church':
      return (
        <svg {...p}>
          <path d="M8 1.8v3M6.7 3.1h2.6M4 14V8.4L8 5.6l4 2.8V14M2.5 14h11M6.8 14v-2.6a1.2 1.2 0 0 1 2.4 0V14" />
        </svg>
      )
    case 'travel':
      return (
        <svg {...p}>
          <path d="m2 9.4 12-5.2-3.2 9.6-2.6-3.6L2 9.4Z" />
          <path d="m8.2 10.2 5.8-6" />
        </svg>
      )
    case 'code':
      return (
        <svg {...p}>
          <path d="M5.4 4.4 2 8l3.4 3.6M10.6 4.4 14 8l-3.4 3.6M9 3 7 13" />
        </svg>
      )
    case 'music':
      return (
        <svg {...p}>
          <path d="M6 12.2V3.6l7-1.4v8.6" />
          <circle cx="4.4" cy="12.2" r="1.6" />
          <circle cx="11.4" cy="10.8" r="1.6" />
        </svg>
      )
    default:
      return (
        <svg {...p}>
          <path d="m8 2 1.8 3.8 4.2.5-3.1 2.9.8 4.1L8 11.3l-3.7 2 .8-4.1L2 6.3l4.2-.5L8 2Z" />
        </svg>
      )
  }
}

/** A sheet over the dashboard (drawn on the page itself, above the title and ask box). Esc or a click outside closes. */
export function Sheet({ title, onClose, children, back, wide, label }: { title: string; onClose: () => void; children: ReactNode; back?: () => void; wide?: boolean; label?: string }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      if (back) back()
      else onClose()
    }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [onClose, back])
  return createPortal(
    <div className="r-scrim today-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`r-sheet today-sheet${wide ? ' wide' : ''}`} role="dialog" aria-label={label ?? title}>
        <header className="r-sheet-head">
          {back && (
            <button className="head-back" onClick={back} aria-label="Back">
              ←
            </button>
          )}
          <b>{title}</b>
          <button className="icon-btn" aria-label="Close" onClick={onClose}>
            <Close size={10} />
          </button>
        </header>
        <div className="today-sheet-body">{children}</div>
      </div>
    </div>,
    document.body,
  )
}

export const calKeys = (c: Calendars | null): CalendarKey[] => [...(c?.apple ?? []).map((a) => `apple:${a.name}` as CalendarKey), ...(c?.feeds ?? []).map((f) => `feed:${f.id}` as CalendarKey)]

/** The calendars a view shows: a switch per calendar, grouped by where it comes from, and "Add a calendar". */
export function CalendarList({ p, view, cals, onSave, onAdd }: { p: TodayPrefs; view: TodayView; cals: Calendars | null; onSave: (p: TodayPrefs) => void; onAdd: () => void }) {
  const all = calKeys(cals)
  const row = (key: CalendarKey, name: string, color: string, sub?: string, src?: CalendarFeedInfo['source']) => {
    const on = calendarShown(p, view, key)
    return (
      <button key={key} className={`cal-row${on ? ' on' : ''}`} role="switch" aria-checked={on} onClick={() => onSave(toggleCalendar(p, view, key, all))} data-cal={key}>
        <i className="cal-swatch" style={{ background: color }} aria-hidden>
          {on && <Check size={9} />}
        </i>
        <span className="cal-name">{name}</span>
        {sub && (
          <span className="cal-sub">
            {src && <CalLogo src={src} size={14} />} {sub}
          </span>
        )}
      </button>
    )
  }
  return (
    <div className="cal-list">
      {cals === null ? (
        <div className="card-skeleton" aria-hidden />
      ) : (
        <>
          {cals.apple.length > 0 && (
            <h4 className="cal-group">
              <CalLogo src="apple" size={16} /> Calendar on this Mac
            </h4>
          )}
          {cals.apple.map((c) => row(`apple:${c.name}`, c.name, c.color))}
          {cals.feeds.length > 0 && <h4 className="cal-group">Linked</h4>}
          {cals.feeds.map((f) => row(`feed:${f.id}`, f.name, f.color, f.source === 'google' ? 'Google' : f.source === 'outlook' ? 'Outlook' : f.source === 'icloud' ? 'iCloud' : 'iCal', f.source))}
          {!all.length && <p className="card-empty">No calendars yet. Watson reads the Mac’s Calendar app, or a calendar you link.</p>}
        </>
      )}
      <button className="cal-add" onClick={onAdd}>
        <Plus size={10} /> Add a calendar
      </button>
    </div>
  )
}

/** The Schedule card's quick picker: this view's calendars as switches, add one, or the view's full settings. */
export function QuickCalendars({
  p,
  view,
  cals,
  onSave,
  onAdd,
  onMore,
}: {
  p: TodayPrefs
  view: TodayView
  cals: Calendars | null
  onSave: (p: TodayPrefs) => void
  onAdd: () => void
  onMore: () => void
}) {
  return (
    <div className="quick-cals" role="group" aria-label="Calendars in this view">
      <CalendarList p={p} view={view} cals={cals} onSave={onSave} onAdd={onAdd} />
      <button className="quick-cals-more" onClick={onMore}>
        {viewDef(p, view).name} settings…
      </button>
    </div>
  )
}

/** One view's settings: its name and icon, the Focus that opens it, its calendars; remove it (never Everything). */
export function ViewSheet({
  p,
  view,
  s,
  cals,
  onSave,
  onClose,
  onAddCalendar,
}: {
  p: TodayPrefs
  view: TodayView
  s: UIState | null
  cals: Calendars | null
  onSave: (p: TodayPrefs) => void
  onClose: () => void
  onAddCalendar: () => void
}) {
  const def = viewDef(p, view)
  const [name, setName] = useState(def.name)
  const known = s?.focus?.modes ?? []
  const focus = focusForView(p, view, known)
  const [typing, setTyping] = useState(false)
  const [custom, setCustom] = useState('')
  const [sure, setSure] = useState(false)
  const commitName = () => name.trim() && name.trim() !== def.name && onSave(renameView(p, view, name))
  return (
    <Sheet title={`${def.name} view`} onClose={() => (commitName(), onClose())} label="View settings">
      <section className="sheet-sec">
        <label className="sheet-field">
          <span>Name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} onBlur={commitName} onKeyDown={(e) => e.key === 'Enter' && commitName()} aria-label="View name" maxLength={40} />
        </label>
        {view !== 'all' && (
          <div className="icon-pick" role="radiogroup" aria-label="Icon">
            {VIEW_ICONS.map((ic) => (
              <button key={ic} role="radio" aria-checked={def.icon === ic} className={def.icon === ic ? 'on' : ''} onClick={() => onSave(renameView(p, view, def.name, ic))} aria-label={ic}>
                <ViewGlyph icon={ic} size={15} />
              </button>
            ))}
          </div>
        )}
      </section>
      {view !== 'all' && (
        <section className="sheet-sec">
          <h4>
            <Moon size={11} /> Opens with a Focus
          </h4>
          <div className="focus-picks">
            {[...new Set([...known, ...(focus ? [focus] : [])])].map((f) => (
              <button
                key={f}
                className={`chip${focus?.toLowerCase() === f.toLowerCase() ? ' on' : ''}`}
                onClick={() => onSave(setViewFocus(p, view, focus?.toLowerCase() === f.toLowerCase() ? '' : f))}
              >
                {f}
              </button>
            ))}
            {typing ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  if (custom.trim()) onSave(setViewFocus(p, view, custom))
                  setTyping(false)
                  setCustom('')
                }}
              >
                <input autoFocus className="chip-input" value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Focus name" aria-label="Focus name" onBlur={() => setTyping(false)} />
              </form>
            ) : (
              <button className="chip add" onClick={() => setTyping(true)}>
                <Plus size={9} /> {known.length ? 'Other' : 'Type a Focus name'}
              </button>
            )}
          </div>
          <p className="sheet-note">{focus ? `Turning on ${focus} on your Mac opens this view.` : 'Pick a Focus and this view opens when you turn it on.'}</p>
        </section>
      )}
      <section className="sheet-sec">
        <h4>
          <Calendar size={11} /> Calendars in this view
        </h4>
        <CalendarList p={p} view={view} cals={cals} onSave={onSave} onAdd={onAddCalendar} />
      </section>
      {view !== 'all' && (
        <section className="sheet-sec danger">
          {sure ? (
            <div className="sheet-confirm">
              <span>Remove {def.name}? Its cards go too.</span>
              <button className="btn small" onClick={() => setSure(false)}>
                Keep
              </button>
              <button className="btn small danger" onClick={() => (onSave(removeView(p, view)), onClose())}>
                Remove
              </button>
            </div>
          ) : (
            <button className="btn small ghost danger-text" onClick={() => setSure(true)}>
              <Trash size={11} /> Remove this view
            </button>
          )}
        </section>
      )}
    </Sheet>
  )
}

/** Adding a calendar: Google (its secret iCal address, or the account on the Mac), Outlook, iCloud, any iCal link. */
export function AddCalendarSheet({ onClose, onAdded }: { onClose: () => void; onAdded: (f: CalendarFeedInfo) => void }) {
  const [src, setSrc] = useState<'google' | 'outlook' | 'icloud' | 'other' | null>(null)
  const [url, setUrl] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const box = useRef<HTMLInputElement>(null)
  useEffect(() => box.current?.focus(), [src])
  const add = async () => {
    setBusy(true)
    setErr('')
    const r = await window.watson.addCalendarFeed(url, name || undefined)
    setBusy(false)
    if (r.ok && r.feed) onAdded(r.feed)
    else setErr(r.error ?? 'Couldn’t add it.')
  }
  const STEPS: Record<string, { title: string; open?: 'google' | 'outlook' | 'icloud'; steps: ReactNode[] }> = {
    google: {
      title: 'Google Calendar',
      open: 'google',
      steps: [
        <>Open Google Calendar’s settings (button below).</>,
        <>
          On the left, pick the calendar under <b>Settings for my calendars</b>.
        </>,
        <>
          In <b>Integrate calendar</b>, copy the <b>Secret address in iCal format</b> and paste it here.
        </>,
      ],
    },
    outlook: {
      title: 'Outlook',
      open: 'outlook',
      steps: [
        <>
          Open Outlook’s <b>Shared calendars</b> settings.
        </>,
        <>
          Under <b>Publish a calendar</b>, pick the calendar and <b>Can view all details</b>, then Publish.
        </>,
        <>
          Copy the <b>ICS</b> link and paste it here.
        </>,
      ],
    },
    icloud: {
      title: 'iCloud (another Apple ID)',
      open: 'icloud',
      steps: [
        <>In iCloud Calendar, click the share icon next to the calendar.</>,
        <>
          Turn on <b>Public Calendar</b> and copy the link.
        </>,
        <>Paste it here.</>,
      ],
    },
    other: { title: 'Any calendar link', steps: [<>Paste a calendar’s iCal address (it often ends in .ics, or starts with webcal://).</>] },
  }
  if (!src)
    return (
      <Sheet title="Add a calendar" onClose={onClose}>
        <div className="cal-sources">
          <button className="cal-source" onClick={() => setSrc('google')} data-src="google">
            <CalLogo src="google" size={32} />
            <span>
              <b>Google Calendar</b>
              <em>Link a calendar by its private address</em>
            </span>
          </button>
          <button className="cal-source" onClick={() => setSrc('outlook')} data-src="outlook">
            <CalLogo src="outlook" size={32} />
            <span>
              <b>Outlook</b>
              <em>A published calendar link</em>
            </span>
          </button>
          <button className="cal-source" onClick={() => setSrc('icloud')} data-src="icloud">
            <CalLogo src="icloud" size={32} />
            <span>
              <b>iCloud or another Apple ID</b>
              <em>A shared calendar link</em>
            </span>
          </button>
          <button className="cal-source" onClick={() => setSrc('other')} data-src="other">
            <CalLogo src="other" size={32} />
            <span>
              <b>Any iCal link</b>
              <em>Sports, school, holidays…</em>
            </span>
          </button>
        </div>
        <div className="cal-mac">
          <p>
            <b>Prefer the whole account?</b> Add Google or Outlook to your Mac in Internet Accounts: its calendars then show up here on their own, and Watson can add events to them too.
          </p>
          <button className="btn small" onClick={() => window.watson.todayOpen('accounts')}>
            Open Internet Accounts
          </button>
        </div>
      </Sheet>
    )
  const info = STEPS[src]
  return (
    <Sheet title={info.title} onClose={onClose} back={() => (setSrc(null), setErr(''))}>
      <ol className="cal-steps">
        {info.steps.map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </ol>
      {info.open && (
        <button className="btn small" onClick={() => window.watson.todayOpen(info.open!)}>
          Open {info.title} settings
        </button>
      )}
      <form
        className="cal-form"
        onSubmit={(e) => {
          e.preventDefault()
          if (url.trim() && !busy) void add()
        }}
      >
        <label className="sheet-field">
          <span>Address</span>
          <input
            ref={box}
            value={url}
            onChange={(e) => (setUrl(e.target.value), setErr(''))}
            placeholder="https://calendar.google.com/calendar/ical/…/basic.ics"
            aria-label="Calendar address"
            spellCheck={false}
          />
        </label>
        <label className="sheet-field">
          <span>Name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Work (optional)" aria-label="Calendar name" maxLength={60} />
        </label>
        <p className="sheet-note">
          <Lock size={10} /> The address works like a password: Watson keeps it encrypted on this Mac and only uses it to read the calendar.
        </p>
        {err && <div className="card-err">{err}</div>}
        <button className="btn primary" disabled={!url.trim() || busy}>
          {busy ? 'Checking…' : 'Add calendar'}
        </button>
      </form>
    </Sheet>
  )
}

/**
 * Focus sync: whether Watson can see the Mac's Focus (Full Disk Access, read-only, two small files), one button to the
 * exact Settings page, and it notices by itself once it's allowed. Follow on/off, and which Focus opens which view.
 */
export function FocusSheet({ p, s, onSave, onClose }: { p: TodayPrefs; s: UIState | null; onSave: (p: TodayPrefs) => void; onClose: () => void }) {
  const f = s?.focus
  const ok = f?.access === 'ok' || f?.source === 'shortcut'
  const [waiting, setWaiting] = useState(false)
  // After "Open Settings": look every 2 s for 2 minutes (and when Watson comes back to the front).
  useEffect(() => {
    if (!waiting || ok) return
    const t = setInterval(() => window.watson.refreshFocus(), 2000)
    const stop = setTimeout(() => setWaiting(false), 120_000)
    const back = () => window.watson.refreshFocus()
    window.addEventListener('focus', back)
    return () => {
      clearInterval(t)
      clearTimeout(stop)
      window.removeEventListener('focus', back)
    }
  }, [waiting, ok])
  const known = f?.modes ?? []
  return (
    <Sheet title="Focus" onClose={onClose}>
      <section className={`focus-status${f?.name ? ' on' : ''}`}>
        <span className="focus-moon" aria-hidden>
          <Moon size={16} />
        </span>
        <div>
          <b>{f?.name ? `${f.name} is on` : 'No Focus is on'}</b>
          <span>{ok ? (p.followFocus ? 'Today switches with your Mac’s Focus.' : 'Today stays on the view you pick.') : 'Your Focuses are already on your Mac. Watson just needs to see them.'}</span>
        </div>
        <label className="switch-row" title="Open the matching view when a Focus turns on">
          <span>Follow Focus</span>
          <input type="checkbox" role="switch" checked={p.followFocus} onChange={(e) => onSave({ ...p, followFocus: e.target.checked })} aria-label="Follow Focus" />
          <i aria-hidden />
        </label>
      </section>
      {!ok && (
        <section className="focus-setup">
          <h4>One permission, then it’s automatic</h4>
          <ol className="cal-steps">
            <li>
              Open <b>Full Disk Access</b>.
            </li>
            <li>
              Turn on <b>Watson</b> in the list. Watson only reads which Focus is on, nothing else.
            </li>
          </ol>
          <div className="focus-setup-row">
            <button
              className="btn primary"
              onClick={() => {
                window.watson.todayOpen('fullDisk')
                setWaiting(true)
              }}
            >
              Open Full Disk Access
            </button>
            {waiting && (
              <span className="focus-wait">
                <span className="spinner" /> Waiting for it to be turned on…
              </span>
            )}
          </div>
          <details className="focus-alt">
            <summary>Rather not? Use a Shortcuts automation instead</summary>
            <p>
              In <b>Shortcuts → Automation</b>, add “When Work turns on” → <b>Open URL</b> <code>watson://focus?name=Work</code>, and “When Work turns off” → <code>watson://focus?off</code>. Repeat
              for each Focus.
            </p>
          </details>
        </section>
      )}
      {ok && (
        <p className="focus-ok">
          <Check size={11} /> {known.length ? `Synced with your Mac’s Focuses: ${known.slice(0, 4).join(', ')}${known.length > 4 ? '…' : ''}.` : 'Connected. Turning on a Focus switches Today within seconds.'}
        </p>
      )}
      <section className="sheet-sec">
        <h4>Which view each Focus opens</h4>
        <div className="focus-map-list">
          {p.views
            .filter((v) => v.id !== 'all')
            .map((v) => {
              const cur = focusForView(p, v.id, known)
              return (
                <label key={v.id} className="focus-map-row">
                  <span className="focus-map-view">
                    <ViewGlyph icon={v.icon} size={13} /> {v.name}
                  </span>
                  <select value={cur ?? ''} onChange={(e) => onSave(setViewFocus(p, v.id, e.target.value))} aria-label={`Focus for ${v.name}`}>
                    <option value="">{cur ? 'No Focus' : `A Focus named “${v.name}”`}</option>
                    {[...new Set([...known, ...(cur ? [cur] : [])])].map((k) => (
                      <option key={k} value={k}>
                        {k}
                      </option>
                    ))}
                  </select>
                </label>
              )
            })}
        </div>
        {/* Only when Watson knows of no Focus at all: people who have Focuses never see a setup step. */}
        {ok && !known.length && (
          <button className="glass-btn" onClick={() => window.watson.todayOpen('focus')}>
            Make a Focus on your Mac
          </button>
        )}
      </section>
    </Sheet>
  )
}

/** Each card's picture in the gallery (a small glyph on its tinted tile). */
export const KIND_ICON: Record<CardKind, ReactNode> = {
  now: <Sparkle size={15} />,
  events: <Calendar size={15} />,
  reminders: <Check size={15} />,
  inbox: <Envelope size={15} />,
  people: <span className="people-glyph" aria-hidden />,
  done: <Check size={15} />,
  widgets: <span className="grid-glyph" aria-hidden />,
  agents: <span className="team-glyph" aria-hidden />,
  insights: <span className="bars-glyph" aria-hidden />,
  mac: <span className="mac-glyph" aria-hidden />,
  widget: <span className="grid-glyph" aria-hidden />,
  section: <SectionGlyph />,
}

/** A title over lines: the picture for a section. */
export function SectionGlyph({ size = 15 }: { size?: number }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden>
      <path d="M2.5 3.5h7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <rect x="2.5" y="7" width="5" height="6" rx="1.4" fill="currentColor" opacity="0.55" />
      <rect x="9" y="7" width="4.5" height="6" rx="1.4" fill="currentColor" opacity="0.55" />
    </svg>
  )
}

/** A card's pane in the gallery: what it shows, a sketch of it at its width, and Add (a Reminders card picks its list). */
export function CardPane({ kind, view, onAdd }: { kind: CardKind; view: string; onAdd: (list?: string) => void }) {
  const info = CARD_INFO[kind]
  const [lists, setLists] = useState<string[] | null>(null)
  const [list, setList] = useState('')
  const [added, setAdded] = useState(false)
  useEffect(() => {
    if (kind === 'reminders') void window.watson.todayReminders().then((r) => setLists(r.lists))
  }, [kind])
  return (
    <div className={`card-pane g-${kind}`} data-kind={kind}>
      <header className="wg-head">
        <span className={`gallery-icon big g-${kind}`}>{KIND_ICON[kind]}</span>
        <div>
          <h2>{info.title}</h2>
          <p>{info.about}</p>
        </div>
      </header>
      {kind === 'reminders' && (
        <div className="wg-param wg-notes-pick" role="radiogroup" aria-label="Which list">
          {['', ...(lists ?? [])].map((l) => (
            <button key={l || 'all'} role="radio" aria-checked={list === l} className={`wg-note-chip${list === l ? ' on' : ''}`} onClick={() => setList(l)}>
              {l || 'All lists'}
            </button>
          ))}
        </div>
      )}
      <div className={`card-sketch ${info.size}`} aria-hidden>
        <span className="sk-title" />
        <span className="sk-line" />
        <span className="sk-line short" />
        <span className="sk-line" />
      </div>
      <div className="pane-foot">
        <span className="pane-size">{info.size === 'full' ? 'Wide' : 'Half width'} · change it later from its menu</span>
        <button
          className={`btn primary${added ? ' done' : ''}`}
          data-add={kind}
          onClick={() => {
            onAdd(list || undefined)
            setAdded(true)
          }}
          disabled={added && !info.multiple}
        >
          {added ? (
            <>
              <Check size={11} /> Added
            </>
          ) : (
            `Add to ${view}`
          )}
        </button>
      </div>
    </div>
  )
}

const SECTION_IDEAS = ['Morning', 'School', 'Work', 'Health', 'Money', 'Family', 'Projects', 'Fun']

/** A new section: your own title (or one of a few ideas). What you add next goes under it. */
export function SectionPane({ onAdd }: { onAdd: (title: string) => void }) {
  const [title, setTitle] = useState('')
  const [added, setAdded] = useState<string | null>(null)
  const add = (t: string) => {
    if (!t.trim()) return
    onAdd(t)
    setAdded(t.trim())
    setTitle('')
  }
  return (
    <div className="card-pane section-pane">
      <header className="wg-head">
        <span className="gallery-icon big g-section">
          <SectionGlyph size={20} />
        </span>
        <div>
          <h2>Section</h2>
          <p>A title of your own over a group of cards. Fold it away with its arrow; drag cards in and out.</p>
        </div>
      </header>
      <form
        className="section-form"
        onSubmit={(e) => {
          e.preventDefault()
          add(title)
        }}
      >
        <input className="wg-input wide" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title, like “This week”" aria-label="Section title" maxLength={40} />
        <button className="btn primary" disabled={!title.trim()}>
          Add section
        </button>
      </form>
      <div className="section-ideas">
        {SECTION_IDEAS.map((t) => (
          <button key={t} className="wg-note-chip" onClick={() => add(t)}>
            {t}
          </button>
        ))}
      </div>
      <div className="section-sketch" aria-hidden>
        <b>{added ?? (title.trim() || 'This week')}</b>
        <span />
        <span />
        <span className="wide" />
      </div>
      {added && (
        <p className="pane-note">
          <Check size={11} /> “{added}” added. Widgets and cards you add now go under it.
        </p>
      )}
    </div>
  )
}
