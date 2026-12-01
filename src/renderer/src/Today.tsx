// The dashboard's first page: what's going on and what Watson did, at a glance. A greeting, what's live
// right now (AIs working, things waiting on you, timers), today's events on a time strip, what Watson did
// for you today, your first few widgets, and one suggestion from the Brain. Empty parts simply don't show.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Block, CalEvent, DashTile, DelegationData, HistoryData, Settings, UIState } from '@shared/types'
import { AgentMark, STATUS } from './widgets/Delegation'
import { TileBody } from './widgets/DashTile'
import { Orb } from './components/Orb'
import { Sparkle } from './components/Icons'

const hm = (ms: number) => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
const isToday = (ms: number, now = new Date()) => new Date(ms).toDateString() === now.toDateString()

function greeting(now: Date, s: Settings | null): string {
  const h = now.getHours()
  const part = h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
  const who = s?.address === 'name' && s.userName ? `, ${s.userName}` : s?.address === 'sir' ? ', sir' : s?.address === 'maam' ? ', ma’am' : ''
  return `${part}${who}`
}

/** Seconds left on a timer, as m:ss or h:mm:ss. */
function left(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

export function TodayPage({ s, h, onOpen }: { s: UIState | null; h: HistoryData; onOpen: (tab: 'chat' | 'handoffs' | 'widgets') => void }) {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [events, setEvents] = useState<CalEvent[] | null>(null)
  const [tiles, setTiles] = useState<DashTile[]>([])
  const [suggestion, setSuggestion] = useState<string | null>(null)
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const load = () => {
      void window.watson.dashPreview('calendar', { range: 'today' }).then((b: Block | null) => setEvents(b?.type === 'calendar' ? b.data.days.flatMap((d) => d.events) : []))
      // Only a layout the user already has: reading it first would set it up (from past answers) too early.
      void window.watson.getSettings().then((st) => {
        setSettings(st)
        if (st.dashboardWidgets?.length) void window.watson.dashboard().then((t) => setTiles(t.slice(0, 4)))
      })
      void window.watson.brain().then((v) => setSuggestion(v?.profile.suggestions.find((x) => !x.offered)?.text ?? v?.profile.suggestions[0]?.text ?? null))
    }
    load()
    const off = window.watson.onDashboard(load)
    window.addEventListener('focus', load)
    return () => {
      off()
      window.removeEventListener('focus', load)
    }
  }, [])
  // The clock moves only while something counts down (a timer), else once a minute.
  const counting = (s?.timers.length ?? 0) > 0
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), counting ? 1000 : 60_000)
    return () => clearInterval(t)
  }, [counting])

  const live = (s?.jobs ?? []).filter((j) => !['done', 'failed'].includes(j.status))
  const asks = (s?.asks ?? []).filter((a) => a.state === 'open' || a.state === 'sending')
  const timers = s?.timers ?? []
  const today = (events ?? []).filter((e) => !e.allDay)
  const upcoming = today.filter((e) => e.end > now.getTime())
  const done = useMemo(() => {
    const turns = h.turns.filter((t) => isToday(t.at, now) && t.you.trim()).map((t) => ({ at: t.at, what: t.title || t.you, agent: '' }))
    const jobs = h.jobs.filter((j) => isToday(j.at, now) && j.status === 'done').map((j) => ({ at: j.at, what: j.prompt, agent: j.agent }))
    return [...turns, ...jobs].sort((a, b) => b.at - a.at)
  }, [h, now])

  const sub = [now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }), upcoming.length ? `${upcoming.length} event${upcoming.length === 1 ? '' : 's'} ahead` : ''].filter(Boolean).join(' · ')

  return (
    <div className="today-page">
      <header className="today-hero">
        <Orb phase={s?.phase ?? 'idle'} size={44} area={s?.turnArea ?? undefined} />
        <div>
          <h1>{greeting(now, settings)}</h1>
          <p>{sub}</p>
        </div>
      </header>

      {(live.length > 0 || asks.length > 0 || timers.length > 0) && (
        <section className="today-now" aria-label="Now">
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
          {timers.map((t) => (
            <div key={t.id} className="now-card timer">
              <span className="now-ring" style={{ '--p': t.kind === 'timer' ? Math.min(1, Math.max(0, 1 - (t.endsAt - now.getTime()) / (t.durationSec * 1000))) : 0 } as React.CSSProperties} aria-hidden />
              <span className="now-text">
                <b>{t.label ? `${t.label[0].toUpperCase()}${t.label.slice(1)}` : t.kind === 'alarm' ? 'Alarm' : 'Timer'}</b>
                <span>{t.kind === 'alarm' ? hm(t.endsAt) : left(t.endsAt - now.getTime())}</span>
              </span>
            </div>
          ))}
        </section>
      )}

      {today.length > 0 && <TimeStrip events={today} now={now} />}

      <Insights h={h} now={now} plan={settings?.modelSource === 'plan'} />

      <div className="today-grid">
        {done.length > 0 && (
          <section className="today-card done">
            <header>
              <h3>Done for you</h3>
              <span className="today-count">{done.length}</span>
            </header>
            <ul>
              {done.slice(0, 6).map((d, i) => (
                <li key={`${d.at}-${i}`}>
                  <time>{hm(d.at)}</time>
                  {d.agent && <AgentMark name={d.agent} size={14} />}
                  <span>{d.what}</span>
                </li>
              ))}
            </ul>
            {done.length > 6 && (
              <button className="today-more" onClick={() => onOpen('chat')}>
                {done.length - 6} more
              </button>
            )}
          </section>
        )}
        {tiles.length > 0 && (
          <section className="today-card tiles" aria-label="Widgets">
            {tiles.map((t) => (
              <button key={t.widget.id} className="today-tile" data-type={t.widget.kind} onClick={() => (t.widget.kind === 'web' ? window.watson.openWebClip(t.widget.id) : window.watson.openKind(t.widget.kind))}>
                <TileBody kind={t.widget.kind} b={t.block} size="small" k={0.82} onSignIn={() => window.watson.openWebClip(t.widget.id)} />
              </button>
            ))}
          </section>
        )}
      </div>

      {suggestion && (
        <button className="today-suggest" onClick={() => window.watson.ask(suggestion.replace(/[?.]$/, '').replace(/^.*?:\s*/, ''))}>
          <Sparkle size={13} />
          <span>{suggestion}</span>
        </button>
      )}
    </div>
  )
}

