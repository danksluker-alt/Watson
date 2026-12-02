// The dashboard's AI agents tab: every hand-off to your other AIs, sorted so the ones waiting on you
// come first, then what's still running, then the answered ones by day. Two rows of filter chips:
// the Brain's areas (each hand-off matched to an area locally, by `matchArea`: no API call) and the
// AI it went to.
import { CodingAgents } from './CodingAgents'
import { useEffect, useMemo, useState } from 'react'
import type { BrainArea, BrainProfile } from '@shared/profile'
import { matchArea } from '@shared/profile'
import { chatWorthShowing } from '@shared/agentRoom'
import type { CompareData, DelegationData, HistoryData, UIState } from '@shared/types'
import { Chevron, Search, Sparkle } from './components/Icons'
import { Collapse } from './components/Collapse'
import { Markdown } from './components/Markdown'
import { FileChip } from './components/FileChip'
import { CompareCard } from './widgets/Compare'
import { AgentMark } from './widgets/Delegation'
import { AgentAskCard } from './widgets/AgentAsk'
import { STATUS } from './widgets/Delegation'
import { AgentRoom } from './AgentRoom'

type Job = DelegationData & { at: number }
type Entry = { kind: 'job'; key: string; job: Job; at: number } | { kind: 'group'; key: string; jobs: Job[]; compare?: CompareData; at: number }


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

