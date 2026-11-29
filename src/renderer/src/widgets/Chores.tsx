// Cards for routines (the brief), the Mac check-up, the Desktop tidy and the week plan.
import { useState } from 'react'
import type { BriefData, BriefSection, HealthData, HealthFinding, RoutineStepKind, TidyData, WeekData } from '@shared/types'
import { Bolt, Calendar, Check, Checklist, Mic, Moon, Speaker, Trash, Warning } from '../components/Icons'
import { Box, Chart, Chip, Disk, Envelope, Folder, Memory, News, Quote, Restart, Rocket, Sun, Trophy, Undo } from '../components/ChoreIcons'

export function StepIcon({ kind, size = 14 }: { kind: RoutineStepKind; size?: number }) {
  switch (kind) {
    case 'greeting':
    case 'weather':
      return <Sun size={size} />
    case 'calendar':
      return <Calendar size={size} />
    case 'reminders':
      return <Checklist size={size} />
    case 'news':
      return <News size={size} />
    case 'stocks':
      return <Chart size={size} />
    case 'sports':
      return <Trophy size={size} />
    case 'quote':
      return <Quote size={size} />
    case 'mail':
      return <Envelope size={size} />
    case 'dark_mode':
    case 'light_mode':
    case 'sleep_display':
      return <Moon size={size} />
    case 'volume':
    case 'mute':
      return <Speaker size={size} off={kind === 'mute'} />
    case 'say':
      return <Mic size={size} />
    default:
      return <Bolt size={size} />
  }
}

function Section({ s }: { s: BriefSection }) {
  return (
    <section className="brief-sec" data-kind={s.kind}>
      <header>
        <span className="brief-icon" data-kind={s.kind}>
          <StepIcon kind={s.kind} size={13} />
        </span>
        <h4>{s.title}</h4>
      </header>
      {s.error ? (
        <p className="brief-note err">{s.error}</p>
      ) : (
        <>
          {s.text && <p className={s.kind === 'quote' ? 'brief-quote' : 'brief-note'}>{s.text}</p>}
          {s.lines?.map((l, i) => {
            const body = (
              <>
                <div className="brief-main">
                  <div className="brief-title">{l.title}</div>
                  {l.detail && <div className="brief-detail">{l.detail}</div>}
                </div>
                {l.meta && <span className={`brief-meta ${l.tone ?? ''}`}>{l.meta}</span>}
              </>
            )
            return l.url ? (
              <button key={i} className="brief-line brief-link" title={l.url} onClick={() => window.watson.openExternal(l.url!)}>
                {body}
              </button>
            ) : (
              <div key={i} className="brief-line">
                {body}
              </div>
            )
          })}
        </>
      )}
    </section>
  )
}

export function BriefCard({ data }: { data: BriefData }) {
  return (
    <div className="card brief-card">
      <div className="brief-head">
        <div className="brief-hello">{data.greeting}</div>
        <div className="brief-date">{data.date}</div>
      </div>
      {data.sections.map((s, i) => (
        <Section key={i} s={s} />
      ))}
    </div>
  )
}

const FINDING_ICON: Record<HealthFinding['icon'], React.ReactNode> = {
  cpu: <Chip size={15} />,
  memory: <Memory size={15} />,
  disk: <Disk size={15} />,
  uptime: <Restart size={15} />,
  trash: <Trash size={15} />,
  cache: <Box size={15} />,
  login: <Rocket size={15} />,
}

export function HealthCard({ data }: { data: HealthData }) {
  // Nothing is ticked for the user: they pick (the recommended ones are marked).
  const [picked, setPicked] = useState<string[]>([])
  const [sent, setSent] = useState(false)
  const flip = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
  const issues = data.findings.filter((f) => f.level !== 'ok').length
  return (
    <div className="card health-card">
      <div className="health-head">
        <span className={`health-dot ${issues ? (data.findings.some((f) => f.level === 'bad') ? 'bad' : 'warn') : 'ok'}`} />
        <span>{issues ? `${issues} thing${issues === 1 ? '' : 's'} slowing it down` : 'Your Mac looks healthy'}</span>
      </div>
      <div className="health-list">
        {data.findings.map((f) => (
          <div key={f.id} className={`health-row ${f.level}`}>
            <span className="health-icon">{FINDING_ICON[f.icon]}</span>
            <div className="health-main">
              <div className="health-title">{f.title}</div>
              <div className="health-detail">{f.detail}</div>
            </div>
            {f.level !== 'ok' && <Warning size={13} className={`health-flag ${f.level}`} />}
          </div>
        ))}
      </div>
      {data.done && data.done.length > 0 && (
        <div className="health-done">
          {data.done.map((d, i) => (
            <div key={i}>
              <Check size={12} /> {d}
            </div>
          ))}
        </div>
      )}
      {data.fixes.length > 0 && (
        <>
          <div className="health-fixes">
            {data.fixes.map((f) => (
              <label key={f.id} className={picked.includes(f.id) ? 'health-fix on' : 'health-fix'}>
                <input type="checkbox" checked={picked.includes(f.id)} onChange={() => flip(f.id)} disabled={sent} />
                <span className="health-box">{picked.includes(f.id) && <Check size={11} />}</span>
                <span className="health-fix-main">
                  <span className="health-fix-title">
                    {f.title}
                    {f.recommended && <em>Suggested</em>}
                  </span>
                  <span className="health-fix-detail">{f.detail}</span>
                </span>
              </label>
            ))}
          </div>
          <div className="chore-actions">
            <button
              className="chore-btn primary"
              disabled={!picked.length || sent}
              onClick={() => {
                setSent(true)
                window.watson.fixHealth(picked)
                setTimeout(() => setSent(false), 4000)
              }}
            >
              {picked.length > 1 ? `Fix ${picked.length}` : 'Fix'}
            </button>
          </div>
        </>
      )}
    </div>
  )
}