/** Today's events on a line from the first to the last hour, with "now" marked. */
function TimeStrip({ events, now }: { events: CalEvent[]; now: Date }) {
  const day0 = new Date(now)
  day0.setHours(0, 0, 0, 0)
  const startH = Math.max(0, Math.min(now.getHours(), ...events.map((e) => new Date(e.start).getHours())) - 1)
  const endH = Math.min(24, Math.max(now.getHours() + 2, ...events.map((e) => Math.ceil((e.end - day0.getTime()) / 3_600_000))) + 1)
  const span = (endH - startH) * 3_600_000
  const x = (ms: number) => Math.min(100, Math.max(0, ((ms - day0.getTime() - startH * 3_600_000) / span) * 100))
  const hours = Array.from({ length: endH - startH + 1 }, (_, i) => startH + i).filter((_, i, a) => a.length <= 10 || i % 2 === 0)
  // Each event is at least wide enough for its title; ones that would overlap go on a second line.
  const lanes: number[] = []
  const placed = [...events]
    .sort((a, b) => a.start - b.start)
    .map((e) => {
      const l = x(e.start)
      const width = Math.min(Math.max(x(e.end) - l, 11), 100 - l)
      let lane = lanes.findIndex((end) => end <= l)
      if (lane < 0 || lane > 1) lane = lanes.length < 2 ? lanes.length : lanes.indexOf(Math.min(...lanes))
      lanes[lane] = l + width + 0.6
      return { e, left: l, width, lane }
    })
  const rows = Math.max(1, lanes.length)
  return (
    <section className="today-strip" aria-label="Today's events">
      <div className="strip-track" style={{ height: rows * 42 + 24, '--strip-h': `${rows * 42 + 6}px` } as React.CSSProperties}>
        {hours.map((hh) => (
          <span key={hh} className="strip-hour" style={{ left: `${x(day0.getTime() + hh * 3_600_000)}%` }}>
            {hh === 0 || hh === 24 ? '12a' : hh === 12 ? '12p' : hh > 12 ? `${hh - 12}p` : `${hh}a`}
          </span>
        ))}
        {placed.map(({ e, left: l, width: w, lane }, i) => (
          <div
            key={`${e.start}-${i}`}
            className={`strip-event${e.end < now.getTime() ? ' past' : ''}`}
            style={{ left: `${l}%`, width: `${w}%`, top: lane * 42 + 2, animationDelay: `${i * 0.04}s`, '--c': e.color || 'rgb(var(--accent-rgb))' } as React.CSSProperties}
            title={`${e.title} · ${hm(e.start)}`}
          >
            <b>{e.title}</b>
            <span>{hm(e.start)}</span>
          </div>
        ))}
        <i className="strip-now" style={{ left: `${x(now.getTime())}%` }} aria-hidden />
      </div>
    </section>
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
function Insights({ h, now, plan }: { h: HistoryData; now: Date; plan: boolean }) {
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
  if (!requests && !jobs.length) return null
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
