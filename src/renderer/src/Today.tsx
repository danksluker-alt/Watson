// The dashboard's first page, a workspace laid out like an iPhone's Today view: a greeting with the day at a glance, your
// views (Everything plus School, Work, Personal or your own; the Mac's Focus can open one), the class or meeting on now
// with one tap to record it into notes, and the view's cards. Edit wiggles the cards: drag to move, − to remove, a
// size switch, + to add from the gallery. Each view keeps its own cards and calendars (Apple's, and Google/Outlook
// calendars linked by address). Rules in src/shared/today.ts, saved in settings `today`; cards in TodayCards.tsx,
// sheets in TodaySheets.tsx.
import { Mascot } from './components/Mascot'
import { FaceEditor } from './FaceEditor'
import { FaceMenu } from './FaceMenu'
import { TeamStack } from './TeamStack'
import { HomeCards, type HomeIdea } from './Toolbox'
import type { Mood } from '@shared/mascot'

type Reaction = 'hop' | 'wink' | 'spin' | 'wow'
const REACTIONS: Reaction[] = ['hop', 'wink', 'wow', 'spin']
const REACTION_MOOD: Record<Reaction, Mood> = { hop: 'hello', wink: 'ok', wow: 'eager', spin: 'done' }
import { moodOf } from '@shared/mascot'
import { existingList } from '@shared/reminderList'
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
  addable,
  addSection,
  groupsOf,
  lookOf,
  looksFor,
  moveSection,
  moveToSection,
  removeSection,
  renameSection,
  sectionEnd,
  setWidgetLook,
  setWidgetParams,
  toggleSection,
  unfolded,
  widgetTitle,
  WIDGET_LOOKS,
  type CardKind,
  type CardSize,
  type WidgetLook,
} from '@shared/today'
import { DRAG_TYPE, WidgetGallery, type GalleryExtra, type GalleryPick } from './WidgetGallery'
import { MacWidgetsSection } from './MacWidgets'
import { Orb } from './components/Orb'
import { Bell, Check, Minus, Moon, Plus } from './components/Icons'
import type { AlertMode } from '@shared/notifyPolicy'
import { NotifyMenu } from './NotifyMenu'
import { startSuggestion } from './Suggestions'
import { dueTodayCount, suggestionsNow, type SuggestInput } from '@shared/suggestions'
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
  useReload,
  WidgetCard,
  WidgetsCard,
  type OpenTab,
} from './TodayCards'
import { AddCalendarSheet, CardPane, FocusSheet, KIND_ICON, QuickCalendars, SectionGlyph, SectionPane, Sheet, ViewGlyph, ViewSheet, type Calendars } from './TodaySheets'

function greeting(now: Date, s: Settings | null): string {
  const h = now.getHours()
  const part = h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
  const who = s?.address === 'name' && s.userName ? `, ${s.userName}` : s?.address === 'sir' ? ', sir' : s?.address === 'maam' ? ', ma’am' : ''
  return `${part}${who}`
}

const calKey = (e: CalEvent): CalendarKey => (e.feed ? `feed:${e.feed}` : `apple:${e.calendar}`)

type SheetName = null | 'focus' | 'view' | 'addCal' | 'newView'

/** The gallery: where a pick goes (`at`, or in place of `replacing`), the widget card being edited, what opens first. */
type GalleryState = { at?: number; replacing?: string; edit?: string; start?: string }

/** A card's name: a widget's own ("Weather · Lisbon"), a section's title, else its kind's. */
const nameOf = (c: TodayCard) => (c.kind === 'widget' && c.widget ? widgetTitle(c.widget) : c.kind === 'section' ? (c.title ?? 'Section') : CARD_INFO[c.kind].title)

