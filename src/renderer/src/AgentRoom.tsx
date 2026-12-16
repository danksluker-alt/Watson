import type { AgentLink } from '@shared/connections'
import { AgentLinksBadge, useConnections } from './Connections'
import { createPortal } from 'react-dom'
// The agents room at the top of the dashboard's AI agents tab: a desk per AI with a little worker that
// grabs Watson's requests and works on them, and finds something to do when there's nothing (a nap, a
// game, a book, a coffee, your music). Click a desk to look at its computer: the AI's chats (the ones
// Watson used, and the ones its app lists), each request as a conversation, Watson's short take,
// estimated tokens, and one box to message it in the chat you're looking at or a new one.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { chatGroups, deskJobs, desks, drivingFrom, formatTokens, jobTokens, lookOf, type CodingWork, type Desk, type RoomJob } from '@shared/agentRoom'
import type { HistoryData, UIState } from '@shared/types'
import { AgentMark } from './components/AgentMark'
import { Markdown } from './components/Markdown'
import { FileChip } from './components/FileChip'
import { Worker } from './components/Worker'
import { ArrowOut, Close } from './components/Icons'
import { Buddy } from './components/Buddy'
import { partnerAtDesk } from '@shared/deskSite'
import type { PartnerDoorState } from '@shared/types'
import { Pie, PieLegend, RoleBadge, SourcesBar } from './components/RolePie'
import type { AgentRole } from '@shared/agentRole'
import { AgentAskCard } from './widgets/AgentAsk'
import { STATUS } from './widgets/Delegation'
import { TeamSheet } from './TeamSheet'
import { visibleDesks } from '@shared/team'

const LIVE_POSES = new Set(['grab', 'thinking', 'typing', 'handing', 'asking', 'waitingOnYou'])
const LOGO_ON_SCREEN = new Set(['hello', 'coffee', 'reading'])
const time = (ms?: number) =>
  ms
    ? new Date(ms).toLocaleTimeString([], {
        hour: 'numeric',
        minute: '2-digit',
      })
    : ''
const isLive = (s: string) => !['done', 'failed'].includes(s)
type Agent = UIState['handTo'][number]

function ago(ms: number | undefined, now: number): string {
  if (!ms) return ''
  const m = Math.round((now - ms) / 60_000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  return h < 24 ? `${h} h ago` : new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric' })
}

/** Re-render every 2 s while something happens, else once a minute (activities change every 15 min). */
function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), active ? 2000 : 60_000)
    return () => clearInterval(t)
  }, [active])
  return now
}

/**
 * The room is awake while you're looking: the dashboard focused and the mouse or keys used in the last
 * 90 s. Asleep, idle workers hold still (working ones never stop), so an open dashboard costs nothing.
 */
function useAwake() {
  const [awake, setAwake] = useState(() => document.hasFocus() && !document.hidden)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const poke = () => {
      clearTimeout(timer)
      const on = document.hasFocus() && !document.hidden
      setAwake(on)
      if (on) timer = setTimeout(() => setAwake(false), 90_000)
    }
    let last = 0
    const move = () => {
      const t = performance.now()
      if (t - last > 1000) {
        last = t
        poke()
      }
    }
    const sleep = () => {
      clearTimeout(timer)
      setAwake(false)
    }
    poke()
    window.addEventListener('focus', poke)
    window.addEventListener('blur', sleep)
    document.addEventListener('visibilitychange', poke)
    window.addEventListener('pointermove', move)
    window.addEventListener('keydown', poke)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('focus', poke)
      window.removeEventListener('blur', sleep)
      document.removeEventListener('visibilitychange', poke)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('keydown', poke)
    }
  }, [])
  return awake
}

