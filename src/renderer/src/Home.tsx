// The Watson window: everything in one place. Your recent requests as a simple chat, every
// hand-off to your other AIs with its full answer, and anything waiting for your OK on top.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { AutomationItem, Block, HistoryData, HistoryTurn, HomeFocus, UIState } from '@shared/types'
import { describeSchedule } from '@shared/schedule'
import { ArrowUp, Bolt, Clock, Close, Gear, Mic, Moon, Pencil, Power, Search, Sparkle, Speaker, TabGlyph, Trash, Warning, type TabKey } from './components/Icons'
import { MacWidgetsSection } from './MacWidgets'
import { WatsonTilesSection } from './WatsonTiles'
import { RoutinesSection } from './Routines'
import { Markdown } from './components/Markdown'
import { Orb } from './components/Orb'
import { pillWidth, useLive } from './pill'
import { Blocks } from './widgets/Blocks'
import { BrainPage } from './BrainPage'
import { ModesPage } from './Modes'
import { FilesPage } from './Files'
import { LibraryPage } from './Library'
import { AgentsPage } from './Agents'
import { FileChip } from './components/FileChip'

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

/** Earlier turns split at each "New conversation", newest first, titled by their first question. */
function conversations(turns: HistoryTurn[], breaks: number[]) {
  const out = new Map<number, HistoryTurn[]>()
  for (const t of turns) {
    const n = breaks.filter((b) => b < t.at).length
    out.set(n, [...(out.get(n) ?? []), t])
  }
  return [...out.values()]
    .map((ts) => ({ at: ts[0].at, turns: ts, title: (ts.find((t) => t.you.trim())?.you ?? ts[0].title ?? 'Conversation').slice(0, 80) }))
    .reverse()
}

/** An icon and one short line. */
function Empty({ icon, text, tone }: { icon: React.ReactNode; text: string; tone: string }) {
  return (
    <div className="home-empty">
      <div className={`empty-icon ${tone}`}>{icon}</div>
      <p>{text}</p>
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
    default:
      return <Bolt size={16} />
  }
}

