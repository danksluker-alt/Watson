// The dashboard's first page, a workspace laid out like an iPhone's Today view: a greeting with the day at a glance, your
// views (Everything plus School, Work, Personal or your own; the Mac's Focus can open one), the class or meeting on now
// with one tap to record it into notes, and the view's cards. Edit wiggles the cards: drag to move, − to remove, a
// size switch, + to add from the gallery. Each view keeps its own cards and calendars (Apple's, and Google/Outlook
// calendars linked by address). Rules in src/shared/today.ts, saved in settings `today`; cards in TodayCards.tsx,
// sheets in TodaySheets.tsx.
import { Mascot } from './components/Mascot'
import { FaceEditor } from './FaceEditor'
import { FaceMenu } from './FaceMenu'
import type { Mood } from '@shared/mascot'

type Reaction = 'hop' | 'wink' | 'spin' | 'wow'
const REACTIONS: Reaction[] = ['hop', 'wink', 'wow', 'spin']
const REACTION_MOOD: Record<Reaction, Mood> = { hop: 'hello', wink: 'ok', wow: 'eager', spin: 'done' }
import { moodOf } from '@shared/mascot'
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { createPortal } from 'react-dom'
import type { CalEvent, HistoryData, Settings, UIState } from '@shared/types'
import {
  activeView,
  addCard,
  addPerson,
  addView,
  addWidget,
  forYou,
  calendarShown,
  CARD_INFO,
  cleanToday,
  momentNow,
  moveCard,
  removeCard,
  removePerson,
  resetView,
  resizeCard,
  setCardList,
  shownSizes,
  syncFocusViews,
  viewDef,
  type CalendarKey,
  type TodayCard,
  type TodayPrefs,
  type TodayView,
  type ViewIcon,
  replaceCard,
  replaceWithWidget,
  setCardHours,
  setCardHeight,
} from '@shared/today'
import { Orb } from './components/Orb'
import { Bell, Check, Minus, Moon, Plus } from './components/Icons'
import type { AlertMode } from '@shared/notifyPolicy'
import { NotifyMenu } from './NotifyMenu'
import {
  AgentsCard,
  BellOff,
  DoneCard,
  EventsCard,
  InboxCard,
  Insights,
  MomentCard,
  NowCard,
  PeopleCard,
  RemindersCard,
  SuggestionCard,
  useReload,
  WidgetCard,
  WidgetsCard,
  type OpenTab,
} from './TodayCards'
import { AddCalendarSheet, FocusSheet, GallerySheet, QuickCalendars, Sheet, ViewGlyph, ViewSheet, type Calendars } from './TodaySheets'

function greeting(now: Date, s: Settings | null): string {
  const h = now.getHours()
  const part = h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
  const who = s?.address === 'name' && s.userName ? `, ${s.userName}` : s?.address === 'sir' ? ', sir' : s?.address === 'maam' ? ', ma’am' : ''
  return `${part}${who}`
}

const calKey = (e: CalEvent): CalendarKey => (e.feed ? `feed:${e.feed}` : `apple:${e.calendar}`)

type SheetName = null | 'gallery' | 'focus' | 'view' | 'addCal' | 'newView'