function minutes(ms: number): string {
  const m = Math.max(1, Math.round(ms / 60_000))
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ''}`.trim()
}

/** A coding session's state in a few words: "Working · 4 min" or "Done 12 min ago". */
function codingState(c: CodingWork, now: number): string {
  return c.working ? `Working${c.startedAt ? ` · ${minutes(now - c.startedAt)}` : ''}` : `Done ${ago(c.lastAt, now)}`
}

/** A personal agent's buddy, sitting at its AI's desk (and its talk key). */
type Mine = PartnerDoorState

function DeskCard({ d, now, onOpen, onDetails, links, flash, role, mine }: { d: Desk; now: number; onOpen: () => void; onDetails: () => void; links?: AgentLink[]; flash?: boolean; role?: AgentRole; mine?: Mine }) {
  const live = LIVE_POSES.has(d.pose)
  const total = d.tokens.sent + d.tokens.received
  const code = d.fromCoding ? d.coding?.[0] : undefined
  const step = code?.working ? code.steps?.at(-1)?.text : undefined
  const status = code
    ? `${code.name} · ${code.project} · ${codingState(code, now)}`
    : !d.enabled && !d.coding?.length
      ? 'Turned off'
      : d.job && (live || d.pose === 'cheer' || d.pose === 'stuck')
        ? (STATUS[d.job.status] ?? d.job.status)
        : d.job
          ? ago(d.job.endedAt ?? d.job.at, now).replace(/^./, (c) => c.toUpperCase())
          : d.coding?.length
            ? `${d.coding[0].name} · ${codingState(d.coding[0], now)}`
            : 'Ready'
  return (
    <button
      className={`desk pose-${d.pose}${d.activity ? ` act-${d.activity}` : ''}${live ? ' live' : ''}${d.enabled || d.coding?.length ? '' : ' off'}${flash ? ' flash' : ''}`}
      onClick={onOpen}
      aria-label={`${d.name}: ${status}. Open its computer`}
      data-agent={d.id}
    >
      <div className="desk-scene">
        {d.say && (
          <span className={`desk-bubble${d.pose === 'idle' ? ' quiet' : ''}`}>
            <span>{d.say}</span>
          </span>
        )}
        <Worker pose={d.pose} activity={d.activity} look={lookOf(d.id, d.name)} live={live} now={now} done={d.today} />
        {mine?.look && (
          <span className="desk-buddy" title={`${mine.name}, your personal agent${mine.key ? ` · ${mine.key} to talk` : ''}`}>
            <Buddy look={mine.look} size={54} agent={mine.id} />
            <i className="desk-buddy-shadow" aria-hidden />
          </span>
        )}
        {d.pose === 'cheer' && <span className="desk-screen-mark done">✓</span>}
        {d.pose === 'idle' && d.activity && LOGO_ON_SCREEN.has(d.activity) && (
          <span className="desk-screen-mark">
            <AgentMark name={d.name} size={18} />
          </span>
        )}
        {/* Watson's own view of this AI (its chats, requests and answers): a small corner button; the desk itself opens
            the real app or site. */}
        <span
          className="desk-more"
          role="button"
          tabIndex={0}
          title={`What Watson did with ${d.name}`}
          aria-label={`What Watson did with ${d.name}`}
          onClick={(e) => {
            e.stopPropagation()
            onDetails()
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return
            e.preventDefault()
            e.stopPropagation()
            onDetails()
          }}
        >
          <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
            <rect x="2" y="3" width="12" height="8" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
            <path d="M6 13.5h4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
        </span>
      </div>
      <div className="desk-plate">
        {/* What it is to you, as a little tag on its desk: hover for the pie. */}
        {role && (
          <span className="desk-role" onClick={(e) => e.stopPropagation()}>
            <RoleBadge p={role} name={d.name} mini />
          </span>
        )}
        <AgentMark name={d.name} small />
        <div className="desk-text">
          <span className="desk-name">
            {d.name}
            {mine?.key && (
              <kbd className="pa-key desk-key" title={`Press ${mine.key} anywhere to talk to ${mine.name}`}>
                {mine.key}
              </kbd>
            )}
          </span>
          <span className="desk-status" title={status}>
            {step ? <span className="desk-step">{step}</span> : status}
          </span>
        </div>
        {links && <AgentLinksBadge links={links} agent={d.name} />}
        {d.today > 0 && (
          <span className="desk-count" title={`${d.today} today · about ${total} tokens (estimated from the text)`} aria-label={`${d.today} today`}>
            {d.today}
          </span>
        )}
        <span className="desk-open" aria-hidden>
          Open
        </span>
      </div>
    </button>
  )
}

/** Where the box sends: everything (= the same chat as last time), a new chat, or one chat by name. */
type Pick = { kind: 'overview' } | { kind: 'all' } | { kind: 'new' } | { kind: 'chat'; title: string } | { kind: 'coding'; id: string }

/**
 * Your own coding session, watched live from its log (Watson never types into it): what you asked, what it's doing
 * step by step, and the last thing it wrote, like a little terminal tab.
 */
function CodingTab({ c, name, now }: { c: CodingWork; name: string; now: number }) {
  const steps = c.steps ?? []
  return (
    <div className={`ag-code${c.working ? ' working' : ''}`}>
      <div className="ag-code-head">
        <span className="ag-code-dot" aria-hidden />
        <b>{c.name}</b>
        <span className="ag-code-project">{c.project}</span>
        <span className="ag-code-meta">
          {codingState(c, now)}
          {c.tokens > 0 ? ` · ${formatTokens(c.tokens)} tokens` : ''}
          {c.model ? ` · ${c.model.replace(/^claude-/, '').replace(/-\d{8}$/, '')}` : ''}
        </span>
      </div>
      {c.task && (
        <div className="ag-msg you">
          <div className="ag-bubble">{c.task}</div>
          <div className="ag-msg-meta">{c.startedAt ? `You asked at ${time(c.startedAt)}` : 'Your request'}</div>
        </div>
      )}
      <ol className="ag-code-feed" aria-label="What it did">
        {steps.map((x, i) => (
          <li key={`${x.at}-${i}`} className={i === steps.length - 1 && c.working ? 'now' : ''}>
            <span className="ag-code-t">{time(x.at)}</span>
            <span className="ag-code-x">{x.text}</span>
          </li>
        ))}
        {!steps.length && <li className="ag-code-none">{c.working ? 'Getting started…' : 'No steps logged for this request.'}</li>}
      </ol>
      {c.said && (
        <div className="ag-msg ai">
          <AgentMark name={name} size={22} />
          <div className="ag-ai-body">
            <div className={`ag-answer${c.working ? ' live' : ''}`}>
              {c.said}
              {c.working && <span className="ag-caret" />}
            </div>
            <div className="ag-msg-meta">{c.working ? 'Latest words' : 'Last words'}</div>
          </div>
        </div>
      )}
    </div>
  )
}

/** One request and its answer, as a conversation: your words, the AI's answer, Watson's take. */
function Exchange({ j, name }: { j: RoomJob; name: string }) {
  const live = isLive(j.status)
  const long = (j.reply?.length ?? 0) > 900
  const [all, setAll] = useState(!long)
  const t = jobTokens(j)
  return (
    <div className={`ag-x ${j.status}`}>
      <div className="ag-msg you">
        <div className="ag-bubble">{j.prompt}</div>
        <div className="ag-msg-meta">
          {time(j.at ?? j.startedAt)} · Watson sent ≈{formatTokens(t.sent)} tokens
          {j.attachedFrom ? ` · + ${j.attachedFrom}’s answer` : ''}
          {j.screenshot ? ` · + screenshot of ${j.screenshot.of}` : ''}
          {j.context ? ' · + context about you' : ''}
        </div>
        {j.files && j.files.length > 0 && (
          <div className="file-chips">
            {j.files.map((f) => (
              <FileChip key={f.path} name={f.name} kind={f.kind} size={f.size} state={f.attached === true ? 'ok' : f.attached === false ? 'failed' : undefined} />
            ))}
          </div>
        )}
      </div>
      <div className="ag-msg ai">
        <AgentMark name={name} size={22} />
        <div className="ag-ai-body">
          {j.reply ? (
            <div className={`ag-answer${all ? '' : ' clipped'}${live ? ' live' : ''}`}>
              <Markdown text={j.reply} />
              {live && <span className="ag-caret" />}
            </div>
          ) : (
            <div className="ag-answer empty">
              {live ? (j.status === 'confirming' ? 'Waiting for your OK before Watson types it' : j.status === 'choosing' ? 'Waiting for you to pick a chat' : `${name} is on it…`) : j.error ? '' : 'No answer was read.'}
            </div>
          )}
          {!all && (
            <button className="ag-more" onClick={() => setAll(true)}>
              Show the whole answer
            </button>
          )}
          {j.error && <div className="job-error">{j.error}</div>}
          <div className="ag-msg-meta">
            {STATUS[j.status] ?? j.status}
            {j.via ? ` · through ${j.via}, in the background` : ''}
            {t.received ? ` · ≈${formatTokens(t.received)} tokens` : ''}
          </div>
          {j.summary && (
            <div className="ag-take">
              <b>Watson’s take</b> {j.summary}
            </div>
          )}
          {!live && j.reply && (
            <button
              className="ag-more ag-skill-from"
              title="Save how you asked for this as a skill, to use again with any AI"
              onClick={() => window.watson.skillFrom(j.prompt, name)}
            >
              Make it a skill
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

/**
 * The computer's first page: what this AI has done for you (today, this week, roughly how much text), what you use it
 * for (the pie), its recent chats and your coding sessions here. Each row opens that chat.
 */
function Overview({
  d,
  role,
  list,
  tokens,
  now,
  coding,
  chats,
  onChat,
  onCoding,
  onAll,
}: {
  d: Desk
  role?: AgentRole
  list: RoomJob[]
  tokens: number
  now: number
  coding: CodingWork[]
  chats: string[]
  onChat: (title: string) => void
  onCoding: (id: string) => void
  onAll: () => void
}) {
  const week = list.filter((j) => (j.at ?? 0) > now - 7 * 86_400_000).length
  const recent = [...new Set(chats)].slice(0, 6)
  return (
    <div className="ag-overview">
      <div className="ag-stats">
        <button className="ag-stat" onClick={onAll} title="Everything Watson asked it">
          <b>{d.today}</b>
          <span>today through Watson</span>
        </button>
        <button className="ag-stat" onClick={onAll} title="Everything Watson asked it">
          <b>{week}</b>
          <span>this week</span>
        </button>
        <div className="ag-stat" title="Your own coding sessions here today (from their logs)">
          <b>{coding.length}</b>
          <span>coding sessions</span>
        </div>
        <div className="ag-stat" title="Estimated from the text (the apps don't show their own counts)">
          <b>≈{formatTokens(tokens)}</b>
          <span>tokens today</span>
        </div>
      </div>
      <div className="ag-ov-cols">
        <section className="ag-ov-card">
          <h4 className="ag-h">What you use it for</h4>
          {role ? (
            <>
              <div className="ag-ov-pie">
                <Pie p={role} size={112} />
                <PieLegend p={role} />
              </div>
              {role.sources && (
                <>
                  <h4 className="ag-h ag-h-src">Where it comes from · last 30 days</h4>
                  <SourcesBar src={role.sources} />
                </>
              )}
            </>
          ) : (
            <p className="ag-empty">After a few requests, this shows what you use {d.name} for.</p>
          )}
        </section>
        <section className="ag-ov-card">
          <h4 className="ag-h">Recent chats</h4>
          {coding.slice(0, 2).map((c) => (
            <button key={c.id} className="ag-ov-row code" onClick={() => onCoding(c.id)}>
              <span className="ag-ov-dot" data-live={c.working ? '' : undefined} />
              <span className="ag-ov-text">
                {c.name} · {c.project}
              </span>
              <span className="ag-ov-meta">{c.working ? 'working' : 'today'}</span>
            </button>
          ))}
          {recent.map((t) => (
            <button key={t} className="ag-ov-row" onClick={() => onChat(t)}>
              <span className="ag-ov-dot" />
              <span className="ag-ov-text">{t}</span>
            </button>
          ))}
          {!recent.length && !coding.length && <p className="ag-empty">No chats seen yet. They show here once Watson reads its sidebar.</p>}
        </section>
      </div>
    </div>
  )
}

type DeskPage = {
  loading: boolean
  failed?: boolean
  canBack?: boolean
  shown: boolean
}

/**
 * The AI's real website on the computer's screen. The page here is only its frame and what shows while it loads; the
 * site itself is a native view laid exactly over `.ag-site` by the main process (src/main/deskSites.ts).
 */
function SiteScreen({ desk, name, host, page, closing }: { desk: string; name: string; host: string; page: DeskPage; closing: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let placed = false
    const rect = () => {
      const r = el.getBoundingClientRect()
      return { x: r.left, y: r.top, width: r.width, height: r.height }
    }
    // After the computer has risen into place (its animation moves the screen until then).
    const t = setTimeout(() => {
      placed = true
      window.watson.deskShow(desk, rect())
    }, 380)
    const again = () => placed && window.watson.deskPlace(rect())
    const ro = new ResizeObserver(again)
    ro.observe(el)
    window.addEventListener('resize', again)
    return () => {
      clearTimeout(t)
      ro.disconnect()
      window.removeEventListener('resize', again)
      window.watson.deskHide()
    }
  }, [desk])
  // Folding away: the page goes first (a native view can't fade with the computer).
  useEffect(() => {
    if (closing) window.watson.deskHide()
  }, [closing])
  return (
    <div className={`ag-site${page.shown ? ' shown' : ''}`} ref={ref} data-host={host}>
      <div className="ag-site-wait" aria-live="polite">
        {page.failed ? (
          <>
            <span className="ag-site-mark off">
              <AgentMark name={name} size={30} />
            </span>
            <p>
              <b>{host}</b> didn’t load
            </p>
            <button className="btn small" onClick={() => window.watson.deskReload()}>
              Try again
            </button>
          </>
        ) : (
          <>
            <span className="ag-site-mark">
              <AgentMark name={name} size={30} />
            </span>
            <p>Opening {host}…</p>
            <span className="ag-site-progress" aria-hidden>
              <i />
            </span>
          </>
        )}
      </div>
    </div>
  )
}

type Frame = { image: string; width: number; height: number; title: string }
type FrameError = 'closed' | 'hidden' | 'permission' | 'other'

/**
 * A Mac app (Grok Bot, the Claude app…) on the computer's screen: a live picture of its own window, about once a second
 * while you look (slower when Watson isn't in front, none while the page is hidden). A click brings the real app forward.
 * The picture is shown only here: never kept, logged or sent anywhere.
 */
function AppScreen({ desk, name, closing, onTitle }: { desk: string; name: string; closing: boolean; onTitle: (t: string) => void }) {
  const [frame, setFrame] = useState<Frame | null>(null)
  const [err, setErr] = useState<FrameError | null>(null)
  const [launched, setLaunched] = useState(false)
  useEffect(() => {
    if (closing) return
    let live = true
    let t: ReturnType<typeof setTimeout> | undefined
    const tick = async () => {
      const r = await window.watson.deskFrame(desk).catch(() => ({ error: 'other' as const }))
      if (!live) return
      if ('image' in r && r.image) {
        setFrame({ image: r.image, width: r.width ?? 0, height: r.height ?? 0, title: r.title ?? '' })
        setErr(null)
        onTitle(r.title ?? '')
      } else if ('error' in r && r.error) setErr(r.error)
      t = setTimeout(tick, document.hidden ? 4000 : document.hasFocus() ? 900 : 2500)
    }
    void tick()
    return () => {
      live = false
      if (t) clearTimeout(t)
    }
  }, [desk, closing, onTitle])
  const open = () => window.watson.openAgent(desk)
  const card =
    err === 'closed'
      ? { line: `${name} isn’t open`, act: launched ? null : { label: `Open ${name}`, run: () => (setLaunched(true), window.watson.deskLaunch(desk)) } }
      : err === 'hidden'
        ? { line: `${name}’s window is out of sight`, act: { label: 'Show it', run: open } }
        : err === 'permission'
          ? { line: `To show ${name} here, Watson needs Screen Recording`, act: { label: 'Turn it on', run: () => window.watson.openPrivacyPane('ScreenCapture') } }
          : err === 'other' && !frame
            ? { line: `${name} didn’t show`, act: { label: 'Open app', run: open } }
            : null
  return (
    <div className={`ag-app${frame && !card ? ' live' : ''}`} data-state={card ? err : frame ? 'live' : 'loading'}>
      {frame && (
        <button className="ag-app-shot" onClick={open} title={`Use ${name}`} aria-label={`${name}’s window. Click to use it`}>
          <img src={frame.image} alt="" draggable={false} style={{ aspectRatio: frame.width && frame.height ? `${frame.width} / ${frame.height}` : undefined }} />
          <span className="ag-app-use">Use {name}</span>
        </button>
      )}
      {(card || !frame) && (
        <div className="ag-site-wait" aria-live="polite">
          <span className={`ag-site-mark${card ? ' off' : ''}`}>
            <AgentMark name={name} size={30} />
          </span>
          {card ? (
            <>
              <p>{card.line}</p>
              {card.act ? (
                <button className="btn small" onClick={card.act.run}>
                  {card.act.label}
                </button>
              ) : (
                <span className="ag-site-progress" aria-hidden>
                  <i />
                </span>
              )}
            </>
          ) : (
            <>
              <p>Opening {name}…</p>
              <span className="ag-site-progress" aria-hidden>
                <i />
              </span>
            </>
          )}
        </div>
      )}
    </div>
  )
}

function Computer({
  d,
  agent,
  jobs,
  s,
  onClose,
  closing,
  now,
  role,
  mine,
  windowed = false,
}: {
  d: Desk
  agent: Agent | undefined
  jobs: RoomJob[]
  s: UIState | null
  onClose: () => void
  closing: boolean
  now: number
  role?: AgentRole
  mine?: Mine
  /** In its own window (not over the dashboard): fills it, no backdrop. */
  windowed?: boolean
}) {
  const list = deskJobs(d.id, jobs)
  const groups = chatGroups(list)
  const coding = d.coding ?? []
  // Opening a desk that's busy with your own coding session shows that session first.
  const [pick, setPick] = useState<Pick>(() => (d.fromCoding && coding[0]?.working ? { kind: 'coding', id: coding[0].id } : { kind: 'overview' }))
  const codingPick = pick.kind === 'coding' ? coding.find((c) => c.id === pick.id) : undefined
  const [text, setText] = useState('')
  const [sent, setSent] = useState<string | null>(null)
  const [appChats, setAppChats] = useState<{
    chats: { title: string; current?: boolean }[]
    note?: string
  } | null>(null)
  const [loading, setLoading] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  const thread = useRef<HTMLDivElement>(null)
  const asks = (s?.asks ?? []).filter((a) => a.agentId === d.id && (a.state === 'open' || a.state === 'sending'))
  const app = agent?.kind === 'app' && !agent.mode
  // Its real website first; its activity through Watson when something there needs you (an open question, your own
  // coding session at work).
  const [site, setSite] = useState<{ kind: 'app' | 'web'; host: string; partner: string | null } | null | undefined>(undefined)
  const [appTitle, setAppTitle] = useState('')
  useEffect(() => {
    let live = true
    void window.watson
      .deskSite(d.id)
      .then((x) => live && setSite(x))
      .catch(() => live && setSite(null))
    return () => {
      live = false
    }
  }, [d.id])
  const [view, setView] = useState<'site' | 'activity'>(() => (asks.length || (d.fromCoding && coding[0]?.working) ? 'activity' : 'site'))
  const onSite = view === 'site' && site !== null
  const [page, setPage] = useState<DeskPage>({ loading: true, shown: false })
  useEffect(() => window.watson.onDeskPage((p) => p.desk === d.id && setPage(p)), [d.id])
  useEffect(() => window.watson.onDeskEscape(onClose), [onClose])
  // Watson's hand-offs (estimated) plus your own coding sessions here (as their logs count them).
  const today = d.tokens.sent + d.tokens.received + (d.coding ?? []).reduce((n, c) => n + c.tokens, 0)
  const where = agent?.kind === 'web' ? 'the website' : agent?.mode ? d.name : `the ${d.name} app`

  const loadChats = useCallback(() => {
    if (agent?.mode)
      return setAppChats({
        chats: [],
        note: `${d.name} works in one place of its own: no chats to pick.`,
      })
    setLoading(true)
    void window.watson
      .agentChats(d.id)
      .then(setAppChats)
      .catch(() => setAppChats({ chats: [], note: "Couldn't read its chats." }))
      .finally(() => setLoading(false))
  }, [d.id, d.name, agent?.mode])
  useEffect(loadChats, [loadChats])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  useEffect(() => {
    if (!onSite) box.current?.focus()
    // A note about the last message belongs to the chat it went to.
    setSent(null)
  }, [pick, onSite])

  // The conversation shown: everything, or one chat's requests (oldest first, like a chat).
  const shown = (pick.kind === 'chat' ? list.filter((j) => j.chat === pick.title) : pick.kind === 'all' ? list : []).slice(0, 30).reverse()
  const lastReply = shown[shown.length - 1]?.reply
  useEffect(() => {
    const el = thread.current
    if (el) el.scrollTop = el.scrollHeight
  }, [pick, shown.length, lastReply, codingPick?.steps?.length, codingPick?.said])

  const appOnly = (appChats?.chats ?? []).filter((c) => !groups.some((g) => g.title === c.title))
  const last = list[0]
  const target =
    pick.kind === 'new' || ((pick.kind === 'all' || pick.kind === 'overview') && !last)
      ? { label: 'a new chat', newChat: true as const }
      : pick.kind === 'chat' && app
        ? {
            label: `“${pick.title}”`,
            newChat: false as const,
            title: pick.title,
          }
        : {
            label: last?.chat ? `“${last.chat}” (the last chat)` : 'the same chat as last time',
            newChat: false as const,
          }

  const send = () => {
    const v = text.trim()
    if (!v || !d.enabled || pick.kind === 'coding') return
    window.watson.replyToAgent(d.id, v, target.newChat, 'title' in target ? target.title : undefined)
    setSent(`Sent to ${d.name} in ${target.label}`)
    setText('')
    if (pick.kind === 'new' || pick.kind === 'overview') setPick({ kind: 'all' })
    setTimeout(() => setSent(null), 3000)
  }

  const chatButton = (key: string, label: string, on: boolean, onClick: () => void, extra?: React.ReactNode, cls = '') => (
    <button key={key} className={`ag-chat${on ? ' on' : ''}${cls ? ` ${cls}` : ''}`} onClick={onClick} title={label}>
      <span className="ag-chat-title">{label}</span>
      {extra}
    </button>
  )

  // Drawn on the page itself (a portal), above the dashboard's title and ask box.
  return createPortal(
    <div className={`ag-computer${closing ? ' closing' : ''}${windowed ? ' windowed' : ''}`} role="dialog" aria-label={`${d.name}'s computer`} onMouseDown={(e) => !windowed && e.target === e.currentTarget && onClose()}>
      <div className="ag-monitor" style={{ ['--agent' as string]: lookOf(d.id, d.name).hoodie }}>
        <header className="ag-titlebar">
          <AgentMark name={d.name} size={22} />
          <span className="ag-title">{d.name}</span>
          {mine?.look ? (
            <span className="ag-buddy" title={`${mine.name}, your personal agent${mine.key ? ` · ${mine.key} to talk` : ''}`}>
              <Buddy look={mine.look} size={24} agent={mine.id} />
              {mine.key && <kbd className="pa-key">{mine.key}</kbd>}
            </span>
          ) : (
            !onSite && role && <RoleBadge p={role} name={d.name} />
          )}
          <span className={`ag-pill pose-${d.pose}`}>{d.say || (d.enabled ? 'Ready' : 'Turned off')}</span>
          {site && (
            <div className="ag-views" role="tablist" aria-label="What to show">
              <button role="tab" aria-selected={view === 'site'} className={view === 'site' ? 'on' : ''} onClick={() => setView('site')} title={`${d.name} itself, signed in as you`}>
                {d.name}
              </button>
              <button role="tab" aria-selected={view === 'activity'} className={view === 'activity' ? 'on' : ''} onClick={() => setView('activity')} title="What Watson asked it, and how you use it">
                Activity{asks.length ? <i className="ag-views-dot" /> : null}
              </button>
            </div>
          )}
          {d.enabled && (
            <button className="ag-open" onClick={() => window.watson.openAgent(d.id)} title={app || agent?.mode ? `Open the ${d.name} app` : `Open ${d.name} in your browser`}>
              {app || agent?.mode ? 'Open app' : 'Open in browser'}
              <ArrowOut size={11} />
            </button>
          )}
          <button className="ag-close" onClick={onClose} aria-label="Close" title="Close (Esc)">
            <Close size={11} />
          </button>
        </header>

        {onSite && site?.kind === 'app' && (
          <>
            <nav className="ag-browser app" aria-label={`${d.name}, live`}>
              <span className="ag-address">
                <i className="ag-live-dot" aria-hidden />
                {appTitle || d.name}
              </span>
            </nav>
            <AppScreen desk={d.id} name={d.name} closing={closing} onTitle={setAppTitle} />
          </>
        )}
        {onSite && site?.kind === 'web' && (
          <>
            <nav className="ag-browser" aria-label={`${site.host} controls`}>
              <button className="ag-nav" onClick={() => window.watson.deskBack()} disabled={!page.canBack} aria-label="Back" title="Back">
                ‹
              </button>
              <button className="ag-nav" onClick={() => window.watson.deskReload()} aria-label="Reload" title="Reload">
                ↻
              </button>
              <span className="ag-address">
                <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden>
                  <path d="M3.5 5.2V4a2.5 2.5 0 0 1 5 0v1.2M2.8 5.2h6.4v4.6H2.8z" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
                </svg>
                {site.host}
                {page.loading && <i className="ag-address-load" aria-hidden />}
              </span>
            </nav>
            <SiteScreen desk={d.id} name={d.name} host={site.host} page={page} closing={closing} />
          </>
        )}

        {!onSite && site !== undefined && (
          <>
            <div className="ag-body">
              <aside className="ag-side">
                <div className="ag-chats" role="list" aria-label="Chats">
                  {chatButton('overview', 'Overview', pick.kind === 'overview', () => setPick({ kind: 'overview' }), undefined, 'overview')}
                  {coding.length > 0 && <h4 className="ag-h">Your coding sessions</h4>}
                  {coding.map((c) =>
                    chatButton(
                      `c-${c.id}`,
                      `${c.name} · ${c.project}`,
                      pick.kind === 'coding' && pick.id === c.id,
                      () => setPick({ kind: 'coding', id: c.id }),
                      c.working ? <i className="ag-chat-live" /> : undefined,
                      'code',
                    ),
                  )}
                  {coding.length > 0 && d.enabled && <h4 className="ag-h">Through Watson</h4>}
                  {d.enabled && chatButton('new', '+ New chat', pick.kind === 'new', () => setPick({ kind: 'new' }), undefined, 'new')}
                  {chatButton('all', 'All requests', pick.kind === 'all', () => setPick({ kind: 'all' }), list.length ? <span className="ag-chat-n">{list.length}</span> : undefined)}
                  {groups.length > 0 && <h4 className="ag-h">Chats Watson used</h4>}
                  {groups.map((g) =>
                    chatButton(
                      `g-${g.title}`,
                      g.title,
                      pick.kind === 'chat' && pick.title === g.title,
                      () => setPick({ kind: 'chat', title: g.title }),
                      g.live ? <i className="ag-chat-live" /> : <span className="ag-chat-n">{g.count}</span>,
                    ),
                  )}
                  <h4 className="ag-h ag-h-row">
                    In {agent?.kind === 'web' ? 'the website' : d.name}
                    {!agent?.mode && (
                      <button className="ag-refresh" onClick={loadChats} aria-label="Read its chats again" title="Read its chats again" disabled={loading}>
                        {loading ? '…' : '↻'}
                      </button>
                    )}
                  </h4>
                  {appOnly.map((c) =>
                    chatButton(
                      `a-${c.title}`,
                      c.title,
                      pick.kind === 'chat' && pick.title === c.title,
                      () => setPick({ kind: 'chat', title: c.title }),
                      c.current ? <span className="ag-chat-open">open</span> : undefined,
                      'app',
                    ),
                  )}
                  {appChats && !appOnly.length && <p className="ag-empty">{appChats.note ?? (groups.length ? 'No other chats in its sidebar.' : 'Its sidebar has no chats yet.')}</p>}
                </div>
              </aside>

              <section className="ag-main">
                <div className="ag-main-head">
                  <b>
                    {codingPick
                      ? `${codingPick.name} in ${codingPick.project}`
                      : pick.kind === 'overview'
                        ? `How you use ${d.name}`
                        : pick.kind === 'new'
                          ? 'New chat'
                          : pick.kind === 'chat'
                            ? pick.title
                            : 'All requests'}
                  </b>
                  <span>
                    {pick.kind === 'overview'
                      ? role
                        ? `Mostly as your ${role.role.toLowerCase()}, from what you’ve asked it`
                        : ''
                      : codingPick
                        ? 'Your own session, followed from its log as it works. Watson only watches it.'
                        : pick.kind === 'new'
                          ? `Your message starts a new conversation in ${where}.`
                          : pick.kind === 'chat'
                            ? shown.length
                              ? `${shown.length} from Watson in this chat`
                              : app
                                ? `Watson hasn't used this chat yet. What you write goes into it in ${d.name}.`
                                : `Open it in ${where} to continue there.`
                            : `Everything Watson asked ${d.name}, newest at the bottom`}
                  </span>
                </div>
                <div className="ag-thread" ref={thread}>
                  {pick.kind === 'overview' && (
                    <Overview
                      d={d}
                      role={role}
                      list={list}
                      tokens={today}
                      now={now}
                      coding={coding}
                      chats={[...groups.map((g) => g.title), ...appOnly.map((c) => c.title), ...(role?.recent ?? [])]}
                      onChat={(title) => setPick({ kind: 'chat', title })}
                      onCoding={(id) => setPick({ kind: 'coding', id })}
                      onAll={() => setPick({ kind: 'all' })}
                    />
                  )}
                  {codingPick && <CodingTab c={codingPick} name={d.name} now={now} />}
                  {pick.kind === 'coding' && !codingPick && <p className="ag-empty">That session isn’t running anymore.</p>}
                  {!codingPick && asks.map((a) => <AgentAskCard key={a.id} data={a} />)}
                  {shown.map((j) => (
                    <Exchange key={j.jobId} j={j} name={d.name} />
                  ))}
                  {!shown.length && !asks.length && pick.kind !== 'coding' && pick.kind !== 'overview' && (
                    <div className="ag-blank">
                      <Worker pose={d.pose} activity={d.activity} look={lookOf(d.id, d.name)} live={false} />
                      <p>{pick.kind === 'all' ? `${d.name} hasn’t had a request yet. Say hi below.` : pick.kind === 'new' ? `What should ${d.name} work on?` : 'Nothing from Watson here yet.'}</p>
                    </div>
                  )}
                </div>
              </section>
            </div>

            {codingPick ? (
              <footer className="ag-compose ag-compose-note">
                <span>
                  Reply to {codingPick.name} where it runs (its terminal or app). {d.enabled ? `To ask ${d.name} something through Watson, pick a chat on the left.` : ''}
                </span>
              </footer>
            ) : (
              <footer className="ag-compose">
                <textarea
                  ref={box}
                  rows={2}
                  value={text}
                  placeholder={d.enabled ? `Message ${d.name} · ${target.label}` : `${d.name} is turned off in Settings → Your agents`}
                  title={d.enabled ? `Goes to ${d.name} in ${target.label}. Enter sends, Shift-Enter adds a line.` : undefined}
                  disabled={!d.enabled}
                  aria-label={`Message ${d.name}`}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault()
                      send()
                    }
                  }}
                />
                <div className="ag-compose-row">
                  <span className="ag-sent-note" aria-live="polite">
                    {sent ?? ''}
                  </span>
                  <button className="btn small primary" disabled={!d.enabled || !text.trim()} onClick={send}>
                    Send
                  </button>
                </div>
              </footer>
            )}
          </>
        )}
      </div>
    </div>,
    document.body,
  )
}