const isLive = (status: string) => !['done', 'failed'].includes(status)
const entryLive = (e: Entry) => (e.kind === 'job' ? isLive(e.job.status) : e.jobs.some((j) => isLive(j.status)))
const entryAgents = (e: Entry) => (e.kind === 'job' ? [e.job.agent] : e.jobs.map((j) => j.agent))
const entryPrompt = (e: Entry) => (e.kind === 'job' ? e.job.prompt : (e.jobs[0]?.prompt ?? ''))
/** "Claude (web)" and "Claude" are the same AI for the filter. */
const agentKey = (name: string) => name.toLowerCase().split(/[\s(]/)[0]

const OTHER = '__other'

function Chip({ on, onClick, children, color }: { on: boolean; onClick: () => void; children: React.ReactNode; color?: string }) {
  return (
    <button role="tab" aria-selected={on} className={on ? 'ag-chip on' : 'ag-chip'} style={color ? { ['--chip' as string]: color } : undefined} onClick={onClick}>
      {children}
    </button>
  )
}

function AreaTag({ area }: { area: BrainArea }) {
  return (
    <span className="area-tag" style={{ ['--area' as string]: area.color }}>
      <i />
      {area.name}
    </span>
  )
}

function JobCard({ j, area, open, onToggle }: { j: Job; area: BrainArea | null; open: boolean; onToggle: () => void }) {
  const live = isLive(j.status)
  return (
    <article className={`job-card tl ${j.status}${open ? ' open' : ''}`}>
      <span className="tl-mark">
        <AgentMark name={j.agent} size={26} />
      </span>
      <div className="job-head" onClick={j.reply ? onToggle : undefined}>
        <div className="job-main">
          <div className="job-agent">
            <span className="job-name">{j.agent}</span>
            <span className={`job-status ${j.status}`}>
              {live ? <span className="spinner" /> : <i className="tl-dot" />}
              {STATUS[j.status] ?? j.status}
            </span>
            <span className="stamp">{time(j.at)}</span>
            {j.reply && (
              <button
                className="job-toggle"
                aria-expanded={open}
                aria-label={open ? 'Hide the answer' : 'Show the answer'}
                onClick={(e) => {
                  e.stopPropagation()
                  onToggle()
                }}
              >
                <Chevron size={12} open={open} />
              </button>
            )}
          </div>
          <div className="job-prompt">{j.prompt}</div>
          {(area || chatWorthShowing(j.chat, j.prompt) || j.attachedFrom || j.context || j.screenshot) && (
            <div className="job-meta">
              {area && <AreaTag area={area} />}
              {chatWorthShowing(j.chat, j.prompt) && <span className="job-meta-item">In “{j.chat}”</span>}
              {j.attachedFrom && <span className="job-meta-item delegation-attached">+ {j.attachedFrom}’s answer</span>}
              {j.screenshot && <span className="job-meta-item">+ screenshot of {j.screenshot.of}</span>}
              {j.context && (
                <span className="job-meta-item delegation-context" title={j.context}>
                  + context
                </span>
              )}
            </div>
          )}
          {j.files && j.files.length > 0 && (
            <div className="file-chips">
              {j.files.map((f) => (
                <FileChip key={f.path} name={f.name} kind={f.kind} size={f.size} state={f.attached === true ? 'ok' : f.attached === false ? 'failed' : undefined} />
              ))}
            </div>
          )}
          {j.summary && <div className="job-summary">{j.summary}</div>}
          {j.error && <div className="job-error">{j.error}</div>}
        </div>
      </div>
      <Collapse open={open && Boolean(j.reply)}>
        <div className="job-reply">
          <Markdown text={j.reply ?? ''} />
        </div>
      </Collapse>
    </article>
  )
}

function GroupCard({ e, area }: { e: Extract<Entry, { kind: 'group' }>; area: BrainArea | null }) {
  const live = e.jobs.some((j) => isLive(j.status))
  return (
    <article className="job-card tl group">
      <span className="tl-mark group-marks">
        {e.jobs.slice(0, 3).map((j) => (
          <AgentMark key={j.jobId} name={j.agent} size={18} />
        ))}
      </span>
      <div className="job-head">
        <div className="job-main">
          <div className="job-agent">
            <span className="job-name">{e.jobs.map((j) => j.agent).join(' · ')}</span>
            <span className={`job-status ${live ? 'waiting' : 'done'}`}>
              {live ? <span className="spinner" /> : <i className="tl-dot" />}
              {live ? `${e.jobs.filter((j) => j.status === 'done' || j.status === 'reading').length} of ${e.jobs.length} answered` : 'Compared'}
            </span>
            <span className="stamp">{time(e.at)}</span>
          </div>
          <div className="job-prompt">{e.jobs[0]?.prompt}</div>
          {area && (
            <div className="job-meta">
              <AreaTag area={area} />
            </div>
          )}
        </div>
      </div>
      <CompareCard verdict data={e.compare ? { ...e.compare, jobs: e.jobs } : { groupId: e.key, prompt: e.jobs[0]?.prompt ?? '', jobs: e.jobs }} answers={Object.fromEntries(e.jobs.map((j) => [j.jobId, j.reply]))} />
    </article>
  )
}

export function AgentsPage({ h, s, query }: { h: HistoryData; s: UIState | null; query: string }) {
  const [profile, setProfile] = useState<BrainProfile | null>(null)
  const [area, setArea] = useState<string | null>(null)
  const [agent, setAgent] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)

  useEffect(() => {
    const load = () => void window.watson.brain().then((v) => setProfile(v.profile))
    load()
    return window.watson.onBrain(load)
  }, [])

  const waiting = (s?.asks ?? []).filter((a) => a.state === 'open' || a.state === 'sending')
  // Questions asked to several AIs at once show as one comparison.
  const entries = useMemo(() => {
    const q = query.trim().toLowerCase()
    const jobs = [...h.jobs].reverse().filter((j) => !q || `${j.agent} ${j.prompt} ${j.summary ?? ''}`.toLowerCase().includes(q))
    const out: Entry[] = []
    const seen = new Set<string>()
    for (const j of jobs) {
      if (!j.groupId) {
        out.push({ kind: 'job', key: `${j.jobId}-${j.at}`, job: j, at: j.at })
        continue
      }
      if (seen.has(j.groupId)) continue
      seen.add(j.groupId)
      const members = h.jobs.filter((x) => x.groupId === j.groupId)
      out.push({ kind: 'group', key: j.groupId, jobs: members, compare: h.compares?.find((c) => c.groupId === j.groupId), at: j.at })
    }
    return out
  }, [h.jobs, h.compares, query])

  // Each hand-off's area, picked locally from its request.
  const areaOf = useMemo(() => {
    const m = new Map<string, BrainArea | null>()
    for (const e of entries) m.set(e.key, profile ? matchArea(profile, entryPrompt(e)) : null)
    return m
  }, [entries, profile])

  const areaChips = useMemo(() => {
    const n = new Map<string, number>()
    for (const e of entries) {
      const a = areaOf.get(e.key)
      if (a) n.set(a.id, (n.get(a.id) ?? 0) + 1)
    }
    return (profile?.areas ?? []).filter((a) => n.has(a.id)).sort((x, y) => (n.get(y.id) ?? 0) - (n.get(x.id) ?? 0))
  }, [entries, areaOf, profile])
  const unmatched = entries.some((e) => !areaOf.get(e.key))

  const agentChips = useMemo(() => {
    const names = new Map<string, string>()
    for (const e of entries) for (const a of entryAgents(e)) if (!names.has(agentKey(a))) names.set(agentKey(a), a.replace(/\s*\(.*\)$/, ''))
    return [...names.entries()].map(([key, name]) => ({ key, name }))
  }, [entries])

  // A filter whose chip went away (its last hand-off cleared) lets go.
  const areaOn = area && (area === OTHER ? unmatched : areaChips.some((a) => a.id === area)) ? area : null
  const agentOn = agent && agentChips.some((a) => a.key === agent) ? agent : null

  const shown = entries.filter((e) => {
    const a = areaOf.get(e.key)
    if (areaOn === OTHER && a) return false
    if (areaOn && areaOn !== OTHER && a?.id !== areaOn) return false
    if (agentOn && !entryAgents(e).some((n) => agentKey(n) === agentOn)) return false
    return true
  })
  const running = shown.filter(entryLive)
  const days: { day: string; list: Entry[] }[] = []
  for (const e of shown.filter((x) => !entryLive(x))) {
    const day = dayLabel(e.at)
    if (days[days.length - 1]?.day !== day) days.push({ day, list: [] })
    days[days.length - 1].list.push(e)
  }

  const card = (e: Entry) =>
    e.kind === 'group' ? (
      <GroupCard key={e.key} e={e} area={areaOf.get(e.key) ?? null} />
    ) : (
      <JobCard key={e.key} j={e.job} area={areaOf.get(e.key) ?? null} open={open === e.key} onToggle={() => setOpen(open === e.key ? null : e.key)} />
    )

  const filters = areaChips.length > 0 || agentChips.length > 1
  return (
    <div className="agents-page">
      {!query && <AgentRoom h={h} s={s} />}
      {!query && <CodingAgents s={s} />}
      {waiting.length > 0 && (
        <section className="waiting-on-you agents-section">
          <h3 className="agents-title attention">
            <span className="agents-dot" /> Waiting on you <span className="agents-n">{waiting.length}</span>
          </h3>
          {waiting.map((a) => (
            <AgentAskCard key={a.id} data={a} />
          ))}
        </section>
      )}

      {filters && (
        <div className="agents-filters">
          {areaChips.length > 0 && (
            <div className="ag-chips" role="tablist" aria-label="Areas">
              <Chip on={!areaOn} onClick={() => setArea(null)}>
                All areas
              </Chip>
              {areaChips.map((a) => (
                <Chip key={a.id} on={areaOn === a.id} color={a.color} onClick={() => setArea(areaOn === a.id ? null : a.id)}>
                  <i className="ag-chip-dot" />
                  {a.name}
                </Chip>
              ))}
              {unmatched && (
                <Chip on={areaOn === OTHER} onClick={() => setArea(areaOn === OTHER ? null : OTHER)}>
                  Other
                </Chip>
              )}
            </div>
          )}
          {agentChips.length > 1 && (
            <div className="ag-chips" role="tablist" aria-label="AI apps">
              <Chip on={!agentOn} onClick={() => setAgent(null)}>
                All AIs
              </Chip>
              {agentChips.map((a) => (
                <Chip key={a.key} on={agentOn === a.key} onClick={() => setAgent(agentOn === a.key ? null : a.key)}>
                  <AgentMark name={a.name} small />
                  {a.name}
                </Chip>
              ))}
            </div>
          )}
        </div>
      )}

      {!entries.length && !waiting.length && (
        <div className="home-empty agents-empty">
          <div className={`empty-icon ${query ? 'search' : 'handoffs'}`}>{query ? <Search size={20} /> : <Sparkle size={20} />}</div>
          <p>{query ? 'No matches' : 'No hand-offs yet'}</p>
          {!query && <small>Say “ask Claude…” or “ask ChatGPT and Grok…” and the answers land here.</small>}
        </div>
      )}
      {entries.length > 0 && !shown.length && (
        <div className="home-empty agents-empty">
          <div className="empty-icon search">
            <Search size={20} />
          </div>
          <p>Nothing with these filters</p>
          <button
            className="btn small"
            onClick={() => {
              setArea(null)
              setAgent(null)
            }}
          >
            Show all
          </button>
        </div>
      )}

      {running.length > 0 && (
        <section className="agents-section">
          <h3 className="agents-title">
            <span className="agents-dot live" /> In progress <span className="agents-n">{running.length}</span>
          </h3>
          {running.map(card)}
        </section>
      )}
      {days.map((d) => (
        <section key={d.day} className="agents-section">
          <h3 className="agents-title">{d.day}</h3>
          {d.list.map(card)}
        </section>
      ))}
    </div>
  )
}