export function TodayPage({ s, h, onOpen, onSuggestions }: { s: UIState | null; h: HistoryData; onOpen: (tab: OpenTab) => void; onSuggestions?: (asks: { id: string; label: string; ask: string }[]) => void }) {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [prefs, setPrefs] = useState<TodayPrefs | null>(null)
  const [editing, setEditing] = useState(false)
  const [sheet, setSheet] = useState<SheetName>(null)
  // Where "Add a calendar" goes back to: the view's settings when it was opened from there, else the page.
  const [calBack, setCalBack] = useState<SheetName>(null)
  const addCalendar = (back: SheetName) => (setCalBack(back), setSheet('addCal'))
  // The setup's "Your people": the People card comes into view with its search open.
  const [findPerson, setFindPerson] = useState(0)
  const [calOpen, setCalOpen] = useState(false)
  // What the cards found (for the For you row): overdue reminders, unread mail.
  const [counts, setCounts] = useState({ overdue: 0, unread: 0 })
  const onOverdue = useCallback((n: number) => setCounts((c) => (c.overdue === n ? c : { ...c, overdue: n })), [])
  const onUnread = useCallback((n: number) => setCounts((c) => (c.unread === n ? c : { ...c, unread: n })), [])
  const [dragId, setDragId] = useState<string | null>(null)
  const [events, setEvents] = useState<CalEvent[] | null>(null)
  const [cals, setCals] = useState<Calendars | null>(null)
  const [now, setNow] = useState(() => new Date())
  // Opening the dashboard: Watson's face says hello for a moment, then shows what Watson is doing.
  const [hello, setHello] = useState(true)
  useEffect(() => {
    const t = setTimeout(() => setHello(false), 2200)
    return () => clearTimeout(t)
  }, [])

  useReload(() => {
    void window.watson.getSettings().then(async (st) => {
      setSettings(st)
      if (st.today) return setPrefs((p) => p ?? cleanToday(st.today))
      // The first time: views that fit this person (no School view for someone with nothing school-like on the Mac).
      const hints = await window.watson.todayHints().catch(() => undefined)
      const first = cleanToday(null, hints)
      setPrefs((p) => p ?? first)
      void window.watson.setSettings({ today: first })
    })
  }, [])
  // Events stay live: read again whenever Calendar changes (here, in the Calendar app, from a phone) and on focus.
  const loadEvents = useCallback(() => void window.watson.todayEvents(4).then((r) => setEvents(r.events)), [])
  useReload(loadEvents, [loadEvents])
  const loadCals = useCallback(() => void window.watson.todayCalendars().then(setCals), [])
  useEffect(loadCals, [loadCals])
  useEffect(() => window.watson.refreshFocus(), [])
  // The clock moves only while something counts down (a timer, a recording), else once a minute.
  const counting = (s?.timers.length ?? 0) > 0 || Boolean(s?.recording)
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), counting ? 1000 : 30_000)
    return () => clearInterval(t)
  }, [counting])

  // Notifications on the pill: one switch, here and on the card.
  const alertMode: AlertMode = settings?.alertMode === 'off' ? 'off' : 'on'
  const [notifyOpen, setNotifyOpen] = useState(false)
  const closeNotify = useCallback(() => setNotifyOpen(false), [])
  const setAlertMode = (m: AlertMode) => {
    setSettings((st) => st && { ...st, alertMode: m })
    void window.watson.setSettings({ alertMode: m })
  }

  const save = useCallback((next: TodayPrefs) => {
    setPrefs(next)
    void window.watson.setSettings({ today: next })
  }, [])

  const focus = s?.focus?.name ?? null
  const p = prefs ?? cleanToday(null)
  // The Mac's own Focuses become views by themselves (once each), and Today follows them: nothing to set up.
  const focusSeen = s?.focus?.access === 'ok' || Boolean(s?.focus?.source)
  const macFocuses = (s?.focus?.modes ?? []).join('|')
  useEffect(() => {
    if (!prefs || !macFocuses) return
    const next = syncFocusViews(prefs, macFocuses.split('|'))
    if (next !== prefs) save(next)
  }, [prefs, macFocuses, save])
  const { view, byFocus } = activeView(p, focus)
  const def = viewDef(p, view)
  const allCards = p.layouts[view] ?? []
  // "Right now" with nothing running says nothing useful: it steps aside (Edit still shows it, to move or remove).
  const busy =
    (s?.jobs ?? []).some((j) => !['done', 'failed'].includes(j.status)) ||
    (s?.asks ?? []).some((a) => a.state === 'open' || a.state === 'sending') ||
    (s?.timers?.length ?? 0) > 0 ||
    (s?.coding?.sessions ?? []).some((c) => c.working)
  const cards = editing || busy ? allCards : allCards.filter((c) => c.kind !== 'now')
  // Widgets with a card of their own on this view: the widgets card leaves them out.
  const ownCards = [...new Set(allCards.flatMap((c) => (c.kind === 'reminders' ? ['reminders'] : c.kind === 'events' ? ['calendar'] : c.kind === 'inbox' ? ['mail'] : c.kind === 'widget' && c.widget ? [c.widget.kind] : [])))]
  const sizes = shownSizes(cards)
  // The view's calendars over the next four days (the Schedule card), and today's alone (everything else on Today).
  const weekEvents = useMemo(() => (events ? events.filter((e) => calendarShown(p, view, calKey(e))) : null), [events, p, view])
  const dayKey = now.toDateString()
  const viewEvents = useMemo(() => {
    if (!weekEvents) return null
    const d0 = new Date(dayKey).getTime()
    return weekEvents.filter((e) => e.start < d0 + 86_400_000 && e.end > d0)
  }, [weekEvents, dayKey])
  const moment = viewEvents ? momentNow(viewEvents, now.getTime(), view, p.dismissed) : null
  // A recording started from Today keeps its card until it ends, even past the event.
  const shownMoment =
    moment ??
    (s?.recording && viewEvents
      ? (() => {
          const e = viewEvents.find((x) => x.title === s.recording!.title)
          return e ? { kind: s.recording!.kind === 'lecture' ? ('class' as const) : ('meeting' as const), event: e, key: 'rec', live: true, phase: 'live' as const } : null
        })()
      : null)
  const viewCals = (
    cals ? [...cals.apple.map((c) => ({ key: `apple:${c.name}` as CalendarKey, ...c })), ...cals.feeds.map((f) => ({ key: `feed:${f.id}` as CalendarKey, name: f.name, color: f.color }))] : []
  ).filter((c) => calendarShown(p, view, c.key))

  const nextEvent = (viewEvents ?? []).filter((e) => !e.allDay && e.start > now.getTime()).sort((a, b) => a.start - b.start)[0] ?? null
  const suggestions = forYou(view, { hour: now.getHours(), overdue: counts.overdue, unread: counts.unread, next: nextEvent, now: now.getTime() })
  // For you lives in the Ask box now: it shows these when the box is clicked.
  const suggestionKey = suggestions.map((x) => `${x.id}:${x.label}:${x.ask}`).join('|')
  useEffect(() => {
    onSuggestions?.(editing ? [] : suggestions)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggestionKey, editing, onSuggestions])
  useEffect(() => () => onSuggestions?.([]), [onSuggestions])

  const pickView = (v: TodayView) => {
    // Picking by hand while a Focus holds another view: the Focus stops steering until you turn following back on.
    if (byFocus && v !== view) return save({ ...p, view: v, followFocus: false })
    save({ ...p, view: v })
  }
  const onDrop = (e: DragEvent, target: string) => {
    e.preventDefault()
    if (dragId && dragId !== target) save(moveCard(p, view, dragId, target))
    setDragId(null)
  }

  // The face: a tap makes him react (hop, wink, look around, wide eyes) and shows the pen that opens his editor.
  const [reaction, setReaction] = useState<{ kind: Reaction; n: number } | null>(null)
  const [penShown, setPenShown] = useState(false)
  const [faceEditor, setFaceEditor] = useState(false)
  const [faceMenu, setFaceMenu] = useState(false)
  // Press and hold (or right-click) a card: its menu. Change… swaps it for another card in its place.
  const [cardMenu, setCardMenu] = useState<{ id: string; x: number; y: number } | null>(null)
  const [replacing, setReplacing] = useState<string | null>(null)
  const closeFaceMenu = useCallback(() => setFaceMenu(false), [])
  useEffect(() => {
    if (!reaction) return
    const t = setTimeout(() => setReaction(null), 1400)
    return () => clearTimeout(t)
  }, [reaction])
  useEffect(() => {
    if (!penShown) return
    const t = setTimeout(() => setPenShown(false), 5000)
    return () => clearTimeout(t)
  }, [penShown, reaction])

  // The day at a glance, under the greeting: what's left, what's due, who's working.
  const left = (viewEvents ?? []).filter((e) => !e.allDay && e.end > now.getTime()).length
  const working = (s?.jobs ?? []).filter((j) => !['done', 'failed'].includes(j.status)).length + (s?.coding?.sessions ?? []).filter((c) => c.working).length
  const glance = [left ? `${left} event${left === 1 ? '' : 's'} left` : viewEvents?.length ? 'Done with today’s events' : '', working ? `${working} AI${working === 1 ? '' : 's'} working` : ''].filter(
    Boolean,
  )

  return (
    <div className={`today-page${editing ? ' editing' : ''}`} data-view={view}>
      {faceEditor && <FaceEditor onClose={() => setFaceEditor(false)} />}
      <header className="today-hero">
        {s?.face !== false ? (
          <span className={`today-face${reaction ? ` react-${reaction.kind}` : ''}${penShown ? ' pen-shown' : ''}`} key={reaction?.n ?? 0}>
            <button
              className="today-face-tap"
              aria-label="Watson: modes and look"
              aria-haspopup="menu"
              aria-expanded={faceMenu}
              title="Modes and look"
              onClick={() => {
                // A tap: a different little reaction each time, his menu (modes, Edit Watson), and the pen shows.
                setReaction((r) => ({ kind: REACTIONS[((r?.n ?? -1) + 1) % REACTIONS.length], n: (r?.n ?? -1) + 1 }))
                setPenShown(true)
                setFaceMenu((o) => !o)
              }}
            />
            <button className="today-face-pen" aria-label="Edit Watson" title="Edit Watson: head, hat, eyes, voice" onClick={() => (setFaceMenu(false), setFaceEditor(true))}>
              <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
                <path d="M11.2 2.2a1.6 1.6 0 0 1 2.3 2.3L5.4 12.6l-3 .8.8-3z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
                <path d="M9.6 3.8l2.6 2.6" stroke="currentColor" strokeWidth="1.6" />
              </svg>
            </button>
            <Mascot
              finish={s?.faceFinish ?? 'phosphor'}
              mood={
                reaction && s?.phase === 'idle'
                  ? REACTION_MOOD[reaction.kind]
                  : hello && s?.phase === 'idle'
                  ? 'hello'
                  : moodOf({
                      phase: s?.phase ?? 'idle',
                      error: Boolean(s?.error),
                      needsYou: Boolean(s?.confirm || s?.held),
                      musicPlaying: Boolean(s?.nowPlaying?.playing),
                      modeColor: s?.mode?.color ?? s?.turnArea?.color,
                    })
              }
              size={54}
              modeColor={s?.mode?.color ?? s?.turnArea?.color}
              still={Boolean(s?.faceStill)}
            />
            {s?.mode && <i className="today-face-mode" style={{ ['--mode' as string]: s.mode.color }} title={`${s.mode.name} mode`} aria-hidden />}
          </span>
        ) : (
          <Orb phase={s?.phase ?? 'idle'} size={44} area={s?.turnArea ?? undefined} />
        )}
        {faceMenu && <FaceMenu s={s} onClose={closeFaceMenu} onEdit={() => setFaceEditor(true)} onAllModes={() => onOpen('modes')} />}
        <div className="today-hero-text">
          <h1>{greeting(now, settings)}</h1>
          <p>
            {now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
            {glance.map((g) => (
              <span key={g} className="hero-glance">
                {g}
              </span>
            ))}
          </p>
        </div>
      </header>

      <nav className="today-views" aria-label="Views">
        <div className="view-chips" role="tablist">
          {p.views.map((v) => {
            const on = v.id === view
            return (
              <button
                key={v.id}
                role="tab"
                aria-selected={on}
                className={`view-chip${on ? ' on' : ''}`}
                data-view-id={v.id}
                // A click on the view you're on opens its settings (name, Focus, calendars).
                onClick={() => (on ? setSheet('view') : pickView(v.id))}
                title={on ? `${v.name}: settings` : v.name}
              >
                <ViewGlyph icon={v.icon} size={13} />
                <span>{v.name}</span>
                {on && byFocus && (
                  <span className="view-by-focus" title={`Opened by your ${focus} Focus`}>
                    <Moon size={9} />
                  </span>
                )}
              </button>
            )
          })}
          <button className="view-chip add" onClick={() => setSheet('newView')} aria-label="New view" title="New view">
            <Plus size={11} />
          </button>
        </div>
        {/* Focus, notifications and Edit: three quiet round icons side by side (the words are in their tooltips). */}
        <div className="today-tools">
          <button
            className={`focus-chip tool-dot${focus ? ' on' : ''}${p.followFocus ? ' following' : ''}`}
            onClick={() => setSheet('focus')}
            aria-label={focus ? `Focus: ${focus}` : 'Focus'}
            data-focus={focus ?? ''}
            title={focus ? `${focus} Focus${p.followFocus ? ' · Today follows it' : ''}` : !focusSeen ? 'Let Today follow your Mac’s Focus' : p.followFocus ? 'No Focus on · Today follows your Mac’s Focus' : 'Not following Focus'}
          >
            <Moon size={13} />
          </button>
          <span className="notify-anchor">
            <button
              className={`focus-chip alerts-chip tool-dot${alertMode === 'on' ? ' on' : ''}${notifyOpen ? ' open' : ''}`}
              aria-haspopup="dialog"
              aria-expanded={notifyOpen}
              aria-label={alertMode === 'on' ? 'Notifications: on' : 'Notifications: off'}
              onClick={() => setNotifyOpen((o) => !o)}
              title={alertMode === 'on' ? 'Notifications: on' : 'Notifications: off'}
            >
              {alertMode === 'on' ? <Bell size={13} /> : <BellOff size={13} />}
            </button>
            {notifyOpen && <NotifyMenu mode={alertMode} onMode={setAlertMode} changed={s?.alertsAt} onClose={closeNotify} />}
          </span>
          <button
            className={`today-edit tool-dot${editing ? ' on' : ''}`}
            onClick={() => {
              setEditing(!editing)
              setSheet(null)
              if (!editing && !p.edited) save({ ...p, edited: true })
            }}
            aria-pressed={editing}
            aria-label={editing ? 'Done' : 'Edit'}
            title={editing ? 'Done arranging' : 'Arrange, resize and add cards'}
          >
            {editing ? <Check size={13} /> : <Grid4 />}
          </button>
        </div>
      </nav>

      {!p.setupDone && !editing && (
        <SetupCard
          steps={[
            { id: 'calendars', label: 'Your calendars', hint: 'Apple’s are in already. Add Google or Outlook.', done: Boolean(cals && cals.feeds.length > 0), go: () => addCalendar(null) },
            {
              id: 'people',
              label: 'Your people',
              hint: 'The ones you message most',
              done: p.people.length > 0,
              go: () => {
                if (!allCards.some((c) => c.kind === 'people')) save(addCard(p, view, 'people', undefined, 1))
                setFindPerson((n) => n + 1)
              },
            },
            { id: 'focus', label: 'Follow your Focus', hint: 'Your Mac’s Focuses switch Today', done: focusSeen, go: () => setSheet('focus') },
            { id: 'edit', label: 'Make it yours', hint: 'Move, resize, add cards', done: p.edited, go: () => (setEditing(true), save({ ...p, edited: true }), window.scrollTo?.(0, 0)) },
          ]}
          onClose={() => save({ ...p, setupDone: true })}
        />
      )}

      <AnimatePresence initial={false}>
        {shownMoment && !editing && (
          <motion.div key={shownMoment.key} initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0, marginBottom: 0 }} transition={{ duration: 0.28 }}>
            <MomentCard m={shownMoment} s={s} now={now} onDismiss={() => save({ ...p, dismissed: [...p.dismissed, shownMoment.key].slice(-20) })} />
          </motion.div>
        )}
      </AnimatePresence>

      <div className="today-cards">
        {cards.map((c, i) => (
          <CardFrame
            key={c.id}
            c={c}
            shown={editing ? c.size : sizes[i]}
            editing={editing}
            index={i}
            dragging={dragId === c.id}
            onDragStart={() => setDragId(c.id)}
            onDragEnd={() => setDragId(null)}
            onDrop={(e) => onDrop(e, c.id)}
            onMove={(d) => save(moveCard(p, view, c.id, d))}
            onResize={() => save(resizeCard(p, view, c.id))}
            onRemove={() => save(removeCard(p, view, c.id))}
            onList={(l) => save(setCardList(p, view, c.id, l))}
            onSize={(size) => size !== c.size && save(resizeCard(p, view, c.id, size))}
            onHours={(hours) => save(setCardHours(p, view, c.id, hours))}
            onHeight={(height) => save(setCardHeight(p, view, c.id, height))}
            onResized={(size, height) => {
              const sized = size !== c.size ? resizeCard(p, view, c.id, size) : p
              save(height !== undefined ? setCardHeight(sized, view, c.id, height) : sized)
            }}
            onMenu={(x, y) => setCardMenu({ id: c.id, x, y })}
            count={cards.length}
          >
            <CardBody
              c={c}
              ownCards={ownCards}
              s={s}
              h={h}
              now={now}
              editing={editing}
              onOpen={onOpen}
              plan={settings?.modelSource === 'plan'}
              events={weekEvents}
              cals={viewCals}
              onCalendars={() => setCalOpen(!calOpen)}
              calOpen={calOpen}
              picker={<QuickCalendars p={p} view={view} cals={cals} onSave={save} onAdd={() => (setCalOpen(false), addCalendar(null))} onMore={() => (setCalOpen(false), setSheet('view'))} />}
              onOverdue={onOverdue}
              onUnread={onUnread}
              people={p.people}
              onAddPerson={(n) => save(addPerson(p, n))}
              findPerson={findPerson}
              onRemovePerson={(n) => save(removePerson(p, n))}
              peopleSort={p.peopleSort}
              onPeopleSort={(sort) => save({ ...p, peopleSort: sort })}
            />
          </CardFrame>
        ))}
        {editing && (
          <div className="today-add-wrap">
            <button className="today-add glass-btn" onClick={() => setSheet('gallery')}>
              <Plus size={14} /> Add a card
            </button>
            <button className="glass-btn today-reset" onClick={() => save(resetView(p, view))}>
              Reset {def.name}
            </button>
          </div>
        )}
        {!cards.length && !editing && (
          <div className="today-empty">
            <p>{def.name} has no cards yet.</p>
            <button className="btn small primary" onClick={() => setSheet('gallery')}>
              Add cards
            </button>
          </div>
        )}
      </div>

      {sheet === 'gallery' && (
        <GallerySheet
          p={p}
          view={view}
          onClose={() => (setSheet(null), setReplacing(null))}
          // From a card's hold menu (Change…): the pick takes that card's place.
          onAdd={(k, list) => (save(replacing ? replaceCard(p, view, replacing, k, list) : addCard(p, view, k, list)), setSheet(null), setReplacing(null))}
          onAddWidget={(k, params) => (save(replacing ? replaceWithWidget(p, view, replacing, k, params) : addWidget(p, view, k, params)), setSheet(null), setReplacing(null))}
        />
      )}
      <AnimatePresence>
        {cardMenu && (() => {
          const at = cards.findIndex((x) => x.id === cardMenu.id)
          const c = cards[at]
          if (!c) return null
          return (
            <CardMenu
              key="menu"
              x={cardMenu.x}
              y={cardMenu.y}
              title={c.kind === 'widget' && c.widget ? c.widget.kind.replace(/^./, (x) => x.toUpperCase()) : CARD_INFO[c.kind].title}
              onClose={() => setCardMenu(null)}
              items={[
                { label: 'Change…', act: () => (setReplacing(c.id), setSheet('gallery')) },
                { label: c.size === 'half' ? 'Make it wide' : 'Make it half width', act: () => save(resizeCard(p, view, c.id)) },
                ...(c.kind === 'events' && c.hours ? [{ label: 'Fit to my day', act: () => save(setCardHours(p, view, c.id, null)) }] : []),
                ...(c.height ? [{ label: 'Fit to content', act: () => save(setCardHeight(p, view, c.id, null)) }] : []),
                // Past the visible neighbour (a hidden "Right now" card in between would swallow a one-step move).
                ...(at > 0 ? [{ label: 'Move up', act: () => save(moveCard(p, view, c.id, cards[at - 1].id)) }] : []),
                ...(at < cards.length - 1 ? [{ label: 'Move down', act: () => save(moveCard(p, view, c.id, cards[at + 1].id)) }] : []),
                { label: 'Edit Today', act: () => (setEditing(true), !p.edited && save({ ...p, edited: true })) },
                { label: 'Remove', act: () => save(removeCard(p, view, c.id)), danger: true },
              ]}
            />
          )
        })()}
      </AnimatePresence>
      {sheet === 'focus' && <FocusSheet p={p} s={s} onSave={save} onClose={() => setSheet(null)} />}
      {sheet === 'view' && <ViewSheet p={p} view={view} s={s} cals={cals} onSave={save} onClose={() => setSheet(null)} onAddCalendar={() => addCalendar('view')} />}
      {sheet === 'addCal' && (
        <AddCalendarSheet
          onClose={() => setSheet(calBack)}
          onAdded={() => {
            loadCals()
            void window.watson.todayEvents().then((r) => setEvents(r.events))
            setSheet(calBack)
          }}
        />
      )}
      {sheet === 'newView' && <NewViewSheet p={p} onClose={() => setSheet(null)} onAdd={(n, ic) => (save(addView(p, n, ic)), setSheet(null))} />}
    </div>
  )
}

