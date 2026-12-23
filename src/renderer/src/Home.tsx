import { createPortal } from 'react-dom'
import { MAX_DOORS } from '@shared/partner'
import { busyAgents } from '@shared/settle'
// The Watson window: everything in one place. Your recent requests as a simple chat, every
// hand-off to your other AIs with its full answer, and anything waiting for your OK on top.
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { AutomationItem, Block, HistoryData, HistoryTurn, HomeFocus, UIState } from '@shared/types'
import { DAY_SHORT, describeSchedule } from '@shared/schedule'
import { ArrowUp, Bell, Bolt, Check, Clock, Close, Crop, Gear, Mic, Moon, Plus, Power, Search, Sparkle, Speaker, TabGlyph, Trash, Warning, type TabKey } from './components/Icons'
import { ConnectionsPage } from './Connections'
import { PartnersPage } from './Partners'
import { SkillsPage, type SkillSeed } from './Skills'
import { RoutinesSection } from './Routines'
import { Markdown } from './components/Markdown'
import { replyRepeatsPanel } from '@shared/sayOrShow'
import { pastBlocks } from '@shared/waiting'
import { parseSend, sendTarget } from '@shared/scheduledSend'
import { Orb } from './components/Orb'
import { Beam } from './components/Beam'
import { Mascot } from './components/Mascot'
import { doorRoom, notchBase, notchCorners, notchDepth, notchFace, notchWidths } from '@shared/notchSize'
import { pageHeight } from '@shared/panelSize'
import { EverythingSearch } from './widgets/Search'
import { ToolPage, type ToolPageKey } from './Toolbox'
import { TabDoors } from './TabDoors'
import { TabPeek } from './TabPeek'
import { Safe } from './components/Safe'
import { pillWidth, useLive } from './pill'
import { modeOf } from './islandMode'
import { Blocks, CardCopy } from './widgets/Blocks'
import { BrainPage } from './BrainPage'
import { ModesPage } from './Modes'
import { FilesPage } from './Files'
import { LibraryPage, type LibraryPick } from './Library'
import { AgentsPage } from './Agents'
import { TodayPage } from './Today'
import { AttachChips, askText, useAttach } from './Attach'
import { FileChip } from './components/FileChip'
import { AgentPost } from './AgentPost'
import { AgentMark } from './components/AgentMark'
import { partnerOf } from '@shared/partner'

type Tab = TabKey

const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

function dayLabel(ms: number): string {
  const d = new Date(ms)
  const today = new Date()
  const y = new Date()
  y.setDate(today.getDate() - 1)
  if (d.toDateString() === today.toDateString()) return 'Today'
  if (d.toDateString() === y.toDateString()) return 'Yesterday'
  return d.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })
}

function byDay(turns: HistoryTurn[]) {
  const groups: { day: string; turns: HistoryTurn[] }[] = []
  for (const t of turns) {
    const day = dayLabel(t.at)
    if (groups[groups.length - 1]?.day !== day) groups.push({ day, turns: [] })
    groups[groups.length - 1].turns.push(t)
  }
  return groups
}

/** An icon and one short line. */
function Empty({ icon, text, tone, hint }: { icon: React.ReactNode; text: string; tone: string; hint?: string }) {
  return (
    <div className="home-empty">
      <div className={`empty-icon ${tone}`}>{icon}</div>
      <p>{text}</p>
      {hint && <p className="empty-hint">{hint}</p>}
    </div>
  )
}

function AutomationIcon({ a }: { a: AutomationItem }) {
  switch (a.action) {
    case 'shut_down':
    case 'restart':
    case 'sleep':
      return <Power size={16} />
    case 'sleep_display':
    case 'dark_mode':
      return <Moon size={16} />
    case 'mute':
    case 'volume':
      return <Speaker size={16} off={a.action === 'mute'} />
    case 'announce':
      return <Mic size={16} />
    case 'ask':
      return <Sparkle size={16} />
    case 'send':
      return <ArrowUp size={16} />
    default:
      return <Bolt size={16} />
  }
}

/** A scheduled message in the list: who it goes to and how it starts. */
function sendLine(value: string | undefined): string {
  const p = parseSend(value)
  if (!p) return ''
  const words = p.text.replace(/\s+/g, ' ')
  return ` · ${sendTarget(p)} · “${words.length > 60 ? `${words.slice(0, 59)}…` : words}”`
}

/** Ready-made requests for an "Ask Watson" automation (any words work). */
const ASK_IDEAS = ['Share today’s scripture from the Book of Mormon', 'Brief me on today', 'What’s due on my School list this week?', 'Give me one word of encouragement for today']
const WHAT: { id: AutomationItem['action']; label: string; needs?: string }[] = [
  { id: 'ask', label: 'Ask Watson', needs: 'What Watson should do' },
  { id: 'announce', label: 'Say something', needs: 'The words' },
  { id: 'open_app', label: 'Open an app', needs: 'App name' },
  { id: 'dark_mode', label: 'Dark mode' },
  { id: 'light_mode', label: 'Light mode' },
  { id: 'mute', label: 'Mute the Mac' },
]

