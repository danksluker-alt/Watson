// The Watson window: everything in one place. Your recent requests as a simple chat, every
// hand-off to your other AIs with its full answer, and anything waiting for your OK on top.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { AutomationItem, Block, CompareData, DelegationData, HistoryData, HistoryTurn, HomeFocus, UIState } from '@shared/types'
import { describeSchedule } from '@shared/schedule'
import { ArrowUp, Bolt, Bubble, Check, Chevron, Clock, Close, Gear, Grid, Mic, Moon, Pencil, Power, Search, Sparkle, Speaker, Trash, Warning } from './components/Icons'
import { MacWidgetsSection } from './MacWidgets'
import { WatsonTilesSection } from './WatsonTiles'
import { RoutinesSection } from './Routines'
import { Markdown } from './components/Markdown'
import { Orb } from './components/Orb'
import { Blocks } from './widgets/Blocks'
import { CompareCard } from './widgets/Compare'
import { AgentMark } from './widgets/Delegation'
import { BrainGlyph, BrainPage } from './BrainPage'
import { ModesPage } from './Modes'
import { Folder, Play } from './components/Icons'
import { FilesPage } from './Files'
import { AgentAskCard } from './widgets/AgentAsk'
import { FileChip } from './components/FileChip'

type Tab = 'chat' | 'handoffs' | 'files' | 'widgets' | 'automations' | 'brain' | 'modes'
type Job = DelegationData & { at: number }
type Entry = { kind: 'job'; job: Job } | { kind: 'group'; key: string; jobs: Job[]; compare?: CompareData; at: number }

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

const TITLES: Record<Tab, string> = { chat: 'Conversation', handoffs: 'AI agents', files: 'Files', widgets: 'Widgets', automations: 'Automations', brain: 'Brain', modes: 'Modes' }

const NAV: { tab: Tab; icon: React.ReactNode }[] = [
  { tab: 'chat', icon: <Bubble size={13} /> },
  { tab: 'handoffs', icon: <Sparkle size={12} /> },
  { tab: 'files', icon: <Folder size={13} /> },
  { tab: 'widgets', icon: <Grid size={12} /> },
  { tab: 'automations', icon: <Bolt size={13} /> },
  { tab: 'brain', icon: <BrainGlyph size={13} /> },
  { tab: 'modes', icon: <Play size={12} /> },
]

const STATUS: Record<string, string> = {
  confirming: 'Waiting for your OK',
  choosing: 'Waiting for a chat pick',
  sending: 'Sending',
  waiting: 'Working',
  reading: 'Reading the answer',
  done: 'Answered',
  failed: 'Didn’t go through',
}