function Automations({ s }: { s: UIState | null }) {
  const list = s?.automations ?? []
  const timers = s?.timers ?? []
  const left = (ms: number) => {
    const m = Math.max(0, Math.round((ms - Date.now()) / 60_000))
    return m < 60 ? `in ${m} min` : `at ${new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
  }
  return (
    <div className="auto-page">
      <RoutinesSection s={s} head={<SectionHead icon={<Sparkle size={12} />} tone="auto" title="Routines" />} />
      {!list.length && !timers.length && <Empty icon={<Bolt size={22} />} tone="auto" text="Nothing scheduled" />}
      {list.length > 0 && (
        <section>
          <SectionHead icon={<Bolt size={12} />} tone="auto" title="Scheduled" />
          <div className="auto-list">
            {list.map((a) => (
              <div key={a.id} className={a.enabled ? 'auto-row' : 'auto-row off'}>
                <div className={`auto-icon ${a.action}`}>
                  <AutomationIcon a={a} />
                </div>
                <div className="auto-main">
                  <div className="auto-title">{a.label}</div>
                  <div className="auto-when">
                    {a.enabled ? describeSchedule(a.time, a.repeat, a.nextAt) : a.repeat === 'once' && a.lastRunAt ? 'Done' : 'Off'}
                    {a.action === 'announce' && a.value ? ` · “${a.value}”` : ''}
                  </div>
                </div>
                <button role="switch" aria-checked={a.enabled} aria-label={a.enabled ? 'Turn off' : 'Turn on'} className={a.enabled ? 'toggle on' : 'toggle'} onClick={() => window.watson.setAutomationEnabled(a.id, !a.enabled)} />
                <button className="row-icon" aria-label="Delete" title="Delete" onClick={() => window.watson.removeAutomation(a.id)}>
                  <Trash size={15} />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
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

const TITLES: Record<Tab, string> = { chat: 'Conversation', handoffs: 'AI agents', library: 'Library', files: 'Files', widgets: 'Widgets', automations: 'Automations', brain: 'Brain', modes: 'Modes' }

const NAV: Tab[] = ['chat', 'handoffs', 'library', 'files', 'widgets', 'automations', 'brain', 'modes']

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
  const [anim, setAnim] = useState<{ kind: 'emerge' | 'fold' | null; n: number }>({ kind: 'emerge', n: 0 })
  useEffect(
    () =>
      window.watson.onHomeShape((e) => {
        if (e.kind === 'attached') setAttached({ on: e.on, neck: e.neck, mode: e.mode })
        else setAnim((a) => ({ kind: e.kind, n: a.n + 1 }))
      }),
    [],
  )
  // The class comes off once the animation is over, so the next show can play it again.
  useEffect(() => {
    if (anim.kind !== 'emerge') return
    const t = setTimeout(() => setAnim((a) => (a.kind === 'emerge' ? { ...a, kind: null } : a)), 700)
    return () => clearTimeout(t)
  }, [anim])
  return { attached, anim }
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
  const [st, setSt] = useState<UIState | null>(null)
  useEffect(() => {
    void window.watson.getState().then(setSt)
    return window.watson.onState(setSt)
  }, [])
  const tabLive = useLive(st).item
  const tabNotch = st?.pillShape === 'notch'
  const tabRound = (st?.pillShape === 'circle' || tabNotch) && !tabLive
  const tabText = tabLive?.text ?? 'Watson'
  const tabW = tabNotch && tabRound ? 124 : tabRound ? 38 : pillWidth(tabText)
  const [h, setH] = useState<HistoryData>({ turns: [], jobs: [] })
  const [s, setS] = useState<UIState | null>(null)
  const [tab, setTab] = useState<Tab>('chat')
  const [query, setQuery] = useState('')
  const [text, setText] = useState('')
  const [focus, setFocus] = useState<HomeFocus | null>(null)
  const [clearing, setClearing] = useState(false)
  // A past conversation picked in the sidebar (its first turn's time), shown instead of the current one.
  const [viewing, setViewing] = useState<number | null>(null)
  const bottom = useRef<HTMLDivElement>(null)
  // Tab changes slide the way the sidebar goes (down the list = from the right), with a soft sweep of light.
  // Worked out once per tab change, during render, so a later re-render can't flip it back to 'next'.
  const prevTab = useRef(tab)
  const dir = useRef<'next' | 'prev'>('next')
  const sweepCount = useRef(0)
  if (prevTab.current !== tab) {
    dir.current = NAV.indexOf(tab) >= NAV.indexOf(prevTab.current) ? 'next' : 'prev'
    sweepCount.current += 1
    prevTab.current = tab
  }
  const tabDir = dir.current
  const sweeps = sweepCount.current

  useEffect(() => {
    void window.watson.getHistory().then(setH)
    void window.watson.getState().then(setS)
    // Opened for something ("add my Canvas widget to the dashboard"): show that tab.
    const show = (f: HomeFocus | null) => {
      if (!f) return
      setTab(f.tab)
      setFocus(f)
      setTimeout(() => setFocus((x) => (x === f ? null : x)), 4000)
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

  const turns = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? h.turns.filter((t) => `${t.you} ${t.watson} ${t.title ?? ''}`.toLowerCase().includes(q)) : h.turns
  }, [h.turns, query])
  const activeJobs = (s?.jobs ?? []).filter((j) => !['done', 'failed'].includes(j.status))
  const waiting = (s?.asks ?? []).filter((a) => a.state === 'open' || a.state === 'sending')

  useEffect(() => {
    // Scroll the chat itself (scrollIntoView would also scroll the window if anything let it).
    const area = bottom.current?.closest<HTMLElement>('.home-scroll')
    if (tab === 'chat' && area) area.scrollTop = area.scrollHeight
  }, [turns.length, tab, viewing])

  const send = () => {
    const t = text.trim()
    if (!t) return
    window.watson.ask(t)
    setText('')
    setTab('chat')
    setViewing(null)
  }

  const scheduled = (s?.automations.filter((a) => a.enabled).length ?? 0) + (s?.timers.length ?? 0)

  // Hand-off cards saved with a turn show the job as it is now, not as it was when asked.
  const live = (blocks: Block[]): Block[] =>
    blocks.map((b) => {
      if (b.type !== 'delegation') return b
      const now = (s?.jobs ?? []).find((j) => j.jobId === b.data.jobId) ?? h.jobs.find((j) => j.jobId === b.data.jobId)
      return now ? { type: 'delegation', data: now } : b
    })

  // The current conversation (after the last ✎); a search looks through everything.
  const breaks = h.breaks ?? []
  const lastBreak = breaks[breaks.length - 1] ?? 0
  const current = query ? turns : turns.filter((t) => t.at > lastBreak)
  const earlier = useMemo(() => (query ? [] : conversations(h.turns.filter((t) => t.at <= lastBreak), breaks)), [h.turns, breaks, lastBreak, query])
  const opened = viewing !== null ? earlier.find((c) => c.at === viewing) : undefined
  const groups = byDay(opened ? opened.turns : current)

  const renderTurn = (t: HistoryTurn) => (
                  <div key={t.id} className="turn">
                    {t.you && (
                      <div className="bubble you">
                        {t.you}
                        <span className="stamp">
                          {time(t.at)}
                          {t.mode === 'voice' ? ' · spoken' : ''}
                        </span>
                      </div>
                    )}
                    {t.watson && (
                      <div className={t.watson.startsWith('⚠︎') ? 'bubble watson err' : 'bubble watson'}>
                        <Markdown text={t.watson} />
                      </div>
                    )}
                    {t.blocks && t.blocks.length > 0 && (
                      <div className="turn-blocks">
                        {t.title && <div className="turn-title">{t.title}</div>}
                        <Blocks blocks={live(t.blocks)} />
                      </div>
                    )}
                  </div>
  )

  const startOver = () => {
    if (clearing) return
    setClearing(true)
    setViewing(null)
    setTimeout(() => {
      window.watson.newConversation()
      setClearing(false)
    }, 240)
  }

  return (
    <div
      className={`home${shape.anim.kind ? ` ${shape.anim.kind}` : ''}`}
      data-attached={shape.attached.on ? shape.attached.mode : undefined}
      style={{ '--neck': `${Math.max(24, shape.attached.neck)}px`, '--tab': `${tabW}px` } as React.CSSProperties}
    >
      {/* A notch's flared shoulders where it meets the screen's top edge. */}
      <span className="home-notch-flare left" aria-hidden />
      <span className="home-notch-flare right" aria-hidden />
      {/* The pill itself, as this window's tab: click to talk, like the pill. */}
      <button className={tabRound ? 'home-tab round' : 'home-tab'} onClick={() => window.watson.toggleListen()} aria-label="Talk to Watson" tabIndex={shape.attached.on ? 0 : -1}>
        <Orb phase="idle" size={tabRound ? 24 : 22} recording={st?.recording?.state === 'recording' ? 'on' : st?.recording?.state === 'paused' ? 'paused' : null} />
        {!tabRound && <span className="home-tab-text">{tabText}</span>}
      </button>
      <aside className="home-side">
        <div className="home-brand">
          <Orb phase={s?.phase ?? 'idle'} size={24} />
          <span>Watson</span>
        </div>
        <label className="home-search">
          <Search size={13} />
          <input placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} />
          {query && (
            <button aria-label="Clear search" onClick={() => setQuery('')}>
              <Close size={10} />
            </button>
          )}
        </label>
        <nav>
          {NAV.map((n) => (
            <button key={n} className={tab === n ? 'on' : ''} aria-current={tab === n ? 'page' : undefined} onClick={() => setTab(n)}>
              <TabIcon tab={n} />
              <span className="nav-label">{TITLES[n]}</span>
              {n === 'handoffs' && waiting.length > 0 && <span className="count attention">{waiting.length}</span>}
              {n === 'handoffs' && !waiting.length && activeJobs.length > 0 && <span className="count live">{activeJobs.length}</span>}
              {n === 'automations' && scheduled > 0 && <span className="count">{scheduled}</span>}
            </button>
          ))}
        </nav>
        {earlier.length > 0 && (
          <div className="side-convs">
            <div className="side-convs-head">Conversations</div>
            <button className={tab === 'chat' && viewing === null ? 'side-conv on' : 'side-conv'} onClick={() => { setTab('chat'); setViewing(null) }}>
              <span className="side-conv-title">Now</span>
            </button>
            {earlier.map((c) => (
              <button
                key={c.at}
                className={tab === 'chat' && viewing === c.at ? 'side-conv on' : 'side-conv'}
                title={c.title}
                onClick={() => {
                  setTab('chat')
                  setViewing(c.at)
                }}
              >
                <span className="side-conv-title">{c.title}</span>
                <span className="side-conv-day">{dayLabel(c.at)}</span>
              </button>
            ))}
          </div>
        )}
        <div className="home-side-foot">
          <button className="foot-btn" aria-label="Settings" title="Settings" onClick={() => window.watson.openSettings()}>
            <Gear size={15} />
          </button>
          <button
            className="foot-btn"
            aria-label="Clear history"
            title="Clear history"
            onClick={() => {
              if (confirm('Clear Watson’s history on this Mac? This can’t be undone.')) window.watson.clearHistory()
            }}
          >
            <Trash size={15} />
          </button>
        </div>
      </aside>

      <main className="home-main" data-tab={tab} data-dir={tabDir}>
        {sweeps > 0 && <div key={sweeps} className="tab-sweep" aria-hidden />}
        {s?.confirm && (
          <div className="needs-you">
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

        <header className="home-head">
          <TabIcon tab={tab} large />
          <div className="home-head-titles">
            <h2>{TITLES[tab]}</h2>
            {tab === 'chat' && (opened ? <div className="today-line">{dayLabel(opened.at)} · {opened.turns.length} {opened.turns.length === 1 ? 'request' : 'requests'}</div> : <TodayLine s={s} />)}
          </div>
          {tab === 'chat' && opened && (
            <button className="btn small" onClick={() => setViewing(null)}>
              Back to now
            </button>
          )}
          {tab === 'chat' && !opened && (
            <button className="icon-btn" aria-label="New conversation" title="New conversation" onClick={startOver}>
              <Pencil size={15} />
            </button>
          )}
        </header>

        {tab === 'modes' ? (
          <div key={tab} className="home-scroll">
            <ModesPage s={s} />
          </div>
        ) : tab === 'brain' ? (
          <div key={tab} className="home-scroll">
            <BrainPage />
          </div>
        ) : tab === 'automations' ? (
          <div key={tab} className="home-scroll">
            <Automations s={s} />
          </div>
        ) : tab === 'chat' ? (
          <div key={tab} className={clearing ? 'home-scroll chat clearing' : 'home-scroll chat'}>
            {groups.length === 0 &&
              !(s && s.phase !== 'idle') &&
              (query ? (
                <Empty icon={<Search size={20} />} tone="search" text="No matches" />
              ) : (
                <div className="home-empty new-conv">
                  <Orb phase="idle" size={48} />
                  <p>{earlier.length ? 'New conversation' : <><kbd>⌥</kbd> <kbd>Space</kbd></>}</p>
                </div>
              ))}
            {groups.map((g) => (
              <section key={g.day}>
                <div className="day">{g.day}</div>
                {g.turns.map(renderTurn)}
              </section>
            ))}
            {s && s.phase !== 'idle' && !opened && (
              <div className="turn">
                {s.transcript && <div className="bubble you pending">{s.transcript}</div>}
                <div className="bubble watson pending">{s.reply ? <Markdown text={s.reply} /> : <span className="shimmer">{s.phase === 'listening' ? 'Listening…' : 'Thinking…'}</span>}</div>
              </div>
            )}
            <div ref={bottom} />
          </div>
        ) : tab === 'library' ? (
          <div key={tab} className="home-scroll">
            <LibraryPage query={query} />
          </div>
        ) : tab === 'files' ? (
          <div key={tab} className="home-scroll">
            <FilesPage query={query} agents={s?.agents ?? []} />
          </div>
        ) : tab === 'widgets' ? (
          <div key={tab} className="home-scroll">
            <WatsonTilesSection query={query} version={h.turns.length} openGallery={Boolean(focus?.gallery)} />
            <MacWidgetsSection query={query} focusId={focus?.tab === 'widgets' ? focus.widget : undefined} h={h} s={s} />
          </div>
        ) : (
          <div key={tab} className="home-scroll">
            <AgentsPage h={h} s={s} query={query} />
          </div>
        )}

        <form
          className="home-ask"
          onSubmit={(e) => {
            e.preventDefault()
            send()
          }}
        >
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask Watson" spellCheck={false} />
          <button type="submit" className="send" disabled={!text.trim()} aria-label="Send">
            <ArrowUp size={15} />
          </button>
        </form>
      </main>
    </div>
  )
}