/** "Make Today yours": four steps a new person can take (each one tap), ticked off as they happen; × puts it away. */
function SetupCard({ steps, onClose }: { steps: { id: string; label: string; hint: string; done: boolean; go: () => void }[]; onClose: () => void }) {
  const left = steps.filter((x) => !x.done).length
  useEffect(() => {
    if (left) return
    const t = setTimeout(onClose, 2500)
    return () => clearTimeout(t)
  }, [left, onClose])
  return (
    <section className="setup-strip" aria-label="Make Today yours">
      <header>
        <b>{left ? 'Make Today yours' : 'All set'}</b>
        <span>{left ? `${steps.length - left} of ${steps.length}` : 'Today is yours now.'}</span>
        <button className="moment-x" aria-label="Put away" title="Put away" onClick={onClose}>
          ×
        </button>
      </header>
      <div className="setup-steps">
        {steps.map((x) => (
          <button key={x.id} className={`setup-step${x.done ? ' done' : ''}`} data-step={x.id} onClick={x.go} disabled={x.done}>
            <i aria-hidden>{x.done ? <Check size={10} /> : null}</i>
            <span>
              <b>{x.label}</b>
              <em>{x.hint}</em>
            </span>
          </button>
        ))}
      </div>
    </section>
  )
}

/** A new view: one of the usual ones you don't have, or your own name and icon. */
function NewViewSheet({ p, onAdd, onClose }: { p: TodayPrefs; onAdd: (name: string, icon: ViewIcon) => void; onClose: () => void }) {
  const [name, setName] = useState('')
  const [icon, setIcon] = useState<ViewIcon>('star')
  const ideas = (
    [
      { name: 'School', icon: 'school' },
      { name: 'Work', icon: 'work' },
      { name: 'Personal', icon: 'personal' },
      { name: 'Home', icon: 'home' },
      { name: 'Fitness', icon: 'gym' },
      { name: 'Church', icon: 'church' },
      { name: 'Side project', icon: 'code' },
      { name: 'Travel', icon: 'travel' },
    ] as { name: string; icon: ViewIcon }[]
  ).filter((i) => !p.views.some((v) => v.name.toLowerCase() === i.name.toLowerCase()))
  return (
    <Sheet title="New view" onClose={onClose}>
      <p className="sheet-note">A view is its own set of cards and calendars. A Focus can open it.</p>
      <div className="view-ideas">
        {ideas.map((i) => (
          <button key={i.name} className="view-idea" onClick={() => onAdd(i.name, i.icon)}>
            <ViewGlyph icon={i.icon} size={15} /> {i.name}
          </button>
        ))}
      </div>
      <form
        className="new-view-form"
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim()) onAdd(name, icon)
        }}
      >
        <label className="sheet-field">
          <span>Or name your own</span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Band practice" maxLength={40} aria-label="View name" />
        </label>
        <div className="icon-pick" role="radiogroup" aria-label="Icon">
          {(['star', 'heart', 'music', 'code', 'travel', 'gym', 'home', 'church'] as ViewIcon[]).map((ic) => (
            <button type="button" key={ic} role="radio" aria-checked={icon === ic} className={icon === ic ? 'on' : ''} onClick={() => setIcon(ic)} aria-label={ic}>
              <ViewGlyph icon={ic} size={15} />
            </button>
          ))}
        </div>
        <button className="btn primary" disabled={!name.trim() || p.views.length >= 8}>
          {p.views.length >= 8 ? 'Up to 8 views' : 'Add view'}
        </button>
      </form>
    </Sheet>
  )
}