export function HomePage() {
  const [h, setH] = useState<HistoryData>({ turns: [], jobs: [] })
  const [s, setS] = useState<UIState | null>(null)
  const [tab, setTab] = useState<Tab>('chat')
  const [query, setQuery] = useState('')
  const [text, setText] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [focus, setFocus] = useState<HomeFocus | null>(null)
  const [clearing, setClearing] = useState(false)
  const [showEarlier, setShowEarlier] = useState(false)
  const bottom = useRef<HTMLDivElement>(null)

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
  const jobs = useMemo(() => [...h.jobs].reverse().filter((j) => !query || `${j.agent} ${j.prompt} ${j.summary ?? ''}`.toLowerCase().includes(query.toLowerCase())), [h.jobs, query])
  const activeJobs = (s?.jobs ?? []).filter((j) => !['done', 'failed'].includes(j.status))
  const waiting = (s?.asks ?? []).filter((a) => a.state === 'open' || a.state === 'sending')
  // Questions asked to several AIs at once show as one comparison.
  const entries = useMemo(() => {
    const out: Entry[] = []
    const seen = new Set<string>()
    for (const j of jobs) {
      if (!j.groupId) {
        out.push({ kind: 'job', job: j })
        continue
      }
      if (seen.has(j.groupId)) continue
      seen.add(j.groupId)
      const members = h.jobs.filter((x) => x.groupId === j.groupId)
      out.push({ kind: 'group', key: j.groupId, jobs: members, compare: h.compares?.find((c) => c.groupId === j.groupId), at: j.at })
    }
    return out
  }, [jobs, h.jobs, h.compares])

  useEffect(() => {
    if (tab === 'chat') bottom.current?.scrollIntoView({ block: 'end' })
  }, [turns.length, tab])

  const send = () => {
    const t = text.trim()
    if (!t) return
    window.watson.ask(t)
    setText('')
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

  // The current conversation (after the last ✎); a search looks through everything.
  const breaks = h.breaks ?? []
  const lastBreak = breaks[breaks.length - 1] ?? 0
  const current = query ? turns : turns.filter((t) => t.at > lastBreak)
  const earlier = useMemo(() => (query ? [] : conversations(h.turns.filter((t) => t.at <= lastBreak), breaks)), [h.turns, breaks, lastBreak, query])
  const groups = byDay(current)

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
    setShowEarlier(false)
    setTimeout(() => {
      window.watson.newConversation()
      setClearing(false)
    }, 240)
  }

  return (
    <div className="home">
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
            <button key={n.tab} className={tab === n.tab ? 'on' : ''} onClick={() => setTab(n.tab)}>
              <span className={`nav-icon ${n.tab}`}>{n.icon}</span>
              <span className="nav-label">{TITLES[n.tab]}</span>
              {n.tab === 'handoffs' && waiting.length > 0 && <span className="count attention">{waiting.length}</span>}
              {n.tab === 'handoffs' && !waiting.length && activeJobs.length > 0 && <span className="count live">{activeJobs.length}</span>}
              {n.tab === 'automations' && scheduled > 0 && <span className="count">{scheduled}</span>}
            </button>
          ))}
        </nav>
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

      <main className="home-main">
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
          <h2>{TITLES[tab]}</h2>
          {tab === 'chat' && (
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
            {earlier.length > 0 && (
              <div className="earlier">
                <button className={showEarlier ? 'earlier-btn open' : 'earlier-btn'} onClick={() => setShowEarlier(!showEarlier)}>
                  <Chevron size={10} open={showEarlier} /> Earlier conversations <span>{earlier.length}</span>
                </button>
                {showEarlier &&
                  earlier.map((c) => (
                    <section key={c.at} className="earlier-conv">
                      <div className="earlier-title">
                        <span>{c.title}</span>
                        <small>{dayLabel(c.at)}</small>
                      </div>
                      {c.turns.map(renderTurn)}
                    </section>
                  ))}
              </div>
            )}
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
            {s && s.phase !== 'idle' && (
              <div className="turn">
                {s.transcript && <div className="bubble you pending">{s.transcript}</div>}
                <div className="bubble watson pending">{s.reply ? <Markdown text={s.reply} /> : <span className="shimmer">{s.phase === 'listening' ? 'Listening…' : 'Thinking…'}</span>}</div>
              </div>
            )}
            <div ref={bottom} />
          </div>
        ) : tab === 'files' ? (
          <div key={tab} className="home-scroll">
            <FilesPage query={query} agents={s?.agents ?? []} />
          </div>
        ) : tab === 'widgets' ? (
          <div key={tab} className="home-scroll">
            <WatsonTilesSection query={query} version={h.turns.length} />
            <MacWidgetsSection query={query} focusId={focus?.tab === 'widgets' ? focus.widget : undefined} h={h} s={s} />
          </div>
        ) : (
          <div key={tab} className="home-scroll">
            {waiting.length > 0 && (
              <section className="waiting-on-you">
                <h3 className="waiting-title">Waiting on you</h3>
                {waiting.map((a) => (
                  <AgentAskCard key={a.id} data={a} />
                ))}
              </section>
            )}
            {jobs.length === 0 && !waiting.length && (query ? <Empty icon={<Search size={20} />} tone="search" text="No matches" /> : <Empty icon={<Sparkle size={20} />} tone="handoffs" text="No hand-offs yet" />)}
            {entries.map((e) => {
              if (e.kind === 'group') {
                const live = e.jobs.some((j) => !['done', 'failed'].includes(j.status))
                const names = e.jobs.map((j) => j.agent).join(' · ')
                return (
                  <div key={e.key} className="job-card group">
                    <div className="job-head">
                      <div className="group-marks">
                        {e.jobs.map((j) => (
                          <AgentMark key={j.jobId} name={j.agent} small />
                        ))}
                      </div>
                      <div className="job-main">
                        <div className="job-agent">
                          {names}
                          <span className={`job-status ${live ? 'waiting' : 'done'}`}>
                            {live ? <span className="spinner" /> : <Check size={11} />}
                            {live ? `${e.jobs.filter((j) => j.status === 'done' || j.status === 'reading').length} of ${e.jobs.length} answered` : 'Compared'}
                          </span>
                          <span className="stamp">
                            {dayLabel(e.at)} · {time(e.at)}
                          </span>
                        </div>
                        <div className="job-prompt">“{e.jobs[0]?.prompt}”</div>
                      </div>
                    </div>
                    <CompareCard
                      verdict
                      data={e.compare ? { ...e.compare, jobs: e.jobs } : { groupId: e.key, prompt: e.jobs[0]?.prompt ?? '', jobs: e.jobs }}
                      answers={Object.fromEntries(e.jobs.map((j) => [j.jobId, j.reply]))}
                    />
                  </div>
                )
              }
              const j = e.job
              const key = `${j.jobId}-${j.at}`
              const live = !['done', 'failed'].includes(j.status)
              return (
                <div key={key} className={`job-card ${j.status}`}>
                  <div className="job-head" onClick={() => setOpen(open === key ? null : key)}>
                    <AgentMark name={j.agent} />
                    <div className="job-main">
                      <div className="job-agent">
                        {j.agent}
                        <span className={`job-status ${j.status}`}>
                          {live ? <span className="spinner" /> : j.status === 'done' ? <Check size={11} /> : <Warning size={11} />}
                          {STATUS[j.status] ?? j.status}
                        </span>
                        <span className="stamp">
                          {dayLabel(j.at)} · {time(j.at)}
                        </span>
                      </div>
                      <div className="job-prompt">
                        “{j.prompt}”{j.attachedFrom && <span className="delegation-attached"> + {j.attachedFrom}’s answer</span>}{j.context && <span className="delegation-context" title={j.context}> + context</span>}
                      </div>
                      {j.summary && <div className="job-summary">{j.summary}</div>}
                      {j.error && <div className="job-error">{j.error}</div>}
                    </div>
                  </div>
                  {open === key && j.reply && (
                    <div className="job-reply">
                      <Markdown text={j.reply} />
                    </div>
                  )}
                  {j.reply && (
                    <button className="link job-toggle" onClick={() => setOpen(open === key ? null : key)}>
                      {open === key ? 'Hide the full answer' : 'Show the full answer'}
                    </button>
                  )}
                </div>
              )
            })}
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