export function TodayPage({
  s,
  h,
  onOpen,
  onSuggestions,
  focus: asked,
  part = 'home',
}: {
  s: UIState | null
  h: HistoryData
  /**
   * Which half of Today this is. 'home' = the panel's minimal Home: Watson and your agents, the four cards, one
   * suggestions pill. 'widgets' = your board of cards and widgets (views, Focus, sections), its own page in the dock.
   */
  part?: 'home' | 'widgets'
  onOpen: (tab: OpenTab) => void
  onSuggestions?: (asks: { id: string; label: string; ask: string }[]) => void
  /** Opened for something: the widget gallery, or a desktop widget (by its window id). */
  focus?: { gallery?: boolean; widget?: number; n: number } | null
}) {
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
  const [gallery, setGallery] = useState<GalleryState | null>(null)
  const [events, setEvents] = useState<CalEvent[] | null>(null)
  const [cals, setCals] = useState<Calendars | null>(null)
  const [now, setNow] = useState(() => new Date())
  // Opening the dashboard: Watson's face says hello for a moment, then shows what Watson is doing.
  const [hello, setHello] = useState(true)
  useEffect(() => {
    const t = setTimeout(() => setHello(false), 2200)
    return () => clearTimeout(t)
  }, [])

  // Watson's own changes (a widget added by voice) bump `todayRev`: the page takes the saved layout then.
  const rev = useRef<number | undefined>(undefined)
  useReload(() => {
    void window.watson.getSettings().then(async (st) => {
      setSettings(st)
      const fresh = rev.current !== undefined && st.todayRev !== rev.current
      rev.current = st.todayRev ?? 0
      if (st.today) return setPrefs((p) => (p && !fresh ? p : cleanToday(st.today)))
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
  // For the suggestions: the newest recording (its notes, once its class or meeting is over) and what's due today.
  const [lastRec, setLastRec] = useState<SuggestInput['lastRecording']>(null)
  // Every open reminder with its list and due time; what counts as "due today" is decided below, by this view's cards.
  const [remItems, setRemItems] = useState<{ due?: number; list: string }[]>([])
  useEffect(() => {
    const load = () =>
      void window.watson.library().then((d) => {
        const r = d.recordings.reduce<(typeof d.recordings)[number] | null>((a, b) => (!a || b.startedAt > a.startedAt ? b : a), null)
        setLastRec(r ? { id: r.id, title: r.title, endedAt: r.startedAt + r.ms, hasNotes: d.items.some((c) => c.recordingId === r.id) } : null)
      })
    load()
    return window.watson.onLibrary(load)
  }, [])
  useReload(() => {
    void window.watson.todayReminders().then((r) => setRemItems(r.items.map((x) => ({ due: x.due, list: x.list })))).catch(() => {})
  }, [])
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

  // The newest prefs, for work that finishes later (a website widget is added once its area is saved).
  const latestPrefs = useRef<TodayPrefs | null>(null)
  latestPrefs.current = prefs
  const save = useCallback((next: TodayPrefs) => {
    latestPrefs.current = next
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
  // Folded sections keep their titles; their cards step away.
  const shownCards = unfolded(allCards)
  // "N reminders due today" counts only what the reminders card on this view shows (its list, or every list when it has
  // none) and only what's due today (not overdue from before, not later): its Show then lands on exactly those.
  // No reminders card here = no such suggestion (Show would have nowhere to go).
  // Reminders have their own page now: the count is every list's (its Show opens that page).
  const dueToday = dueTodayCount(
    remItems,
    [''],
    now.getTime(),
    existingList,
  )
  const cards = editing || busy ? shownCards : shownCards.filter((c) => c.kind !== 'now')
  // Widgets with a card of their own on this view: the widgets card leaves them out.
  const ownCards = [
    ...new Set(
      allCards.flatMap((c) =>
        c.kind === 'reminders' ? ['reminders'] : c.kind === 'events' ? ['calendar'] : c.kind === 'inbox' ? ['mail'] : c.kind === 'widget' && c.widget ? [c.widget.kind === 'web' ? `id:${c.widget.params.clip}` : c.widget.kind] : [],
      ),
    ),
  ]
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
  // Recording the class or meeting on now: its card with Pause and Stop. Otherwise, the suggestions pill.
  const recordingHere = Boolean(s?.recording && shownMoment && s.recording.title === shownMoment.event.title)
  const daySuggestions = useMemo(
    () => (viewEvents ? suggestionsNow({ events: viewEvents, now: now.getTime(), view, dismissed: p.dismissed, recording: s?.recording ?? null, lastRecording: lastRec, dueToday }) : []),
    [viewEvents, now, view, p.dismissed, s?.recording, lastRec, dueToday],
  )
  const viewCals = (
    cals ? [...cals.apple.map((c) => ({ key: `apple:${c.name}` as CalendarKey, ...c })), ...cals.feeds.map((f) => ({ key: `feed:${f.id}` as CalendarKey, name: f.name, color: f.color }))] : []
  ).filter((c) => calendarShown(p, view, c.key))

  const nextEvent = (viewEvents ?? []).filter((e) => !e.allDay && e.start > now.getTime()).sort((a, b) => a.start - b.start)[0] ?? null
  // One idea from Watson's Brain joins them (it used to be a card of its own).
  const [idea, setIdea] = useState<string | null>(null)
  useReload(() => void window.watson.brain().then((v) => setIdea(v?.profile.suggestions.find((x) => !x.offered)?.text ?? v?.profile.suggestions[0]?.text ?? null)), [])
  const suggestions = [
    ...forYou(view, { hour: now.getHours(), overdue: counts.overdue, unread: counts.unread, next: nextEvent, now: now.getTime() }),
    ...(idea ? [{ id: 'brain', label: idea.length > 70 ? `${idea.slice(0, 68)}…` : idea, ask: idea.replace(/[?.]$/, '').replace(/^.*?:\s*/, '') }] : []),
  ]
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
  /** A widget dragged out of the gallery: read from the drop (null when it's a card being moved). */
  const galleryDrop = (e: DragEvent): GalleryPick | null => {
    const raw = e.dataTransfer.getData(DRAG_TYPE)
    if (!raw) return null
    try {
      return JSON.parse(raw) as GalleryPick
    } catch {
      return null
    }
  }
  const onDrop = (e: DragEvent, target: string) => {
    e.preventDefault()
    const pick = galleryDrop(e)
    if (pick) {
      const at = allCards.findIndex((c) => c.id === target)
      void addPick(pick, at < 0 ? undefined : at)
    } else if (dragId && dragId !== target) save(moveCard(p, view, dragId, target))
    setDragId(null)
  }
  /** A card dropped on a section's title goes to the top of that section; a widget from the gallery too. */
  const onDropSection = (e: DragEvent, sectionId: string) => {
    e.preventDefault()
    const pick = galleryDrop(e)
    if (pick) void addPick(pick, allCards.findIndex((c) => c.id === sectionId) + 1)
    else if (dragId) save(moveToSection(p, view, dragId, sectionId))
    setDragId(null)
  }

  /**
   * Adds what was picked in the gallery where it was asked for (a section's +, a drop, or the end), in place of a card
   * when changing one. The next pick goes right after it, so a few widgets in a row stay together. A website first
   * saves its area (its sign-in window opens), then its card points at it.
   */
  const addPick = async (pick: GalleryPick, at?: number) => {
    const g = gallery
    let where = at ?? g?.at
    let params = pick.params
    if (pick.kind === 'web') {
      const tiles = await window.watson.addWebClip(pick.params, pick.size)
      const clip = tiles.at(-1)?.widget
      if (!clip || clip.kind !== 'web') return
      params = { clip: clip.id, url: clip.params.url ?? '', name: clip.params.name ?? '', preset: clip.params.preset ?? '' }
    }
    const base = latestPrefs.current ?? p
    const look = pick.look ?? 'medium'
    const replaceAt = g?.replacing && at === undefined ? (base.layouts[view] ?? []).findIndex((c) => c.id === g.replacing) : -1
    save(replaceAt >= 0 ? replaceWithWidget(base, view, g!.replacing!, pick.kind, params, look) : addWidget(base, view, pick.kind, params, where, look))
    // The gallery stays open for more (a website closes it: its sign-in window opens).
    if (g && at === undefined && pick.kind !== 'web') {
      where = replaceAt >= 0 ? replaceAt : where
      setGallery({ ...g, replacing: undefined, at: where === undefined ? undefined : where + 1 })
    }
  }
  const addCardPick = (k: CardKind, list?: string) => {
    const g = gallery
    const replaceAt = g?.replacing ? allCards.findIndex((c) => c.id === g.replacing) : -1
    save(replaceAt >= 0 ? replaceCard(p, view, g!.replacing!, k, list) : addCard(p, view, k, list, g?.at))
    const placed = replaceAt >= 0 ? replaceAt : g?.at
    if (g) setGallery({ ...g, replacing: undefined, at: placed === undefined ? undefined : placed + 1 })
  }
  const addSectionPick = (title: string) => {
    const g = gallery
    const at = g?.at ?? allCards.length
    save(addSection(p, view, title, at))
    // What's added next goes under the new title.
    if (g) setGallery({ ...g, replacing: undefined, at: at + 1 })
  }
  const openGallery = (g: GalleryState = {}) => {
    setSheet(null)
    setGallery(g)
  }
  // Opened for the gallery ("open the widget gallery"), or a desktop widget: the Desktop widgets card comes into view.
  const askedN = asked?.n
  useEffect(() => {
    if (!asked || !prefs) return
    if (asked.gallery) openGallery({})
    if (asked.widget !== undefined) {
      if (!allCards.some((c) => c.kind === 'mac')) save(addCard(prefs, view, 'mac'))
      setTimeout(() => document.querySelector('.today-card2.k-mac')?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 300)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [askedN, Boolean(prefs)])

  const editingCard = gallery?.edit ? allCards.find((c) => c.id === gallery.edit && c.kind === 'widget' && c.widget) : undefined
  const extras: GalleryExtra[] = editingCard
    ? []
    : [
        ...addable(p, view).map((k) => ({
          id: `card:${k}`,
          name: CARD_INFO[k].title,
          icon: <span className={`gallery-icon tiny g-${k}`}>{KIND_ICON[k]}</span>,
          group: 'Today',
          render: () => <CardPane kind={k} view={def.name} onAdd={(list) => addCardPick(k, list)} />,
        })),
        {
          id: 'section',
          name: 'Section',
          icon: (
            <span className="gallery-icon tiny g-section">
              <SectionGlyph size={12} />
            </span>
          ),
          group: 'Layout',
          render: () => <SectionPane onAdd={addSectionPick} />,
        },
      ]

  // The face: a tap makes him react (hop, wink, look around, wide eyes) and shows the pen that opens his editor.
  const [reaction, setReaction] = useState<{ kind: Reaction; n: number } | null>(null)
  const [penShown, setPenShown] = useState(false)
  const [faceEditor, setFaceEditor] = useState(false)
  const [faceMenu, setFaceMenu] = useState(false)
  // The widget grid's editing (HomeTab says when it starts or ends: the header's Edit, holding a card, Esc).
  const [gridEditing, setGridEditing] = useState(false)
  useEffect(() => {
    const on = (e: Event) => setGridEditing(Boolean((e as CustomEvent<boolean>).detail))
    window.addEventListener('today:grid-editing', on)
    return () => window.removeEventListener('today:grid-editing', on)
  }, [])
  // Press and hold (or right-click) a card: its menu. Change… swaps it for another card in its place.
  const [cardMenu, setCardMenu] = useState<{ id: string; x: number; y: number } | null>(null)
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

  // The one suggestion that fits now ("Record HIST 201", "Any homework?") lives in the AI work card, not a pill.
  const top = part === 'home' && !editing ? daySuggestions[0] : undefined
  const cardIdea: HomeIdea | null = top
    ? {
        key: top.key,
        text: top.title,
        go: top.go,
        // "Any homework?" / follow-ups add reminders: that's the Reminders page now.
        act: () => startSuggestion(top, () => window.dispatchEvent(new CustomEvent('watson:open-tab', { detail: 'reminders' }))),
        dismiss: () => p && save({ ...p, dismissed: [...p.dismissed, top.key].slice(-40) }),
      }
    : null
  return (
    <div className={`today-page${editing ? ' editing' : ''}`} data-view={view}>
      {faceEditor && <FaceEditor onClose={() => setFaceEditor(false)} />}
      {part === 'home' && (
      <>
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
              size={42}
              modeColor={s?.mode?.color ?? s?.turnArea?.color}
              still={Boolean(s?.faceStill)}
              trick={s?.trick}
            />
            {s?.mode && <i className="today-face-mode" style={{ ['--mode' as string]: s.mode.color }} title={`${s.mode.name} mode`} aria-hidden />}
          </span>
        ) : (
          <Orb phase={s?.phase ?? 'idle'} size={36} area={s?.turnArea ?? undefined} />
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
        {/* Focus, notifications and Edit (the widget grid): three quiet round icons; the words are in their tooltips. */}
        <div className="today-tools hero-tools">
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
            className={`today-edit tool-dot grid-edit${gridEditing ? ' on' : ''}`}
            onClick={() => window.dispatchEvent(new CustomEvent('today:grid-edit'))}
            aria-pressed={gridEditing}
            aria-label={gridEditing ? 'Done' : 'Edit widgets'}
            title={gridEditing ? 'Done' : 'Move, resize, add and remove widgets'}
          >
            {gridEditing ? <Check size={13} /> : <Grid4 />}
          </button>
        </div>
        <TeamStack agents={s?.partners ?? []} onManage={() => onOpen('partners')} />
      </header>

      {/* The toolbox's Home cards (now playing, AI at work, weather, clock): the first row of the one panel's Home. */}
      {s && (
        <div className="toolbox home-cards">
          <HomeCards s={s} idea={cardIdea} />
        </div>
      )}
      </>
      )}

      {part === 'widgets' && (
      <>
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

      </>
      )}

      {part === 'home' && (
      <AnimatePresence initial={false}>
        {recordingHere && shownMoment && !editing ? (
          <motion.div key={`rec-${shownMoment.key}`} initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0, marginBottom: 0 }} transition={{ duration: 0.28 }}>
            <MomentCard m={shownMoment} s={s} now={now} onDismiss={() => save({ ...p, dismissed: [...p.dismissed, shownMoment.key].slice(-40) })} />
          </motion.div>
        ) : null}
      </AnimatePresence>
      )}

      {part === 'widgets' && (
      <div className="today-cards" onDragOver={(e) => editing && e.dataTransfer.types.includes(DRAG_TYPE) && e.preventDefault()} onDrop={(e) => {
        // A widget from the gallery dropped below the last card: at the end.
        const pick = galleryDrop(e)
        if (pick && e.target === e.currentTarget) (e.preventDefault(), void addPick(pick, allCards.length))
      }}>
        {cards.map((c, i) =>
          c.kind === 'section' ? (
            <SectionRow
              key={c.id}
              c={c}
              editing={editing}
              count={(groupsOf(allCards).find((g) => g.section?.id === c.id)?.cards ?? []).filter((x) => x.kind !== 'now' || busy).length}
              first={groupsOf(allCards).findIndex((g) => g.section?.id === c.id) === (groupsOf(allCards)[0].section ? 0 : 1)}
              last={groupsOf(allCards).at(-1)?.section?.id === c.id}
              dragOver={Boolean(dragId) || editing}
              onToggle={() => save(toggleSection(p, view, c.id))}
              onRename={(t) => save(renameSection(p, view, c.id, t))}
              onMove={(d) => save(moveSection(p, view, c.id, d))}
              onRemove={() => save(removeSection(p, view, c.id))}
              onAdd={() => openGallery({ at: sectionEnd(allCards, c.id) })}
              onDrop={(e) => onDropSection(e, c.id)}
              onMenu={(x, y) => setCardMenu({ id: c.id, x, y })}
            />
          ) : (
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
            onLook={(l) => save(setWidgetLook(p, view, c.id, l))}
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
              macFocus={asked?.widget}
            />
          </CardFrame>
          ),
        )}
        {editing && (
          <div className="today-add-wrap">
            <button className="today-add glass-btn" onClick={() => openGallery({})}>
              <Plus size={14} /> Add a widget or card
            </button>
            <button className="glass-btn today-add-section" onClick={() => openGallery({ start: 'section' })}>
              <SectionGlyph size={13} /> Add a section
            </button>
            <button className="glass-btn today-reset" onClick={() => save(resetView(p, view))}>
              Reset {def.name}
            </button>
          </div>
        )}
        {!cards.length && !editing && (
          <div className="today-empty">
            <p>{def.name} has no cards yet.</p>
            <button className="btn small primary" onClick={() => openGallery({})}>
              Add widgets
            </button>
          </div>
        )}
      </div>
      )}

      {gallery && (
        <WidgetGallery
          looks
          label={`Add to ${def.name}`}
          start={gallery.start}
          extras={extras}
          edit={editingCard ? { id: editingCard.id, kind: editingCard.widget!.kind as GalleryPick['kind'], params: editingCard.widget!.params, size: editingCard.tile ?? 'medium' } : undefined}
          onAdd={(pick) => void addPick(pick)}
          onSave={(id, params, _size, look) => {
            const withParams = setWidgetParams(p, view, id, params)
            save(look ? setWidgetLook(withParams, view, id, look) : withParams)
          }}
          onClose={() => setGallery(null)}
        />
      )}
      <AnimatePresence>
        {cardMenu && (() => {
          const at = cards.findIndex((x) => x.id === cardMenu.id)
          const c = cards[at]
          if (!c) return null
          const sections = groupsOf(allCards).filter((g) => g.section && !g.cards.some((x) => x.id === c.id)).map((g) => g.section!)
          const items =
            c.kind === 'section'
              ? [
                  { label: c.collapsed ? 'Show its cards' : 'Fold it away', act: () => save(toggleSection(p, view, c.id)) },
                  { label: 'Add to this section…', act: () => openGallery({ at: sectionEnd(allCards, c.id) }) },
                  { label: 'Rename', act: () => window.dispatchEvent(new CustomEvent('today:rename', { detail: c.id })) },
                  { label: 'Move section up', act: () => save(moveSection(p, view, c.id, -1)) },
                  { label: 'Move section down', act: () => save(moveSection(p, view, c.id, 1)) },
                  { label: 'Remove title (keep cards)', act: () => save(removeSection(p, view, c.id)) },
                  { label: 'Remove section and its cards', act: () => save(removeSection(p, view, c.id, true)), danger: true },
                ]
              : [
                  ...(c.kind === 'widget' && c.widget
                    ? [
                        { label: 'Refresh', act: () => window.dispatchEvent(new CustomEvent('today:refresh', { detail: c.id })) },
                        ...looksFor(c.widget.kind).map((l) => ({ label: `${lookOf(c) === l ? '✓ ' : ''}${WIDGET_LOOKS.find((x) => x.id === l)!.name}`, act: () => save(setWidgetLook(p, view, c.id, l)) })),
                        ...(c.widget.kind !== 'web' && c.widget.kind !== 'battery' && c.widget.kind !== 'timers' ? [{ label: 'Edit widget…', act: () => openGallery({ edit: c.id }) }] : []),
                        ...(c.widget.kind === 'web' && c.widget.params.clip ? [{ label: 'Change area…', act: () => window.watson.openWebClip(c.widget!.params.clip, true) }] : []),
                      ]
                    : [{ label: c.size === 'half' ? 'Make it wide' : 'Make it half width', act: () => save(resizeCard(p, view, c.id)) }]),
                  { label: 'Change…', act: () => openGallery({ replacing: c.id }) },
                  ...(c.kind === 'events' && c.hours ? [{ label: 'Fit to my day', act: () => save(setCardHours(p, view, c.id, null)) }] : []),
                  ...(c.height ? [{ label: 'Fit to content', act: () => save(setCardHeight(p, view, c.id, null)) }] : []),
                  // Past the visible neighbour (a hidden "Right now" card in between would swallow a one-step move).
                  ...(at > 0 ? [{ label: 'Move up', act: () => save(moveCard(p, view, c.id, cards[at - 1].id)) }] : []),
                  ...(at < cards.length - 1 ? [{ label: 'Move down', act: () => save(moveCard(p, view, c.id, cards[at + 1].id)) }] : []),
                  ...sections.slice(0, 5).map((x) => ({ label: `Move to “${x.title}”`, act: () => save(moveToSection(p, view, c.id, x.id)) })),
                  { label: 'Edit Today', act: () => (setEditing(true), !p.edited && save({ ...p, edited: true })) },
                  { label: 'Remove', act: () => save(removeCard(p, view, c.id)), danger: true },
                ]
          return <CardMenu key="menu" x={cardMenu.x} y={cardMenu.y} title={nameOf(c)} onClose={() => setCardMenu(null)} items={items} />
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
  shown: CardSize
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
  onLook: (l: WidgetLook) => void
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
    // A widget is one big button: holding it still opens its menu (its click is skipped once the menu opened).
    if (t.closest('button, input, textarea, select, a, [role="button"]:not(.today-widget), .cal-lane, .card-grip, .ev-wrap')) return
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
        aria-label={editing ? `${nameOf(c)}: arrow keys move it, Delete removes it` : undefined}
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
            <button className="card-remove glass-btn round" onClick={props.onRemove} aria-label={`Remove ${nameOf(c)}`} title="Remove">
              <Minus size={10} />
            </button>
            <div className="card-edit-bar">
              {c.kind !== 'reminders' && <span className="card-edit-name">{nameOf(c)}</span>}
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
                {/* A widget: its looks (S M L W). Other cards: one button flips the size; its picture is the size it makes. */}
                {c.kind === 'widget' && c.widget ? (
                  <span className="look-switch" role="radiogroup" aria-label="Size">
                    {looksFor(c.widget.kind).map((l) => (
                      <button
                        key={l}
                        role="radio"
                        aria-checked={lookOf(c) === l}
                        className={`glass-btn round${lookOf(c) === l ? ' on' : ''}`}
                        onClick={() => props.onLook(l)}
                        title={WIDGET_LOOKS.find((x) => x.id === l)!.name}
                        aria-label={WIDGET_LOOKS.find((x) => x.id === l)!.name}
                      >
                        {l[0].toUpperCase()}
                      </button>
                    ))}
                  </span>
                ) : (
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
                )}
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

/**
 * A section's title row: a fold arrow, your title (double-click, or Rename in its menu, to change it), how many cards are
 * folded away, and + to add a widget or card right into it. Edit adds ↑ ↓ (the whole section moves) and × (the title
 * goes, its cards stay). Cards and gallery widgets dropped on it go to its top.
 */
function SectionRow(props: {
  c: TodayCard
  editing: boolean
  count: number
  first: boolean
  last: boolean
  dragOver: boolean
  onToggle: () => void
  onRename: (t: string) => void
  onMove: (d: -1 | 1) => void
  onRemove: () => void
  onAdd: () => void
  onDrop: (e: DragEvent) => void
  onMenu: (x: number, y: number) => void
}) {
  const { c, editing } = props
  const [renaming, setRenaming] = useState(false)
  const [text, setText] = useState(c.title ?? '')
  const [over, setOver] = useState(false)
  useEffect(() => {
    const on = (e: Event) => (e as CustomEvent).detail === c.id && (setText(c.title ?? ''), setRenaming(true))
    window.addEventListener('today:rename', on)
    return () => window.removeEventListener('today:rename', on)
  }, [c.id, c.title])
  const commit = () => {
    setRenaming(false)
    if (text.trim() && text.trim() !== c.title) props.onRename(text)
    else setText(c.title ?? '')
  }
  return (
    <motion.div
      layout="position"
      transition={{ layout: { type: 'spring', visualDuration: 0.35, bounce: 0.15 } }}
      className={`today-section${c.collapsed ? ' folded' : ''}${over ? ' over' : ''}${editing ? ' editing' : ''}`}
      data-section={c.id}
      onDragOver={(e) => {
        if (!props.dragOver && !e.dataTransfer.types.includes(DRAG_TYPE)) return
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        setOver(false)
        props.onDrop(e)
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        props.onMenu(e.clientX, e.clientY)
      }}
    >
      <button className="section-fold" onClick={props.onToggle} aria-expanded={!c.collapsed} aria-label={c.collapsed ? `Show ${c.title}` : `Fold ${c.title} away`} title={c.collapsed ? 'Show its cards' : 'Fold it away'}>
        <Chevron dir={c.collapsed ? 'right' : 'down'} />
      </button>
      {renaming ? (
        <input
          className="section-title-input"
          autoFocus
          value={text}
          maxLength={40}
          aria-label="Section title"
          onChange={(e) => setText(e.target.value)}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit()
            if (e.key === 'Escape') (e.stopPropagation(), setText(c.title ?? ''), setRenaming(false))
          }}
        />
      ) : (
        <h3 className="section-title" onDoubleClick={() => (setText(c.title ?? ''), setRenaming(true))} title="Double-click to rename">
          {c.title}
        </h3>
      )}
      {c.collapsed && props.count > 0 && <span className="today-count section-count" title={`${props.count} card${props.count === 1 ? '' : 's'} folded away`}>{props.count}</span>}
      <span className="section-rule" aria-hidden />
      <span className="section-tools">
        {!renaming && (
          <button className="glass-btn round quiet section-rename" onClick={() => (setText(c.title ?? ''), setRenaming(true))} aria-label="Rename section" title="Rename">
            <svg viewBox="0 0 16 16" width="10" height="10" aria-hidden>
              <path d="M11.2 2.2a1.6 1.6 0 0 1 2.3 2.3L5.4 12.6l-3 .8.8-3z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
            </svg>
          </button>
        )}
        <button className="glass-btn round quiet section-add" onClick={props.onAdd} aria-label={`Add to ${c.title}`} title={`Add a widget or card to ${c.title}`}>
          <Plus size={10} />
        </button>
        {editing && (
          <>
            <button className="glass-btn round" onClick={() => props.onMove(-1)} disabled={props.first} aria-label="Move section up" title="Move section up">
              <Chevron dir="up" />
            </button>
            <button className="glass-btn round" onClick={() => props.onMove(1)} disabled={props.last} aria-label="Move section down" title="Move section down">
              <Chevron dir="down" />
            </button>
            <button className="glass-btn round section-remove" onClick={props.onRemove} aria-label="Remove section title" title="Remove the title (its cards stay)">
              <Minus size={10} />
            </button>
          </>
        )}
      </span>
    </motion.div>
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
  macFocus?: number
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
    case 'widget':
      return c.widget ? <WidgetCard c={c} editing={editing} /> : null
    case 'mac':
      return <MacWidgetsSection query="" focusId={props.macFocus} h={h} s={s} />
    case 'section':
      return null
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

function Chevron({ dir }: { dir: 'up' | 'down' | 'right' }) {
  const turn = dir === 'down' ? 180 : dir === 'right' ? 90 : 0
  return (
    <svg viewBox="0 0 16 16" width="10" height="10" aria-hidden style={turn ? { transform: `rotate(${turn}deg)` } : undefined}>
      <path d="M3.5 10.5 8 6l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/**
 * Cards whose corner can be dragged: lists that show more when taller, and the Schedule (more hours). Cards with a
 * fixed layout (This week's four figures, widgets, Right now) only change width or look, from their menu.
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