/** One card's frame. Edit: it wiggles; − removes it, the size switch makes it half or wide, drag (or ←→) moves it. */
function CardFrame(props: {
  c: TodayCard
  /** The size it's drawn at (a half card alone on its row fills it; Edit shows the saved size). */
  shown: 'half' | 'full'
  editing: boolean
  index: number
  count: number
  dragging: boolean
  children: ReactNode
  onDragStart: () => void
  onDragEnd: () => void
  onDrop: (e: DragEvent) => void
  onMove: (d: number) => void
  onResize: () => void
  onRemove: () => void
  onList: (l: string) => void
  onSize: (size: 'half' | 'full') => void
  onHours: (hours: number | null) => void
  onHeight: (height: number | null) => void
  onResized: (size: 'half' | 'full', height?: number) => void
  onMenu: (x: number, y: number) => void
}) {
  const { c, editing, shown } = props
  const [over, setOver] = useState(false)
  const self = useRef<HTMLElement>(null)
  // A drag outlives the render it started in: it always calls the newest handlers (each saves on the newest layout).
  const latest = useRef(props)
  latest.current = props
  // Press and hold: the card sinks a little while held, then its menu opens (like the iPhone's). A held press never
  // also clicks what's under it; a press on a button, a box or an event works as usual.
  const [holding, setHolding] = useState(false)
  const hold = useRef<{ x: number; y: number; t: ReturnType<typeof setTimeout>; fired: boolean } | null>(null)
  const endHold = () => {
    if (hold.current) clearTimeout(hold.current.t)
    hold.current = null
    setHolding(false)
  }
  const startHold = (e: React.PointerEvent) => {
    if (editing || e.button !== 0) return
    const t = e.target as HTMLElement
    if (t.closest('button, input, textarea, select, a, [role="button"], .cal-lane, .card-grip, .ev-wrap')) return
    const at = { x: e.clientX, y: e.clientY }
    hold.current = {
      ...at,
      fired: false,
      t: setTimeout(() => {
        if (!hold.current) return
        hold.current.fired = true
        setHolding(false)
        props.onMenu(at.x, at.y)
      }, 480),
    }
    setTimeout(() => hold.current && !hold.current.fired && setHolding(true), 120)
  }
  // Drag the corner: the card follows the pointer, wider and taller, as you drag (the Schedule shows more hours as it
  // grows). Let go and it settles: half or full width, and the height it was given.
  const [sizing, setSizing] = useState<{ w: number; h?: number } | null>(null)
  const startSize = (e: React.PointerEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const el = self.current
    const grid = el?.parentElement
    if (!el || !grid) return
    // The pointer stays with the handle even outside the window, so letting go anywhere ends the drag.
    const grip = e.currentTarget as HTMLElement
    grip.setPointerCapture(e.pointerId)
    const g = grid.getBoundingClientRect()
    const r = el.getBoundingClientRect()
    const x0 = e.clientX
    const y0 = e.clientY
    const events = c.kind === 'events'
    // The Schedule starts from the hours it shows now (fit to the day it may show 6–10), so grabbing it never jumps.
    const shownHours = Math.round((el.querySelector('.cal-today .cal-grid')?.getBoundingClientRect().height ?? 288) / 36)
    const h0 = c.hours ?? shownHours
    let hours = c.hours ?? null
    const maxW = g.right - r.left
    let w = r.width
    let h = r.height
    setSizing({ w, h: events ? undefined : h })
    const move = (m: PointerEvent) => {
      w = Math.max(Math.min(r.width, g.width * 0.32), Math.min(maxW, r.width + (m.clientX - x0)))
      const dy = m.clientY - y0
      if (events) {
        // Only an up/down drag changes the hours (a sideways one leaves them as they were).
        if (Math.abs(dy) >= 18) {
          const n = Math.max(4, Math.min(12, Math.round(h0 + dy / 36)))
          if (n !== hours) {
            hours = n
            latest.current.onHours(n)
          }
        }
      } else h = Math.max(140, Math.min(1200, r.height + dy))
      setSizing({ w, h: events ? undefined : h })
    }
    const up = () => {
      grip.removeEventListener('pointermove', move)
      grip.removeEventListener('pointerup', up)
      grip.removeEventListener('pointercancel', up)
      setSizing(null)
      // Wider than about two thirds of the row (and room to be): full width; else half. Size and height are saved
      // together (two saves in one moment would each start from the same layout, and the second would undo the first).
      const size = w > g.width * 0.66 && maxW > g.width * 0.66 ? 'full' : 'half'
      const height = !events && Math.abs(h - r.height) > 6 ? h : undefined
      if (size !== c.size || height !== undefined) latest.current.onResized(size, height)
    }
    grip.addEventListener('pointermove', move)
    grip.addEventListener('pointerup', up)
    grip.addEventListener('pointercancel', up)
  }
  const [lists, setLists] = useState<string[] | null>(null)
  useEffect(() => {
    if (editing && c.kind === 'reminders' && !lists) void window.watson.todayReminders().then((r) => setLists(r.lists))
  }, [editing, c.kind, lists])
  return (
    <motion.section
      ref={self}
      layout="position"
      transition={{ layout: { type: 'spring', visualDuration: 0.35, bounce: 0.15 } }}
      className={`today-card2 k-${c.kind} ${shown}${props.dragging ? ' dragging' : ''}${over ? ' over' : ''}${holding ? ' holding' : ''}${sizing ? ' sizing' : ''}${sizing?.h || (c.height && !sizing) ? ' fixed-h' : ''}`}
      data-card={c.id}
      data-kind={c.kind}
      style={{
        ['--wiggle-delay' as string]: `${(props.index % 4) * -0.09}s`,
        ...(sizing ? { width: sizing.w, ...(sizing.h ? { height: sizing.h } : {}), zIndex: 8 } : c.height ? { height: c.height } : {}),
      }}
      onPointerDown={startHold}
      onPointerMove={(e) => hold.current && Math.hypot(e.clientX - hold.current.x, e.clientY - hold.current.y) > 6 && endHold()}
      onPointerUp={endHold}
      onPointerLeave={endHold}
      onClickCapture={(e) => {
        // The release after a held press opened the menu: it isn't a click on the card.
        if (hold.current?.fired) e.stopPropagation()
      }}
      onContextMenu={(e) => {
        if (editing) return
        e.preventDefault()
        endHold()
        props.onMenu(e.clientX, e.clientY)
      }}
    >
      {!editing && RESIZABLE.has(c.kind) && <span className="card-grip" onPointerDown={startSize} title="Drag to resize" aria-hidden />}
      {/* Drag and drop on an inner layer (motion's own drag props would take the outer one's). */}
      <div
        className="card-drag"
        draggable={editing}
        tabIndex={editing ? 0 : undefined}
        aria-label={editing ? `${CARD_INFO[c.kind].title}: arrow keys move it, Delete removes it` : undefined}
        onKeyDown={(e) => {
          if (!editing || e.target !== e.currentTarget) return
          if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') (e.preventDefault(), props.onMove(-1))
          if (e.key === 'ArrowRight' || e.key === 'ArrowDown') (e.preventDefault(), props.onMove(1))
          if (e.key === 'Backspace' || e.key === 'Delete') (e.preventDefault(), props.onRemove())
        }}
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
          <>
            <button className="card-remove glass-btn round" onClick={props.onRemove} aria-label={`Remove ${CARD_INFO[c.kind].title}`} title="Remove">
              <Minus size={10} />
            </button>
            <div className="card-edit-bar">
              {c.kind !== 'reminders' && <span className="card-edit-name">{CARD_INFO[c.kind].title}</span>}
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
              <span className="card-actions">
                {/* One button flips the size; its picture is the size it turns the card into. */}
                <span className="size-switch">
                  <button
                    className="glass-btn round"
                    onClick={props.onResize}
                    aria-label={c.size === 'half' ? 'Full width' : 'Half width'}
                    title={c.size === 'half' ? 'Make it wide' : 'Make it half width'}
                  >
                    <i className={c.size === 'half' ? 'sz-full' : 'sz-half'} aria-hidden />
                  </button>
                </span>
                <span className="card-move">
                  <button className="glass-btn round" onClick={() => props.onMove(-1)} disabled={props.index === 0} aria-label="Move up" title="Move up">
                    <Chevron dir="up" />
                  </button>
                  <button className="glass-btn round" onClick={() => props.onMove(1)} disabled={props.index === props.count - 1} aria-label="Move down" title="Move down">
                    <Chevron dir="down" />
                  </button>
                </span>
              </span>
            </div>
          </>
        )}
        <div className="card-body">{props.children}</div>
      </div>
    </motion.section>
  )
}