export function TidyCard({ data }: { data: TidyData }) {
  const title =
    data.state === 'preview' ? `${data.total} file${data.total === 1 ? '' : 's'} to sort` : data.state === 'done' ? 'Desktop organized' : data.state === 'undone' ? 'Desktop put back' : 'Nothing moved'
  return (
    <div className={`card tidy-card ${data.state}`}>
      <div className="tidy-head">
        <span className="tidy-badge">{data.state === 'done' || data.state === 'undone' ? <Check size={14} /> : <Folder size={15} />}</span>
        <div>
          <div className="tidy-title">{title}</div>
          {data.summary && data.state !== 'done' ? <div className="tidy-sub">{data.summary}</div> : data.left > 0 && data.state === 'preview' ? <div className="tidy-sub">{data.left} folder{data.left === 1 ? '' : 's'} and aliases stay put</div> : null}
        </div>
      </div>
      {data.state !== 'undone' && data.groups.length > 0 && (
        <div className="tidy-groups">
          {data.groups.map((g) => (
            <div key={g.folder} className="tidy-group">
              <Folder size={14} />
              <div className="tidy-main">
                <div className="tidy-folder">{g.folder}</div>
                <div className="tidy-names">{g.names.join(', ')}{g.count > g.names.length ? ` +${g.count - g.names.length}` : ''}</div>
              </div>
              <span className="tidy-count">{g.count}</span>
            </div>
          ))}
        </div>
      )}
      {data.state === 'done' && (
        <div className="chore-actions">
          <button className="chore-btn" onClick={() => window.watson.undoTidy(data.id)}>
            <Undo size={13} /> Undo
          </button>
        </div>
      )}
    </div>
  )
}

const hm = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

export function WeekCard({ data }: { data: WeekData }) {
  const [picked, setPicked] = useState<string[]>([])
  const all = data.days.flatMap((d) => d.blocks)
  const added = new Set(data.added ?? [])
  const open = data.state === 'proposed'
  const flip = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
  const days = data.days.filter((d) => d.blocks.length || d.events.length)
  return (
    <div className="card week-card">
      {!all.length && <p className="brief-note">Your week already looks full; nothing to add.</p>}
      {data.note && <p className="brief-note err">{data.note}</p>}
      {days.map((d) => {
        const items = [...d.events.map((e) => ({ kind: 'event' as const, e })), ...d.blocks.map((b) => ({ kind: 'block' as const, b }))].sort(
          (x, y) => (x.kind === 'event' ? (x.e.allDay ? 0 : x.e.start) : x.b.start) - (y.kind === 'event' ? (y.e.allDay ? 0 : y.e.start) : y.b.start),
        )
        return (
          <section key={d.date} className="week-day">
            <h4>{d.label}</h4>
            {items.map((it, i) =>
              it.kind === 'event' ? (
                <div key={i} className="week-row event">
                  <span className="week-time">{it.e.allDay ? 'All day' : hm(it.e.start)}</span>
                  <span className="week-title">{it.e.title}</span>
                </div>
              ) : (
                <label key={it.b.id} className={`week-row block${picked.includes(it.b.id) ? ' on' : ''}${added.has(it.b.id) ? ' added' : ''}`}>
                  {open ? (
                    <>
                      <input type="checkbox" checked={picked.includes(it.b.id)} onChange={() => flip(it.b.id)} />
                      <span className="health-box">{picked.includes(it.b.id) && <Check size={11} />}</span>
                    </>
                  ) : (
                    <span className="week-added">{added.has(it.b.id) && data.state === 'added' ? <Check size={11} /> : null}</span>
                  )}
                  <span className="week-time">
                    {hm(it.b.start)}–{hm(it.b.end)}
                  </span>
                  <span className="week-main">
                    <span className="week-title">{it.b.title}</span>
                    {it.b.why && <span className="week-why">{it.b.why}</span>}
                  </span>
                </label>
              ),
            )}
          </section>
        )
      })}
      {open && all.length > 0 && (
        <div className="chore-actions">
          <button className="chore-btn" onClick={() => window.watson.addWeekPlan(data.id, all.map((b) => b.id))}>
            Add all
          </button>
          <button className="chore-btn primary" disabled={!picked.length} onClick={() => window.watson.addWeekPlan(data.id, picked)}>
            {picked.length ? `Add ${picked.length}` : 'Add'}
          </button>
        </div>
      )}
      {data.state === 'added' && (
        <div className="chore-actions">
          <span className="week-cal">In your {data.calendar ?? 'Watson'} calendar</span>
          <button className="chore-btn" onClick={() => window.watson.undoWeekPlan(data.id)}>
            <Undo size={13} /> Undo
          </button>
        </div>
      )}
      {data.state === 'undone' && <p className="brief-note">Removed from your calendar.</p>}
    </div>
  )
}