/** The form for a new scheduled automation: what, the words or app, a time, how often. */
function NewAutomation({ onClose }: { onClose: () => void }) {
  const [what, setWhat] = useState<AutomationItem['action']>('ask')
  const [value, setValue] = useState('')
  const [time, setTime] = useState('08:00')
  const [repeat, setRepeat] = useState<AutomationItem['repeat']>('daily')
  const [days, setDays] = useState<number[]>([1])
  const [error, setError] = useState('')
  const need = WHAT.find((w) => w.id === what)?.needs
  const save = async () => {
    const r = await window.watson.addAutomation({ action: what, value: need ? value : undefined, time, repeat, ...(repeat === 'days' ? { days } : {}) })
    if (r.ok) onClose()
    else setError(r.error ?? 'Couldn’t save it.')
  }
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return createPortal(
    <div className="r-scrim" onClick={onClose}>
      <div className="r-sheet auto-sheet" role="dialog" aria-label="New automation" onClick={(e) => e.stopPropagation()}>
        <header className="r-sheet-head">
          <b className="auto-sheet-title">New automation</b>
          <button className="icon-btn" aria-label="Close" onClick={onClose}>
            <Close size={10} />
          </button>
        </header>
        <div className="r-sheet-body auto-form">
          <div className="auto-field" role="group" aria-label="Do">
            <span>Do</span>
            <div className="r-chips">
              {WHAT.map((w) => (
                <button key={w.id} className={what === w.id ? 'r-chip on' : 'r-chip'} onClick={() => (setWhat(w.id), setError(''))}>
                  {w.label}
                </button>
              ))}
            </div>
          </div>
          {need && (
            <div className="auto-field">
              <span>{need}</span>
              {what === 'ask' ? (
                <textarea className="r-input" rows={2} value={value} autoFocus placeholder="Share today’s scripture from the Book of Mormon" onChange={(e) => (setValue(e.target.value), setError(''))} />
              ) : (
                <input className="r-input" value={value} autoFocus placeholder={what === 'open_app' ? 'Spotify' : 'Time to stretch'} onChange={(e) => (setValue(e.target.value), setError(''))} />
              )}
              {what === 'ask' && (
                <div className="r-chips auto-ideas">
                  {ASK_IDEAS.map((i) => (
                    <button key={i} className="r-chip" onClick={() => setValue(i)}>
                      {i}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="auto-when-row">
            <label className="auto-field">
              <span>At</span>
              <input className="r-input" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
            </label>
            <label className="auto-field">
              <span>Repeat</span>
              <select className="r-input" value={repeat} onChange={(e) => setRepeat(e.target.value as AutomationItem['repeat'])}>
                <option value="daily">Every day</option>
                <option value="weekdays">Weekdays</option>
                <option value="weekends">Weekends</option>
                <option value="days">On certain days</option>
                <option value="once">Once</option>
              </select>
            </label>
          </div>
          {repeat === 'days' && (
            <div className="r-chips auto-days" role="group" aria-label="Days">
              {DAY_SHORT.map((d, i) => (
                <button key={d} className={days.includes(i) ? 'r-chip on' : 'r-chip'} aria-pressed={days.includes(i)} onClick={() => (setDays((x) => (x.includes(i) ? x.filter((y) => y !== i) : [...x, i])), setError(''))}>
                  {d}
                </button>
              ))}
            </div>
          )}
          {error && <div className="card-err">{error}</div>}
        </div>
        <footer className="r-sheet-foot">
          <span className="r-spacer" />
          <button className="chore-btn" onClick={onClose}>
            Cancel
          </button>
          <button className="chore-btn primary" onClick={() => void save()}>
            Save
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  )
}

function Automations({ s }: { s: UIState | null }) {
  const [making, setMaking] = useState(false)
  const list = s?.automations ?? []
  const timers = s?.timers ?? []
  const left = (ms: number) => {
    const m = Math.max(0, Math.round((ms - Date.now()) / 60_000))
    return m < 60 ? `in ${m} min` : `at ${new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
  }
  return (
    <div className="auto-page">
      <RoutinesSection s={s} head={<SectionHead icon={<Sparkle size={12} />} tone="auto" title="Routines" />} />
      <section>
        <div className="routines-head">
          <SectionHead icon={<Bolt size={12} />} tone="auto" title="Scheduled" />
          <button className="chore-btn small auto-new" onClick={() => setMaking(true)}>
            <Plus size={11} /> New
          </button>
        </div>
        {!list.length && <p className="auto-empty">Nothing scheduled. Make one, or say “every morning at 7, share a scripture”.</p>}
        {list.length > 0 && (
          <div className="auto-list">
            {list.map((a) => (
              <div key={a.id} className={a.enabled ? 'auto-row' : 'auto-row off'}>
                <div className={`auto-icon act-${a.action}`}>
                  <AutomationIcon a={a} />
                </div>
                <div className="auto-main">
                  <div className="auto-title">{a.label}</div>
                  <div className="auto-when">
                    {a.enabled ? describeSchedule(a.time, a.repeat, a.nextAt, a.days) : a.repeat === 'once' && a.lastRunAt ? 'Done' : a.missedAt ? 'Missed · Watson or the Mac was off' : 'Off'}
                    {(a.action === 'announce' || a.action === 'ask') && a.value ? ` · “${a.value}”` : ''}
                    {a.action === 'send' && sendLine(a.value)}
                  </div>
                </div>
                {/* A one-off whose time has passed can't come back on: no switch that snaps back. */}
                {(a.enabled || a.repeat !== 'once' || a.nextAt > Date.now()) && (
                  <button role="switch" aria-checked={a.enabled} aria-label={a.enabled ? 'Turn off' : 'Turn on'} className={a.enabled ? 'toggle on' : 'toggle'} onClick={() => window.watson.setAutomationEnabled(a.id, !a.enabled)} />
                )}
                <AutoDelete a={a} />
              </div>
            ))}
          </div>
        )}
      </section>
      {making && <NewAutomation onClose={() => setMaking(false)} />}
      {timers.length > 0 && (
        <section>
          <SectionHead icon={<Clock size={12} />} tone="timer" title="Timers and alarms" />
          <div className="auto-list">
            {timers.map((t) => (
              <div key={t.id} className="auto-row">
                <div className="auto-icon timer">
                  <Clock size={16} />
                </div>
                <div className="auto-main">
                  <div className="auto-title">{t.label || (t.kind === 'alarm' ? 'Alarm' : 'Timer')}</div>
                  <div className="auto-when">Goes off {left(t.endsAt)}</div>
                </div>
                <button className="row-icon" aria-label="Cancel" title="Cancel" onClick={() => window.watson.cancelTimer(t.id)}>
                  <Close size={14} />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}

function SectionHead({ icon, tone, title }: { icon: React.ReactNode; tone: string; title: string }) {
  return (
    <header className="w-section-head">
      <span className={`w-section-icon ${tone}`}>{icon}</span>
      <h3>{title}</h3>
    </header>
  )
}

const TITLES: Record<Tab, string> = { today: 'Today', chat: 'Conversation', handoffs: 'AI agents', partners: 'Personal agents', skills: 'Skills', connections: 'Connections', library: 'Library', files: 'Files', widgets: 'Widgets', automations: 'Automations', brain: 'Brain', modes: 'Modes', calendar: 'Calendar', reminders: 'Reminders', alerts: 'Notifications', clipboard: 'Clipboard', shelf: 'Shelf', timer: 'Timer', prompter: 'Teleprompter' }

/**
 * The dock at the bottom: every place of the one panel (the dashboard and the old toolbox are one now). Watson's own
 * pages first, then the tools, then what you keep. AI agents and Library each hold a few sections, picked in the
 * page's header. Widgets live on Today.
 */
// The dock: your day and agents, then the day's tools (the owner asked for Timer, Shelf, Teleprompter, Library and Clipboard
// back: don't drop them again), then what you keep. Notifications still opens by name.
const NAV: Tab[] = ['today', 'chat', 'handoffs', 'calendar', 'reminders', 'clipboard', 'timer', 'shelf', 'prompter', 'library', 'automations']
/** Where the dock puts a quiet divider: before your day's tools. */
const DOCK_BREAK = new Set<Tab>(['calendar', 'library'])
/** The tools (pages drawn by Toolbox.tsx's ToolPage). */
const TOOL_PAGES = new Set<Tab>(['calendar', 'reminders', 'alerts', 'clipboard', 'shelf', 'timer', 'prompter'])
/** Pages with something to search. */
const SEARCHED = new Set<Tab>(['today', 'chat', 'library', 'files', 'handoffs'])
// Your brain lives with your agents: it's what Watson learns from them and hands back to them.
// What was said, recorded and saved lives with the Conversation.
const SECTIONS: Partial<Record<Tab, Tab[]>> = { handoffs: ['handoffs', 'partners', 'skills', 'brain', 'connections'], library: ['library', 'files'] }
/** Pages opened from a place without a sub-tab of their own: Modes lives on Today (its card's "All modes"). */
const OPENED_FROM: Partial<Record<Tab, Tab>> = { modes: 'today' }
const SECTION_LABEL: Partial<Record<Tab, string>> = { library: 'Saved', handoffs: 'Hand-offs', partners: 'Personal' }
/** The sidebar place a section lives in (old tab names from voice or links still open the right one). */
const placeOf = (t: Tab): Tab => OPENED_FROM[t] ?? (Object.entries(SECTIONS).find(([, list]) => list!.includes(t))?.[0] as Tab | undefined) ?? t
/** Order for the slide direction: the place first, then the section inside it. */
const orderOf = (t: Tab) => NAV.indexOf(placeOf(t)) * 10 + (SECTIONS[placeOf(t)]?.indexOf(t) ?? 0)

/** A section's icon: the same glassy rounded square everywhere (sidebar, page title). */
export function TabIcon({ tab, large }: { tab: Tab; large?: boolean }) {
  return (
    <span className={`nav-icon ${tab}${large ? ' lg' : ''}`} aria-hidden>
      <TabGlyph tab={tab} size={large ? 17 : 15} />
    </span>
  )
}

/** The dashboard's outline: hanging under the pill (with a neck as wide as the pill), growing out of it, folding back. */
function useHomeShape() {
  const [attached, setAttached] = useState<{ on: boolean; neck: number; mode: 'tab' | 'notch' }>({ on: false, neck: 0, mode: 'tab' })
  const [anim, setAnim] = useState<{ kind: 'emerge' | 'fold' | null; n: number; to?: number }>({ kind: 'emerge', n: 0 })
  // The notch's measured width when this opening began (a note on it makes it wider than the resting notch).
  const [tabWidth, setTabWidth] = useState<{ w: number; at: number } | null>(null)
  useEffect(
    () =>
      window.watson.onHomeShape((e) => {
        if (e.kind === 'attached') setAttached({ on: e.on, neck: e.neck, mode: e.mode })
        else if (e.kind === 'tabWidth') setTabWidth({ w: e.w, at: Date.now() })
        // A fold lands on the notch's width as it will be shown (wider while it carries a note), told by main.
        else {
          // Put away: the grid's edit mode, menus and gallery don't wait there for the next opening.
          if (e.kind === 'fold') window.dispatchEvent(new Event('home:folded'))
          setAnim((a) => ({ kind: e.kind, n: a.n + 1, ...(e.kind === 'fold' && e.to ? { to: e.to } : {}) }))
        }
      }),
    [],
  )
  // The window is shown only once the page is drawn as the pill (no frame of the full dashboard first).
  useLayoutEffect(() => {
    if (anim.kind !== 'emerge') return
    window.watson.homeEmerging()
    // Two frames after it's on screen (a hidden window draws none): main shows it only then, so the old picture it kept
    // from the last fold never flashes.
    let b = 0
    const a = requestAnimationFrame(() => (b = requestAnimationFrame(() => window.watson.homePainted())))
    return () => {
      cancelAnimationFrame(a)
      cancelAnimationFrame(b)
    }
  }, [anim])
  // The class comes off once the animation is over, so the next show can play it again.
  useEffect(() => {
    if (anim.kind !== 'emerge') return
    const t = setTimeout(() => setAnim((a) => (a.kind === 'emerge' ? { ...a, kind: null } : a)), 820)
    return () => clearTimeout(t)
  }, [anim])
  // Safety net: a panel left folded while you're using it (a fold that arrived after it was opened again) is drawn
  // see-through. Once it has focus and the fold had time to finish, it's put back whole.
  useEffect(() => {
    if (anim.kind !== 'fold') return
    const restore = () => {
      if (document.visibilityState !== 'visible' || !document.hasFocus()) return
      for (const a of document.getAnimations()) if (a.id === 'notch-shape' || a.id === 'notch-page') a.cancel()
      setAnim((a) => (a.kind === 'fold' ? { ...a, kind: null } : a))
    }
    const t = setTimeout(restore, 1400)
    // Kept, so a reopen within 300 ms never has a leftover restore cancel its opening animation.
    let lt: ReturnType<typeof setTimeout> | undefined
    const later = () => {
      clearTimeout(lt)
      lt = setTimeout(restore, 300)
    }
    window.addEventListener('focus', later)
    return () => {
      clearTimeout(t)
      clearTimeout(lt)
      window.removeEventListener('focus', later)
    }
  }, [anim])
  return { attached, anim, tabWidth }
}

/** Today, under the Conversation title: the date, and the next event when there is one today. */
function TodayLine({ s }: { s: UIState | null }) {
  const now = new Date()
  const date = now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
  const e = s?.glance.nextEvent
  const today = e && new Date(e.start).toDateString() === now.toDateString() && e.end > now.getTime()
  const at = e ? new Date(e.start).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : ''
  return (
    <div className="today-line">
      <span>{date}</span>
      {today && (
        <span className="today-next">
          <i aria-hidden />
          {e!.start <= now.getTime() ? `${e!.title} · now` : `${e!.title} · ${at}`}
        </span>
      )}
    </div>
  )
}

export function HomePage() {
  const shape = useHomeShape()
  // The panel has no window buttons: Esc puts it away, unless something on the page used it first (a sheet, a menu, a
  // box with words in it).
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') && (t as HTMLInputElement).value) return
      if (document.querySelector('.r-scrim, .ag-computer, .lib-menu, .card-menu, [role="menu"], [role="dialog"]')) return
      window.watson.closeHome()
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [])
  const [st, setSt] = useState<UIState | null>(null)
  useEffect(() => {
    void window.watson.getState().then(setSt)
    return window.watson.onState(setSt)
  }, [])
  const tabLive = useLive(st).item
  const tabNotch = st?.pillShape === 'notch'
  // A notch with a peek (a timer, an AI at work, a song) draws it as the tab too: the same look the notch had, so the
  // hand-over in either direction changes nothing on screen.
  const tabPeek = tabNotch && Boolean(tabLive?.peek) && !st?.arranging
  const tabRound = (st?.pillShape === 'circle' || tabNotch) && (!tabLive || tabPeek)
  const tabText = tabLive?.text ?? 'Watson'
  // The tab is drawn like the overlay's pill: the same notch width (wings around a real camera), Watson's face where the
  // overlay shows it, and the face's room at the end of a pill with words.
  const tabFace = st?.face !== false
  const tabHousing = tabNotch ? (st?.layout.housing ?? 0) : 0
  const tabWidths = notchWidths(tabHousing, tabNotch && st ? notchBase(st.layout) : undefined)
  const tabRealNotch = tabWidths.min > 0
  // A real notch is never narrower than the camera housing plus its wings, even with words in it.
  // The personal agents stay in the notch while the dashboard hangs from it: the tab draws them where the overlay did and
  // is exactly as wide (doorRoom), so the hand-over between the two never changes the notch's width.
  const tabAgents = tabNotch && tabRound && !tabPeek ? (st?.partners ?? []).slice(0, MAX_DOORS) : []
  const tabDoors = st ? doorRoom(tabAgents.length, tabRealNotch, tabWidths.rest, tabHousing, notchCorners(notchBase(st.layout)).rest) : 0
  // The notch's own depth (the tab is drawn exactly as deep, so the hand-over from the notch never changes its height).
  const tabDepth = notchDepth(st?.layout.bar).rest
  const tabDoorSize = Math.round((tabRealNotch ? 22 : notchFace(notchDepth(st?.layout.bar).rest)) * 0.9)
  const tabW = tabPeek ? tabWidths.peek : tabNotch && tabRound ? tabWidths.rest + tabDoors : tabRound ? 38 : Math.max(pillWidth(tabText) + (tabFace && !(tabNotch && !tabRealNotch) ? 32 : 0) + (tabLive?.tone === 'flash' && tabLive.icon !== 'headphones' ? 20 : 0), tabRealNotch ? tabWidths.rest : 0)
  // You tapped the tab (or called Watson) with the dashboard open: the island opens from the tab's own spot, so the
  // tab keeps its shape under it (still joined to the dashboard) and lets its contents go, so nothing shows through.
  const tabTalking = Boolean(st?.homeAttached) && st != null && modeOf(st) !== 'pill'
  const [h, setH] = useState<HistoryData>({ turns: [], jobs: [] })
  const [s, setS] = useState<UIState | null>(null)
  const [tab, setTabRaw] = useState<Tab>('today')
  // The panel's height follows the page (short pages get a short panel). Taller: the window grows first, then the
  // panel glides down to it; shorter: the panel glides up first, then the window shrinks (nothing ever clips or jumps).
  // Today's grid says how many rows of widgets it shows (four or fewer = one row, so the panel frames just those).
  const [todayRows, setTodayRows] = useState(2)
  useEffect(() => {
    const f = (e: Event) => setTodayRows((e as CustomEvent<number>).detail)
    window.addEventListener('today:rows', f)
    return () => window.removeEventListener('today:rows', f)
  }, [])
  const [query, setQuery] = useState('')
  // Today's search box searches everything (Notes, Mail, Calendar…): its results take the page, full height.
  const searchingAll = tab === 'today' && query.trim().length >= 2
  // A search belongs to the page it was typed on.
  useEffect(() => setQuery(''), [tab])
  const targetH = searchingAll ? pageHeight('chat') : pageHeight(tab, todayRows)
  const [panelH, setPanelH] = useState(targetH)
  useEffect(() => {
    if (targetH === panelH) return
    if (targetH > panelH) {
      window.watson.homeHeight(targetH)
      const r = requestAnimationFrame(() => requestAnimationFrame(() => setPanelH(targetH)))
      return () => cancelAnimationFrame(r)
    }
    setPanelH(targetH)
    const t = setTimeout(() => window.watson.homeHeight(targetH), 470)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetH])
  // Widgets live on Today now: "widgets" (Watson's words, an old link) opens Today with its grid in edit.
  const setTab = (t: Tab, gallery = false) => {
    if (t !== 'widgets') return setTabRaw(t)
    setTabRaw('today')
    // Always on (never a toggle, which turned an open edit off); "the widget gallery" opens the gallery too.
    setTimeout(() => window.dispatchEvent(new CustomEvent('today:grid-edit', { detail: gallery ? 'gallery' : 'on' })), 350)
  }
  // The talk shortcut as the user set it (it was always drawn as ⌥ Space).
  const [hotkey, setHotkey] = useState('Alt+Space')
  useEffect(() => {
    void window.watson.getSettings().then((x) => x?.hotkey && setHotkey(x.hotkey))
  }, [])
  const hotkeyKeys = hotkey.replace('Alt', '⌥').replace('Option', '⌥').replace('Shift', '⇧').replace('Command', '⌘').replace('Control', '⌃').replace('Ctrl', '⌃').split('+')
  // The fades under the title and above the ask box show only when content actually sits under them.
  useEffect(() => {
    const update = () => {
      const main = document.querySelector<HTMLElement>('.home-main')
      const el = main?.querySelector<HTMLElement>('.home-scroll')
      if (!main || !el) return
      main.dataset.scrolled = el.scrollTop > 4 ? '1' : ''
      main.dataset.more = el.scrollHeight - el.scrollTop - el.clientHeight > 4 ? '1' : ''
    }
    const onScroll = (e: Event) => (e.target as HTMLElement)?.classList?.contains('home-scroll') && update()
    document.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', update)
    // Content arrives after the tab opens (lists load, cards grow): check again as it settles.
    const ro = new ResizeObserver(update)
    const watch = () => document.querySelectorAll('.home-scroll > *').forEach((n) => ro.observe(n))
    const t = setTimeout(() => (update(), watch()), 60)
    const t2 = setTimeout(update, 600)
    return () => {
      document.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', update)
      ro.disconnect()
      clearTimeout(t)
      clearTimeout(t2)
    }
  }, [tab])
  const [text, setText] = useState('')
  // A Library row picked before asking: "summarize it" means that one.
  const [picked, setPicked] = useState<LibraryPick[]>([])
  const bottom = useRef<HTMLDivElement>(null)
  // Turns that arrive while the window is open slide in; the ones already there don't animate on open.
  const openedAt = useRef(Date.now())
  // Tab changes slide the way the sidebar goes (down the list = from the right). No sweep of light: mid-motion it read as a flicker.
  // Worked out once per tab change, during render, so a later re-render can't flip it back to 'next'.
  const prevTab = useRef(tab)
  const dir = useRef<'next' | 'prev'>('next')
  if (prevTab.current !== tab) {
    dir.current = orderOf(tab) >= orderOf(prevTab.current) ? 'next' : 'prev'
    prevTab.current = tab
  }
  const tabDir = dir.current

  useEffect(() => {
    void window.watson.getHistory().then(setH)
    void window.watson.getState().then(setS)
    // Opened for something ("add my Canvas widget to the dashboard"): show that tab.
    const show = (f: HomeFocus | null) => {
      if (!f) return
      if (f.skillIdea) setSkillSeed({ idea: f.skillIdea.idea, agent: f.skillIdea.agent, n: Date.now() })
      if (f.tab === 'widgets') setTab('widgets', Boolean(f.gallery))
      else setTabRaw(f.tab)
    }
    void window.watson.homeFocus().then(show)
    const a = window.watson.onHistory(setH)
    const b = window.watson.onState(setS)
    const c = window.watson.onHomeFocus((f) => {
      show(f)
      void window.watson.homeFocus()
    })
    return () => {
      a()
      b()
      c()
    }
  }, [])

  // The feed's filter: everything, Watson's own answers, or one agent's posts.
  const [from, setFrom] = useState<string>('all')
  const posters = useMemo(() => [...new Set(h.turns.map((t) => t.agent).filter((a): a is string => Boolean(a && partnerOf(a))))], [h.turns])
  const turns = useMemo(() => {
    const q = query.trim().toLowerCase()
    const byWho = from === 'all' ? h.turns : from === 'watson' ? h.turns.filter((t) => !t.agent) : h.turns.filter((t) => t.agent === from)
    return q ? byWho.filter((t) => `${t.you} ${t.watson} ${t.title ?? ''} ${partnerOf(t.agent)?.name ?? ''}`.toLowerCase().includes(q)) : byWho
  }, [h.turns, query, from])
  const activeJobs = (s?.jobs ?? []).filter((j) => !['done', 'failed'].includes(j.status))
  // Anything an agent waits on you for: a hand-off's question, your personal agent's question, a coding session's.
  const waiting = [
    ...(s?.asks ?? []).filter((a) => a.state === 'open' || a.state === 'sending'),
    ...(s?.agentTalk?.step === 'asking' ? [s.agentTalk] : []),
    ...(s?.coding?.sessions ?? []).filter((c) => c.waiting),
  ]

  useEffect(() => {
    // Scroll the chat itself (scrollIntoView would also scroll the window if anything let it).
    const area = bottom.current?.closest<HTMLElement>('.home-scroll')
    if (tab === 'chat' && area) area.scrollTop = area.scrollHeight
  }, [turns.length, tab])

  // Stays at the bottom while you're there: anything growing at the end (the "Thinking…" bubble, an answer
  // still arriving, a card loading) keeps the newest line in view. Scrolled up to read, it stays put.
  useEffect(() => {
    const area = bottom.current?.closest<HTMLElement>('.home-scroll')
    if (tab !== 'chat' || !area) return
    let pinned = true
    const onScroll = () => {
      pinned = area.scrollHeight - area.scrollTop - area.clientHeight < 80
    }
    const follow = new MutationObserver(() => {
      if (pinned) area.scrollTop = area.scrollHeight
    })
    // Sizes that change with no new nodes (a picture or a card that finishes loading, a card unfolding) count too:
    // without this the newest lines slipped below the edge and the chat showed a gap until the next scroll.
    const grow = new ResizeObserver(() => {
      if (pinned) area.scrollTop = area.scrollHeight
    })
    for (const c of area.children) grow.observe(c)
    area.addEventListener('scroll', onScroll, { passive: true })
    follow.observe(area, { childList: true, subtree: true, characterData: true })
    return () => {
      area.removeEventListener('scroll', onScroll)
      follow.disconnect()
      grow.disconnect()
    }
  }, [tab])

  // Today's "For you" asks: shown above the Ask box only while it's clicked into and empty.
  const [todayAsks, setTodayAsks] = useState<{ id: string; label: string; ask: string }[]>([])
  // "Make it a skill" on an AI's computer: Skills opens with the editor and that request as its idea.
  const [skillSeed, setSkillSeed] = useState<SkillSeed | null>(null)
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ idea: string; agent?: string }>).detail
      setSkillSeed({ idea: d.idea, agent: d.agent, n: Date.now() })
      setTab('skills')
    }
    const go = (e: Event) => setTab((e as CustomEvent<Tab>).detail)
    window.addEventListener('watson:skill-from', on)
    window.addEventListener('watson:open-tab', go)
    return () => {
      window.removeEventListener('watson:skill-from', on)
      window.removeEventListener('watson:open-tab', go)
    }
  }, [])
  const [askFocused, setAskFocused] = useState(false)
  const askBox = useRef<HTMLInputElement>(null)
  // "Ask Watson about these" (Library): the box takes the focus.
  useEffect(() => {
    const go = () => askBox.current?.focus()
    window.addEventListener('watson:focus-ask', go)
    return () => window.removeEventListener('watson:focus-ask', go)
  }, [])
  const attach = useAttach()
  const send = () => {
    const t = askText(text, attach.files)
    if (!t) return
    if (attach.files.length) window.watson.askFiles(t, attach.files.map((f) => f.path), picked.length ? picked : undefined)
    else window.watson.ask(t, picked.length ? picked : undefined)
    attach.clear()
    setText('')
    setPicked([])
    setTab('chat')
  }

  const scheduled = (s?.automations.filter((a) => a.enabled).length ?? 0) + (s?.timers.length ?? 0)

  // Hand-off cards saved with a turn show the job as it is now, not as it was when asked.
  const live = (blocks: Block[]): Block[] =>
    blocks.map((b) => {
      if (b.type !== 'delegation') return b
      const now = (s?.jobs ?? []).find((j) => j.jobId === b.data.jobId) ?? h.jobs.find((j) => j.jobId === b.data.jobId)
      return now ? { type: 'delegation', data: now } : b
    })

  // When the turn now under way began (a saved turn from before it, with the same words, isn't its copy).
  const turnFrom = useRef(0)
  const busy = Boolean(s && s.phase !== 'idle')
  if (busy && !turnFrom.current) turnFrom.current = Date.now()
  if (!busy && turnFrom.current) turnFrom.current = 0
  // The live turn is drawn until its saved copy arrives (it's saved while the answer is still being spoken).
  const newest = h.turns[h.turns.length - 1]
  const landed = Boolean(s?.transcript && newest && newest.you === s.transcript && newest.at >= turnFrom.current - 1000)
  // Words already drawn as the live turn: their saved copy takes its place as it is (no rise-in), or the same lines
  // vanished and faded back in (the Conversation "blink").
  // (Also by time: a turn saved while, or just after, a live turn was on screen is that turn, even if its words were
  // tidied when saved.)
  const seenLive = useRef(new Set<string>())
  const liveSeenAt = useRef(0)
  if (s?.transcript && s.phase !== 'idle') {
    seenLive.current.add(s.transcript)
    liveSeenAt.current = Date.now()
  }
  // The Conversation shown anew (the tab picked, or the kept-warm panel opened again): what's already saved is drawn as it
  // is. Before, a turn saved while the panel waited hidden rose in again on every visit (a blink of the newest lines).
  const shownKey = `${tab}|${shape.anim.kind === 'emerge' ? 'emerge' : ''}`
  const lastShown = useRef('')
  if (lastShown.current !== shownKey) {
    if (tab === 'chat') openedAt.current = Date.now()
    lastShown.current = shownKey
  }
  const isFresh = (t: HistoryTurn) => t.at > openedAt.current && !seenLive.current.has(t.you) && t.at > liveSeenAt.current + 3000
  // One long conversation, grouped by day; a search narrows it.
  const groups = byDay(turns)

  const renderTurn = (t: HistoryTurn) => t.agent ? (
                  <Safe key={t.id}>
                    <AgentPost t={t} fresh={isFresh(t)} />
                  </Safe>
  ) : (
                  <Safe key={t.id}>
                  <div className={isFresh(t) ? 'turn fresh' : 'turn'}>
                    {t.you && (
                      <div className="bubble you">
                        {t.you}
                        <span className="stamp">
                          {time(t.at)}
                          {t.mode === 'voice' ? ' · spoken' : ''}
                        </span>
                      </div>
                    )}
                    {t.watson && !replyRepeatsPanel(t.watson, t.blocks) && (
                      <div className={t.watson.startsWith('⚠︎') ? 'bubble watson err' : 'bubble watson'}>
                        <Markdown text={t.watson} />
                        {!t.watson.startsWith('⚠︎') && <CardCopy text={t.watson} min={140} />}
                      </div>
                    )}
                    {pastBlocks(t.blocks, s?.panel?.blocks).length > 0 && (
                      <div className="turn-blocks">
                        {t.title && <div className="turn-title">{t.title}</div>}
                        <Blocks blocks={live(pastBlocks(t.blocks, s?.panel?.blocks))} appear={false} />
                      </div>
                    )}
                  </div>
                  </Safe>
  )

  const animClass = shape.anim.kind ? ` ${shape.anim.kind}` : ''
  // Part of the notch: the panel grows out of it and folds back into it with a clip animation the graphics layer runs on
  // its own (fixed numbers, set from here). The old one moved CSS variables, which the page had to redraw every frame;
  // about one frame in five reached the screen without its update, which read as choppy.
  const homeRef = useRef<HTMLDivElement>(null)
  // The tab is as wide as the notch it stands for: its measured width while opening (a note is wider), the width it folds
  // onto while closing, else the computed one.
  const [measured, setMeasured] = useState<{ w: number; text: string } | null>(null)
  useEffect(() => {
    if (shape.tabWidth) setMeasured({ w: shape.tabWidth.w, text: tabText })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shape.tabWidth])
  const tabShown = shape.anim.kind === 'fold' && shape.anim.to ? shape.anim.to : measured && measured.text === tabText ? measured.w : tabW
  const notchShape = shape.attached.on && shape.attached.mode === 'notch'
  const tabR = st ? notchCorners(notchBase(st.layout)).rest : 14
  useLayoutEffect(() => {
    const el = homeRef.current
    // Every opening starts from a visible page (a fold's fade holds the page at 0 until then, whatever the shape is now).
    if (el && shape.anim.kind === 'emerge') for (const f of el.querySelector('.home-main')?.getAnimations() ?? []) if (f.id === 'notch-page') f.cancel()
    if (!el || !notchShape || !shape.anim.kind) return
    for (const a of el.getAnimations()) if (a.id === 'notch-shape') a.cancel()
    const to = shape.anim.kind === 'fold' && shape.anim.to ? shape.anim.to : tabW
    const side = Math.max(0, Math.round((el.offsetWidth - to) / 2))
    const folded = `inset(0px ${side}px ${el.offsetHeight}px ${side}px round 0px 0px ${tabR}px ${tabR}px)`
    const open = 'inset(0px 0px 0px 0px round 0px 0px 28px 28px)'
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const a =
      shape.anim.kind === 'emerge'
        ? el.animate([{ clipPath: folded }, { clipPath: open }], { duration: reduce ? 1 : 560, easing: 'cubic-bezier(0.32, 0.72, 0, 1)', fill: 'both' })
        : // No pause before it: a delay (and a slow ease-in) held a big black slab on screen after the page had faded,
          // which read as a stall. The shape now starts folding as the page fades, and settles softly into the notch.
          el.animate([{ clipPath: open }, { clipPath: folded }], { duration: reduce ? 1 : 500, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'forwards' })
    a.id = 'notch-shape'
    // Opened: the clip goes (the panel's own rounded corners take over). Folded: it stays folded until it's shown again.
    if (shape.anim.kind === 'emerge') a.onfinish = () => a.cancel()
    // The page fades the same way (on the graphics layer, literal numbers): a CSS fade on its children ran in the page
    // but never reached the screen while the clip moved, so the fold showed cut-off words and cards.
    const main = el.querySelector<HTMLElement>('.home-main')
    if (main) {
      for (const f of main.getAnimations()) if (f.id === 'notch-page') f.cancel()
      const f =
        shape.anim.kind === 'emerge'
          ? main.animate([{ opacity: 0 }, { opacity: 1 }], { duration: reduce ? 1 : 340, delay: reduce ? 0 : 220, easing: 'cubic-bezier(0.33, 0, 0.2, 1)', fill: 'both' })
          : main.animate([{ opacity: 1 }, { opacity: 0 }], { duration: reduce ? 1 : 130, easing: 'cubic-bezier(0.2, 0, 0.4, 1)', fill: 'forwards' })
      f.id = 'notch-page'
      if (shape.anim.kind === 'emerge') f.onfinish = () => f.cancel()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shape.anim, notchShape])
  return (
    // The frame holds the tab (the pill, or the notch) and the body below it as separate layers: the tab
    // morphs from the pill into a tab while the body grows out under it with its own rounded corners.
    <div
      className={`home-frame${animClass}${tabTalking ? ' talking' : ''}`}
      data-attached={shape.attached.on ? shape.attached.mode : undefined}
      style={{ '--neck': `${Math.max(24, shape.attached.neck)}px`, '--tab': `${tabShown}px`, '--ph': `${panelH}px`, '--page-h': `${targetH}px`, '--tab-h': `${tabDepth}px`, '--tab-r': `${st ? notchCorners(notchBase(st.layout)).rest : 14}px` } as React.CSSProperties}
    >
      {/* A notch's flared shoulders where it meets the screen's top edge. */}
      <span className="home-notch-flare left" aria-hidden />
      <span className="home-notch-flare right" aria-hidden />
      {/* The pill itself, as this window's tab: click to talk, like the pill. */}
      <button
        className={tabRound ? 'home-tab round' : 'home-tab'}
        // A big display draws the pill bigger (the overlay page is zoomed by layout.scale): the tab matches it.
        style={!tabNotch && st?.layout.scale ? { scale: String(st.layout.scale), transformOrigin: '50% 0' } : undefined}
        onClick={() => window.watson.toggleListen()}
        onContextMenu={(e) => {
          // The same short menu as the pill's right-click.
          e.preventDefault()
          window.watson.pillMenu()
        }}
        aria-label="Talk to Watson"
        tabIndex={shape.attached.on ? 0 : -1}
      >
        {tabPeek && tabLive ? (
          <TabPeek item={tabLive} st={st!} face={tabFace && !tabRealNotch} realNotch={tabRealNotch} agents={(st?.partners ?? []).slice(0, MAX_DOORS)} doorSize={tabDoorSize} />
        ) : tabRound && tabRealNotch && tabAgents.length > 0 ? (
          // A real notch with agents: Watson's face in the left wing, the agents in the right one (as the overlay has them).
          <span className="home-tab-pair">
            {tabFace ? <Mascot finish={st?.faceFinish ?? 'phosphor'} mood="rest" size={22} still={Boolean(st?.faceStill)} trick={st?.trick} /> : <Orb phase="idle" size={20} />}
            <TabDoors busy={st ? busyAgents(st) : undefined} agents={tabAgents} all={(st?.partners ?? []).map((p) => p.id)} size={tabDoorSize} />
          </span>
        ) : tabRound && tabRealNotch ? (
          // A real notch: orb and face in the wings either side of the camera, like the overlay's resting notch.
          <span className="home-tab-pair">
            <Orb phase="idle" size={20} />
            {tabFace && <Mascot finish={st?.faceFinish ?? 'phosphor'} mood="rest" size={22} still={Boolean(st?.faceStill)} trick={st?.trick} />}
          </span>
        ) : tabFace && (tabRound || (tabNotch && !tabRealNotch)) ? (
          <>
            <Mascot finish={st?.faceFinish ?? 'phosphor'} mood="rest" size={tabNotch ? notchFace(notchDepth(st?.layout.bar).rest) : 26} still={Boolean(st?.faceStill)} trick={st?.trick} />
            {tabAgents.length > 0 && <TabDoors busy={st ? busyAgents(st) : undefined} agents={tabAgents} all={(st?.partners ?? []).map((p) => p.id)} size={tabDoorSize} />}
          </>
        ) : (
          <Orb phase="idle" size={tabRound ? 24 : 22} recording={st?.recording?.state === 'recording' ? 'on' : st?.recording?.state === 'paused' ? 'paused' : null} />
        )}
        {/* The same little icon the notch shows beside a note ("Copied", "Screenshot saved"…), so the hand-over back to the
            notch doesn't shift the words. */}
        {!tabRound && tabLive?.tone === 'flash' && tabLive.icon !== 'headphones' && (
          <span className={`pill-flash-icon ${tabLive.icon ?? ''}`}>{tabLive.icon === 'charging' ? <Bolt size={11} /> : tabLive.icon === 'screenshot' ? <Crop size={11} /> : tabLive.icon === 'note' ? <Bell size={11} /> : tabLive.icon === 'delight' ? <Sparkle size={11} /> : <Check size={11} />}</span>
        )}
        {!tabRound && <span className="home-tab-text">{tabText}</span>}
        {!tabRound && tabFace && !(tabNotch && !tabRealNotch) && <Mascot finish={st?.faceFinish ?? 'phosphor'} mood="rest" size={24} still={Boolean(st?.faceStill)} trick={st?.trick} />}
      </button>
      <div ref={homeRef} className={`home${animClass}`}>
      {/* Files or pictures dropped anywhere on the page go with the next question (chips in the Ask box). */}
      <main className="home-main" data-tab={tab} data-dir={tabDir} {...attach.dropProps}>
        {/* The top bar: where you are on the left; search (where there's something to search) and, as part of the notch,
            the fold-away button on the right. The notch itself (Watson and your agents) sits in the middle of it. */}
        <div className="home-top">
          <span className="home-top-title">
            <TabGlyph tab={tab} size={14} />
            <b>{TITLES[placeOf(tab)]}</b>
          </span>
          <span className="home-top-right">
            {SEARCHED.has(tab) && (
              <label className="home-search">
                <Search size={12} />
                <input
                  placeholder={tab === 'today' ? 'Search everything' : 'Search'}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape' && query) {
                      e.preventDefault()
                      setQuery('')
                    }
                  }}
                />
                {query && (
                  <button aria-label="Clear search" onClick={() => setQuery('')}>
                    <Close size={9} />
                  </button>
                )}
              </label>
            )}
            <button className="home-notch-fold" onClick={() => window.watson.closeHome()} aria-label="Put the dashboard away" title="Put away (Esc)">
              <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden>
                <path d="M4 10l4-4 4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          </span>
        </div>
        {/* Only when the notch isn't showing the same card itself (two Send cards, one over the other). */}
        {s?.confirm && modeOf(s) === 'pill' && (
          <div className="needs-you">
            <Beam kind="needs" radius={14} />
            <div className="needs-title">
              <Warning size={14} /> Needs your OK · {s.confirm.title}
            </div>
            <div className="needs-body">{s.confirm.body}</div>
            {s.confirm.files && s.confirm.files.length > 0 && (
              <div className="file-chips">
                {s.confirm.files.map((f) => (
                  <FileChip key={f.name} name={f.name} kind={f.kind} size={f.size} />
                ))}
              </div>
            )}
            <div className="needs-actions">
              <button className="btn" onClick={() => window.watson.answerConfirm(s.confirm!.id, false)}>
                Cancel
              </button>
              <button className="btn primary" onClick={() => window.watson.answerConfirm(s.confirm!.id, true, s.confirm!.hash)}>
                {s.confirm.actionLabel}
              </button>
            </div>
          </div>
        )}

        <header className={tab === 'today' ? 'home-head today-head' : TOOL_PAGES.has(tab) ? 'home-head toolpage-head' : 'home-head'}>
          <div className="home-head-titles">
            {tab === 'chat' && <TodayLine s={s} />}
            {OPENED_FROM[tab] && (
              <button className="head-back" onClick={() => setTab(OPENED_FROM[tab]!)}>
                ← {TITLES[OPENED_FROM[tab]!]}
              </button>
            )}
          </div>
          {SECTIONS[placeOf(tab)] && (
            <nav className="sub-tabs" aria-label={`${TITLES[placeOf(tab)]} sections`}>
              {SECTIONS[placeOf(tab)]!.map((n) => (
                <button key={n} className={tab === n ? 'on' : ''} aria-current={tab === n ? 'page' : undefined} onClick={() => setTab(n)}>
                  {SECTION_LABEL[n] ?? TITLES[n]}
                </button>
              ))}
            </nav>
          )}
          {tab === 'handoffs' && (
            // Choose which AIs Watson uses and which show here: one small icon at the end of the section row.
            <button className="team-btn head-icon" onClick={() => window.dispatchEvent(new CustomEvent('agents:choose'))} aria-label="Choose AIs" title="Choose AIs">
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
                <path d="M2.5 4.5h7M12.5 4.5h1M2.5 11.5h1M6.5 11.5h7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                <circle cx="11" cy="4.5" r="1.6" fill="none" stroke="currentColor" strokeWidth="1.4" />
                <circle cx="5" cy="11.5" r="1.6" fill="none" stroke="currentColor" strokeWidth="1.4" />
              </svg>
            </button>
          )}
          {tab === 'chat' && (
            <button
              className="glass-btn round chat-pop"
              title="Pull the conversation to the side"
              aria-label="Pull the conversation to the side"
              onClick={(e) => {
                // The chat lifts off right where it is on screen, then glides to the side (main/companion.ts).
                const main = (e.currentTarget.closest('.home-main') as HTMLElement | null) ?? document.body
                const r = main.getBoundingClientRect()
                window.watson.companionOpen({ x: window.screenX + r.left, y: window.screenY + r.top, width: r.width, height: r.height })
              }}
            >
              <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden>
                <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="2.6" fill="none" stroke="currentColor" strokeWidth="1.4" />
                <path d="M9.6 2.9v10.2" stroke="currentColor" strokeWidth="1.4" />
                <path d="M5 6.4l1.7 1.6L5 9.6" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          )}
        </header>

        {TOOL_PAGES.has(tab) ? (
          <div key={tab} className="home-scroll tool-scroll">
            {s && <ToolPage s={s} tab={tab as ToolPageKey} />}
          </div>
        ) : searchingAll ? (
          <div key="search" className="home-scroll everything">
            <EverythingSearch query={query} />
          </div>
        ) : tab === 'today' ? (
          <div key={tab} className="home-scroll fit">
            <TodayPage s={s} h={h} onOpen={setTab} onSuggestions={setTodayAsks} />
          </div>

        ) : tab === 'modes' ? (
          <div key={tab} className="home-scroll">
            <ModesPage s={s} />
          </div>
        ) : tab === 'brain' ? (
          <div key={tab} className="home-scroll">
            <BrainPage />
          </div>
        ) : tab === 'partners' ? (
          <div key={tab} className="home-scroll">
            {s && <PartnersPage s={s} />}
          </div>
        ) : tab === 'skills' ? (
          <div key={tab} className="home-scroll">
            <SkillsPage s={s} seed={skillSeed} />
          </div>
        ) : tab === 'connections' ? (
          <div key={tab} className="home-scroll">
            <ConnectionsPage />
          </div>
        ) : tab === 'automations' ? (
          <div key={tab} className="home-scroll">
            <Automations s={s} />
          </div>
        ) : tab === 'chat' ? (
          <div key={tab} className="home-scroll chat">
            {posters.length > 0 && (
              <div className="feed-from" role="tablist" aria-label="Show posts from">
                <button role="tab" aria-selected={from === 'all'} className={from === 'all' ? 'on' : ''} onClick={() => setFrom('all')}>
                  All
                </button>
                <button role="tab" aria-selected={from === 'watson'} className={from === 'watson' ? 'on' : ''} onClick={() => setFrom('watson')}>
                  Watson
                </button>
                {posters.map((id) => (
                  <button key={id} role="tab" aria-selected={from === id} title={partnerOf(id)?.name} className={from === id ? 'on' : ''} onClick={() => setFrom(id)}>
                    <AgentMark name={partnerOf(id)!.mark} size={16} />
                    <span>{partnerOf(id)!.name}</span>
                  </button>
                ))}
              </div>
            )}
            {groups.length === 0 &&
              !(s && s.phase !== 'idle') &&
              (query ? (
                <Empty icon={<Search size={20} />} tone="search" text="No matches" />
              ) : (
                <div className="home-empty first-chat">
                  <Orb phase="idle" size={48} />
                  <p className="first-chat-line">Ask Watson or your agents. What you ask and what they answer stays here.</p>
                  <p>
                    {hotkeyKeys.map((k) => (
                      <kbd key={k}>{k}</kbd>
                    ))}
                  </p>
                </div>
              ))}
            {groups.map((g) => (
              <section key={g.day}>
                <div className="day">{g.day}</div>
                {g.turns.map(renderTurn)}
              </section>
            ))}
            {s && s.phase !== 'idle' && !query && !landed && (
              <div className="turn">
                {s.transcript && <div className="bubble you pending">{s.transcript}</div>}
                {(s.reply || !s.panel?.blocks?.length) && (
                  <div className="bubble watson pending">{s.reply ? <Markdown text={s.reply} /> : <span className="shimmer">{s.phase === 'listening' ? 'Listening…' : 'Thinking…'}</span>}</div>
                )}
                {/* The turn's cards arrive here too, so its saved copy looks the same when it takes over. */}
                {Boolean(s.panel?.blocks?.length) && (
                  <div className="turn-blocks">
                    <Blocks blocks={live(s.panel!.blocks)} />
                  </div>
                )}
              </div>
            )}
            <div ref={bottom} />
          </div>
        ) : tab === 'library' ? (
          <div key={tab} className="home-scroll">
            <LibraryPage query={query} picked={picked} onPick={setPicked} />
          </div>
        ) : tab === 'files' ? (
          <div key={tab} className="home-scroll">
            <FilesPage query={query} agents={s?.agents ?? []} />
          </div>
        ) : (
          <div key={tab} className="home-scroll">
            <AgentsPage h={h} s={s} query={query} />
          </div>
        )}

        {/* The bottom row: the dock of places, and beside it the Ask box (one slim pill, Watson's mark at its start). */}
        <div className="home-bottom">
          {/* The dock: one small icon per place, the one you're on lit; counts as quiet dots. Settings at the end. */}
          <nav className="home-dock" aria-label="Places">
            {NAV.map((n) => (
              <Fragment key={n}>
                {DOCK_BREAK.has(n) && <span className="dock-sep" aria-hidden />}
                <button className={placeOf(tab) === n ? 'on' : ''} aria-current={placeOf(tab) === n ? 'page' : undefined} aria-label={TITLES[n]} title={TITLES[n]} onClick={() => setTab(n)}>
                  <TabGlyph tab={n} size={16} />
                  {n === 'handoffs' && waiting.length > 0 && <span className="dock-dot attention" aria-hidden />}
                  {n === 'handoffs' && !waiting.length && activeJobs.length > 0 && <span className="dock-dot live" aria-hidden />}
                  {n === 'automations' && scheduled > 0 && <span className="dock-dot" aria-hidden />}
                </button>
              </Fragment>
            ))}
            <span className="dock-sep" aria-hidden />
            <button aria-label="Settings" title="Settings" onClick={() => window.watson.openSettings()}>
              <Gear size={16} />
            </button>
          </nav>
          <form
            className={attach.over ? 'home-ask drop-over' : 'home-ask'}
            onSubmit={(e) => {
              e.preventDefault()
              send()
            }}
          >
            {/* Watson's beam in blue while it works on what you asked here. */}
            {s?.homeTurn && s.phase === 'thinking' && <Beam kind="thinking" radius={14} strength={0.7} />}
            {picked.length > 0 && (
              <span className="ask-about" title={`Watson will know you mean ${picked.map((p) => `“${p.title}”`).join(', ')}`}>
                About: <b>{picked.length === 1 ? picked[0].title : `${picked.length} things`}</b>
                <button type="button" aria-label="Clear" onClick={() => setPicked([])}>
                  ×
                </button>
              </span>
            )}
            {tab === 'today' && askFocused && !text.trim() && !picked.length && todayAsks.length > 0 && (
              <div className="ask-ideas" aria-label="For you">
                {todayAsks.map((x) => (
                  <button
                    key={x.id}
                    type="button"
                    className="ask-idea for-you-chip"
                    data-id={x.id}
                    // Keeps the box focused so the list doesn't vanish before the click lands.
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      window.watson.ask(x.ask)
                      ;(document.activeElement as HTMLElement | null)?.blur()
                    }}
                  >
                    {x.label}
                  </button>
                ))}
              </div>
            )}
            <span className="ask-mark" aria-hidden>
              <Mascot finish={st?.faceFinish ?? 'phosphor'} mood={s?.phase === 'thinking' ? 'think' : 'rest'} size={18} still />
            </span>
            <input
              ref={askBox}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onFocus={() => setAskFocused(true)}
              onBlur={() => setAskFocused(false)}
              onPaste={attach.onPaste}
              placeholder={picked.length === 1 ? `Ask about ${picked[0].title}…` : picked.length ? `Ask about these ${picked.length}…` : attach.files.length ? 'Ask about this…' : 'Ask Watson…'}
              spellCheck={false}
            />
            <AttachChips files={attach.files} onRemove={attach.remove} />
            <button
              type="button"
              className={`ask-mic${s?.phase === 'listening' ? ' on' : ''}`}
              aria-label={s?.phase === 'listening' ? 'Stop listening' : 'Speak'}
              title={s?.phase === 'listening' ? 'Stop listening' : 'Speak'}
              // Your words so far go along; what you say joins them in the notch's box (Enter there sends it all).
              onClick={() => {
                // Stopping keeps the words already in the notch's box (sending '' there wiped what you'd typed).
                window.watson.dictate(s?.phase === 'listening' ? (s.draft?.text ?? '') + (text ? ` ${text}` : '') : text)
                setText('')
              }}
            >
              <Mic size={13} />
            </button>
            <button type="submit" className="send" disabled={!text.trim() && !attach.files.length} aria-label="Send">
              <ArrowUp size={15} />
            </button>
          </form>
        </div>
      </main>
      </div>
    </div>
  )
}

/** Delete an automation. A message you approved, a write-up routine or a shut-down asks for a second click (4 s). */
function AutoDelete({ a }: { a: AutomationItem }) {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    if (!armed) return
    const t = setTimeout(() => setArmed(false), 4000)
    return () => clearTimeout(t)
  }, [armed])
  const careful = ['send', 'capture', 'shut_down', 'restart'].includes(a.action) && a.enabled
  return (
    <button
      className={armed ? 'row-icon auto-del armed' : 'row-icon auto-del'}
      aria-label={armed ? 'Delete it' : 'Delete'}
      title={armed ? 'Click again to delete' : 'Delete'}
      onClick={() => (careful && !armed ? setArmed(true) : window.watson.removeAutomation(a.id))}
    >
      {armed ? <span className="auto-del-word">Delete?</span> : <Trash size={15} />}
    </button>
  )
}