function CardBody(props: {
  c: TodayCard
  /** Widget kinds that already have a card of their own here (the widgets card skips them). */
  ownCards?: string[]
  s: UIState | null
  h: HistoryData
  now: Date
  editing: boolean
  onOpen: (t: OpenTab) => void
  plan: boolean
  events: CalEvent[] | null
  cals: { name: string; color: string }[]
  onCalendars: () => void
  people: string[]
  onAddPerson: (n: string) => void
  onRemovePerson: (n: string) => void
  peopleSort: 'top' | 'recent'
  onPeopleSort: (s: 'top' | 'recent') => void
  findPerson: number
  calOpen: boolean
  picker: ReactNode
  onOverdue: (n: number) => void
  onUnread: (n: number) => void
}) {
  const { c, s, h, now, editing, onOpen } = props
  switch (c.kind) {
    case 'now':
      return <NowCard s={s} now={now} onOpen={onOpen} />
    case 'events':
      return <EventsCard events={props.events} now={now} calendars={props.cals} onCalendars={props.onCalendars} picker={props.picker} pickerOpen={props.calOpen} hours={c.hours} />
    case 'reminders':
      return <RemindersCard list={c.list} now={now} editing={editing} onOverdue={props.onOverdue} />
    case 'inbox':
      return <InboxCard now={now} onUnread={props.onUnread} />
    case 'people':
      return <PeopleCard people={props.people} editing={editing} onAdd={props.onAddPerson} onRemove={props.onRemovePerson} find={props.findPerson} sort={props.peopleSort} onSort={props.onPeopleSort} />
    case 'done':
      return <DoneCard h={h} now={now} onOpen={onOpen} />
    case 'widgets':
      return <WidgetsCard onOpen={onOpen} skip={props.ownCards ?? []} />
    case 'agents':
      return <AgentsCard s={s} h={h} onOpen={onOpen} />
    case 'insights':
      return <Insights h={h} now={now} plan={props.plan} />
    case 'suggestion':
      return <SuggestionCard />
    case 'widget':
      return c.widget ? <WidgetCard w={c.widget} /> : null
  }
}