export function AgentRoom({ h, s }: { h: HistoryData; s: UIState | null }) {
  const [flash, setFlash] = useState<string | null>(null)
  const awake = useAwake()
  const asking = useMemo(() => new Set((s?.asks ?? []).filter((a) => a.state === 'open').map((a) => a.agentId)), [s?.asks])
  const coding = s?.coding?.sessions
  const anyLive = (s?.jobs ?? []).some((j) => isLive(j.status)) || h.jobs.some((j) => j.endedAt && Date.now() - j.endedAt < 70_000) || Boolean(coding?.some((c) => c.working))
  const now = useNow(anyLive)
  const agents = s?.handTo?.length ? s.handTo : (s?.agents ?? [])
  const musicPlaying = Boolean(s?.nowPlaying?.playing)
  const hidden = s?.hiddenDesks
  const driving = useMemo(() => drivingFrom(s?.watch?.list), [s?.watch?.list])
  const room = useMemo(
    () =>
      visibleDesks(
        desks(agents, h.jobs, now, asking, s?.jobs ?? [], {
          musicPlaying,
          coding,
          driving,
        }),
        hidden ?? [],
      ),
    [agents, h.jobs, now, asking, s?.jobs, musicPlaying, coding, hidden, driving],
  )
  const [teamOpen, setTeamOpen] = useState(false)
  const closeTeam = useCallback(() => setTeamOpen(false), [])
  const working = room.filter((d) => LIVE_POSES.has(d.pose) && d.pose !== 'waitingOnYou')
  const needs = room.filter((d) => d.pose === 'asking' || d.pose === 'waitingOnYou')
  const doneToday = room.reduce((n, d) => n + d.today, 0)
  // A summary chip points at its desk: a short glow, scrolled into view.
  const point = (id: string) => {
    document.querySelector(`.desk[data-agent="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    setFlash(null)
    requestAnimationFrame(() => setFlash(id))
    setTimeout(() => setFlash((f) => (f === id ? null : f)), 950)
  }
  // What each AI reaches through its own connectors (Claude Duet shares Claude's).
  const [cx] = useConnections()
  // What each AI is to you (its role and themes), read again when its requests change.
  const [roles, setRoles] = useState<Record<string, AgentRole>>({})
  useEffect(() => {
    void window.watson
      .agentRoles()
      .then(setRoles)
      .catch(() => {})
  }, [h.jobs.length, coding?.length])
  const partnerIds = (s?.partners ?? []).map((p) => p.id)
  const deskIds = room.map((d) => d.id)
  const mineAt = (id: string) => {
    const pid = partnerAtDesk(id, partnerIds, deskIds)
    return pid ? s?.partners?.find((p) => p.id === pid) : undefined
  }
  const linksOf = (id: string) => cx?.agents.find((a) => a.id === id || a.id === id.replace(/-duet$/, ''))?.links

  // Choose AIs is the small sliders icon on the page's section row (Home.tsx); it asks the room to open the sheet.
  useEffect(() => {
    const open = () => setTeamOpen(true)
    window.addEventListener('agents:choose', open)
    return () => window.removeEventListener('agents:choose', open)
  }, [])
  if (!room.length)
    return (
      <section className="agent-room" aria-label="Your AI team">
        <p className="room-empty">No AIs on this page.</p>
        {teamOpen && <TeamSheet onClose={closeTeam} />}
      </section>
    )
  return (
    <section className={`agent-room${awake ? ' room-awake' : ''}`} aria-label="Your AI team">
      {(working.length > 0 || needs.length > 0 || doneToday > 0) && (
        <div className="room-summary" aria-label="The team right now">
          {needs.length > 0 && (
            <button className="room-chip needs" onClick={() => window.watson.openDesk(needs[0].id)} title={`Open ${needs[0].name}`}>
              <i /> {needs.length === 1 ? `${needs[0].name} needs you` : `${needs.length} need you`}
            </button>
          )}
          {working.length > 0 && (
            <button className="room-chip working" onClick={() => point(working[0].id)} title={working.map((d) => d.name).join(', ')}>
              <i /> {working.length === 1 ? `${working[0].name} is working` : `${working.length} working`}
            </button>
          )}
          {doneToday > 0 && (
            <span className="room-chip done" title="Requests Watson handed to your AIs today">
              <i /> {doneToday} today
            </span>
          )}
        </div>
      )}
      <div className="room-floor">
        {room.map((d) => (
          <DeskCard key={d.id} d={d} now={now} onOpen={() => window.watson.openDesk(d.id)} onDetails={() => window.watson.openComputer(d.id)} links={linksOf(d.id)} flash={flash === d.id} role={roles[d.id]} mine={mineAt(d.id)} />
        ))}
      </div>
      {teamOpen && <TeamSheet onClose={closeTeam} />}
    </section>
  )
}

/**
 * One AI's computer in a window of its own (opened from its desk): roomier than the dashboard, so the AI's real website
 * or app has a proper screen. It reads the same history and state as the dashboard and closes with its ×, Esc or ⌘W.
 */
export function ComputerWindow({ deskId }: { deskId: string }) {
  const [h, setH] = useState<HistoryData>({ turns: [], jobs: [] })
  const [s, setS] = useState<UIState | null>(null)
  useEffect(() => {
    void window.watson.getHistory().then(setH)
    void window.watson.getState().then(setS)
    const a = window.watson.onHistory(setH)
    const b = window.watson.onState(setS)
    return () => {
      a()
      b()
    }
  }, [])
  const asking = useMemo(() => new Set((s?.asks ?? []).filter((a) => a.state === 'open').map((a) => a.agentId)), [s?.asks])
  const coding = s?.coding?.sessions
  const now = useNow(true)
  const agents = s?.handTo?.length ? s.handTo : (s?.agents ?? [])
  const room = useMemo(() => desks(agents, h.jobs, now, asking, s?.jobs ?? [], { musicPlaying: Boolean(s?.nowPlaying?.playing), coding, driving: drivingFrom(s?.watch?.list) }), [agents, h.jobs, now, asking, s?.jobs, s?.nowPlaying?.playing, coding, s?.watch?.list])
  const d = room.find((x) => x.id === deskId)
  const [roles, setRoles] = useState<Record<string, AgentRole>>({})
  useEffect(() => {
    void window.watson
      .agentRoles()
      .then(setRoles)
      .catch(() => {})
  }, [h.jobs.length])
  const allJobs = useMemo(() => {
    const m = new Map<string, RoomJob>()
    for (const j of h.jobs) m.set(j.jobId, j)
    for (const j of s?.jobs ?? []) m.set(j.jobId, { ...m.get(j.jobId), ...j })
    return [...m.values()]
  }, [h.jobs, s?.jobs])
  const pid = partnerAtDesk(deskId, (s?.partners ?? []).map((p) => p.id), room.map((x) => x.id))
  const mine = pid ? s?.partners?.find((p) => p.id === pid) : undefined
  useEffect(() => {
    if (d) document.title = `${d.name}’s computer`
  }, [d?.name])
  // A desk that's only there for a while (a coding session, an agent driving the Mac, something that worked today) can
  // leave the room: the window keeps showing it. Only an AI taken off the team closes its window.
  const kept = useRef<Desk | null>(null)
  if (d) kept.current = d
  const shown = d ?? kept.current
  useEffect(() => {
    if (s && agents.length && !d && !agents.some((a) => a.id === deskId)) window.close()
  }, [s, agents, d, deskId])
  if (!s || !shown) return <div className="ag-window-empty" />
  return <Computer windowed d={shown} agent={agents.find((a) => a.id === shown.id)} jobs={allJobs} s={s} onClose={() => window.close()} closing={false} now={now} role={roles[shown.id]} mine={mine} />
}