/** Four little squares: the Edit button's picture (arrange the cards). */
function Grid4() {
  return (
    <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden>
      <rect x="1.5" y="1.5" width="5.5" height="5.5" rx="1.6" fill="currentColor" />
      <rect x="9" y="1.5" width="5.5" height="5.5" rx="1.6" fill="currentColor" />
      <rect x="1.5" y="9" width="5.5" height="5.5" rx="1.6" fill="currentColor" />
      <rect x="9" y="9" width="5.5" height="5.5" rx="1.6" fill="currentColor" opacity="0.55" />
    </svg>
  )
}

function Chevron({ dir }: { dir: 'up' | 'down' }) {
  return (
    <svg viewBox="0 0 16 16" width="10" height="10" aria-hidden style={dir === 'down' ? { transform: 'rotate(180deg)' } : undefined}>
      <path d="M3.5 10.5 8 6l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/**
 * Cards whose corner can be dragged: lists that show more when taller, and the Schedule (more hours). Cards with a
 * fixed layout (This week's four figures, a suggestion, the widgets grid, Right now) only change width, from their menu.
 */
const RESIZABLE = new Set(['events', 'reminders', 'inbox', 'people', 'done', 'agents'])

/** A card's menu (press and hold, or right-click): what you can do with it, right where you pressed. */
function CardMenu({ x, y, title, items, onClose }: { x: number; y: number; title: string; items: { label: string; act: () => void; danger?: boolean }[]; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  // Kept on screen: opens left / up when there isn't room.
  const left = Math.min(x, window.innerWidth - 220)
  const top = Math.min(y, window.innerHeight - (items.length * 34 + 52))
  return createPortal(
    <div className="ctx-back card-menu-back" onPointerDown={onClose} onContextMenu={(e) => (e.preventDefault(), onClose())}>
      <motion.div
        className="ctx-menu card-menu"
        role="menu"
        aria-label={`${title} card`}
        style={{ left, top, transformOrigin: `${x - left}px ${y - top}px` }}
        initial={{ opacity: 0, scale: 0.86, filter: 'blur(4px)' }}
        animate={{ opacity: 1, scale: 1, filter: 'blur(0px)', transition: { type: 'spring', visualDuration: 0.26, bounce: 0.25 } }}
        exit={{ opacity: 0, scale: 0.92, transition: { duration: 0.14 } }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="card-menu-title">{title}</div>
        {items.map((it) => (
          <button
            key={it.label}
            role="menuitem"
            className={it.danger ? 'danger' : ''}
            onClick={() => {
              onClose()
              it.act()
            }}
          >
            {it.label}
          </button>
        ))}
      </motion.div>
    </div>,
    document.body,
  )
}
