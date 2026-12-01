import { createPortal } from 'react-dom'
// Dashboard → Automations → Routines: a card per routine (its phrases, steps and schedule) and an
// editor sheet: toggle and drag steps, edit phrases, the schedule and the news/stocks/sports options.
import { useState } from 'react'
import type { NewsTopic, Routine, RoutineStep, RoutineStepKind, UIState } from '@shared/types'
import { makeStep, NEWS_SOURCES, NEWS_TOPICS, SPORTS_LEAGUES, STEP_KINDS, STEPS } from '@shared/routines'
import { describeSchedule } from '@shared/schedule'
import { Close, Drag, Play, Plus, Trash } from './components/Icons'
import { StepIcon } from './widgets/Chores'

const blank = (): Routine => ({ id: '', name: '', phrases: [], steps: [makeStep('greeting')], schedule: { enabled: false, time: '07:30', repeat: 'daily' }, createdAt: Date.now() })

function Chips<T extends string>({ all, on, set }: { all: { id: T; label: string }[]; on: T[]; set: (v: T[]) => void }) {
  return (
    <div className="r-chips">
      {all.map((x) => (
        <button key={x.id} className={on.includes(x.id) ? 'r-chip on' : 'r-chip'} onClick={() => set(on.includes(x.id) ? on.filter((y) => y !== x.id) : [...on, x.id])}>
          {x.label}
        </button>
      ))}
    </div>
  )
}

function StepOptions({ s, set }: { s: RoutineStep; set: (p: Partial<RoutineStep>) => void }) {
  if (s.kind === 'news')
    return (
      <div className="r-opts">
        <Chips all={NEWS_TOPICS} on={s.topics ?? []} set={(topics) => set({ topics: topics as NewsTopic[] })} />
        <Chips all={NEWS_SOURCES.map((x) => ({ id: x.id, label: x.name }))} on={s.sources ?? []} set={(sources) => set({ sources })} />
        <label className="r-inline">
          <span>Headlines</span>
          <select value={s.count ?? 5} onChange={(e) => set({ count: Number(e.target.value) })}>
            {[3, 4, 5, 6, 8, 10].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
          <span className="r-spacer" />
          <span>Spoken summary</span>
          <button role="switch" aria-checked={s.summarize !== false} className={s.summarize !== false ? 'toggle on' : 'toggle'} onClick={() => set({ summarize: s.summarize === false })} />
        </label>
      </div>
    )
  if (s.kind === 'stocks')
    return (
      <div className="r-opts">
        <input className="r-input" defaultValue={(s.symbols ?? []).join(', ')} placeholder="AAPL, ^GSPC" onBlur={(e) => set({ symbols: e.target.value.split(/[\s,]+/).filter(Boolean) })} />
      </div>
    )
  if (s.kind === 'sports')
    return (
      <div className="r-opts r-row">
        <select value={s.league ?? 'nfl'} onChange={(e) => set({ league: e.target.value })}>
          {SPORTS_LEAGUES.map((l) => (
            <option key={l.id} value={l.id}>
              {l.label}
            </option>
          ))}
        </select>
        <input className="r-input" defaultValue={s.team ?? ''} placeholder="Team" onBlur={(e) => set({ team: e.target.value })} />
      </div>
    )
  const need = STEPS[s.kind].needsValue
  if (!need) return null
  return (
    <div className="r-opts">
      <input
        className="r-input"
        defaultValue={s.value ?? ''}
        type={need === 'volume' ? 'number' : 'text'}
        min={0}
        max={100}
        placeholder={need === 'volume' ? '30' : need === 'app' ? 'App name' : 'Words to say'}
        onBlur={(e) => set({ value: e.target.value })}
      />
    </div>
  )
}

function Editor({ start, onClose }: { start: Routine; onClose: () => void }) {
  const [r, setR] = useState<Routine>(() => structuredClone(start))
  const [phrase, setPhrase] = useState('')
  const [drag, setDrag] = useState<number | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [sure, setSure] = useState(false)
  const setStep = (id: string, p: Partial<RoutineStep>) => setR((x) => ({ ...x, steps: x.steps.map((s) => (s.id === id ? { ...s, ...p } : s)) }))
  const move = (from: number, to: number) =>
    setR((x) => {
      const steps = [...x.steps]
      const [s] = steps.splice(from, 1)
      steps.splice(to, 0, s)
      return { ...x, steps }
    })
  const addPhrase = () => {
    const p = phrase.trim()
    if (p && !r.phrases.some((x) => x.toLowerCase() === p.toLowerCase())) setR({ ...r, phrases: [...r.phrases, p] })
    setPhrase('')
  }
  const save = () => {
    window.watson.saveRoutine({ ...r, name: r.name.trim() || 'Routine', phrases: phrase.trim() ? [...r.phrases, phrase.trim()] : r.phrases })
    onClose()
  }
  const missing = STEP_KINDS.filter((k) => !r.steps.some((s) => s.kind === k) || STEPS[k].action)
  // Drawn on the page itself (a portal), not inside the scrolling list: there the title and the ask box,
  // with their fades, sat on top of it and covered its buttons.
  return createPortal(
    <div className="r-scrim" onClick={onClose}>
      <div className="r-sheet" role="dialog" aria-label="Edit routine" onClick={(e) => e.stopPropagation()}>
        <header className="r-sheet-head">
          <input className="r-name" value={r.name} placeholder="Routine name" onChange={(e) => setR({ ...r, name: e.target.value })} autoFocus={!start.id} />
          <button className="icon-btn" aria-label="Close" onClick={onClose}>
            <Close size={14} />
          </button>
        </header>

        <div className="r-sheet-body">
          <h5>Phrases</h5>
          <div className="r-phrases">
            {r.phrases.map((p) => (
              <span key={p} className="r-phrase">
                “{p}”
                <button aria-label={`Remove ${p}`} onClick={() => setR({ ...r, phrases: r.phrases.filter((x) => x !== p) })}>
                  <Close size={10} />
                </button>
              </span>
            ))}
            <input className="r-phrase-add" value={phrase} placeholder="Add a phrase" onChange={(e) => setPhrase(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addPhrase()} onBlur={addPhrase} />
          </div>

          <h5>Steps</h5>
          <div className="r-steps">
            {r.steps.map((s, i) => (
              <div
                key={s.id}
                className={`r-step${s.enabled ? '' : ' off'}${drag === i ? ' dragging' : ''}`}
                draggable
                onDragStart={() => setDrag(i)}
                onDragOver={(e) => {
                  e.preventDefault()
                  if (drag !== null && drag !== i) {
                    move(drag, i)
                    setDrag(i)
                  }
                }}
                onDragEnd={() => setDrag(null)}
                data-kind={s.kind}
              >
                <div className="r-step-row">
                  <span className="r-grip" aria-hidden>
                    <Drag size={13} />
                  </span>
                  <span className="brief-icon" data-kind={s.kind}>
                    <StepIcon kind={s.kind} size={12} />
                  </span>
                  <button className="r-step-name" onClick={() => setOpen(open === s.id ? null : s.id)}>
                    {STEPS[s.kind].label}
                    {s.value ? <em> · {s.value}</em> : s.kind === 'sports' && s.team ? <em> · {s.team}</em> : null}
                  </button>
                  <button role="switch" aria-checked={s.enabled} aria-label={s.enabled ? 'Turn off' : 'Turn on'} className={s.enabled ? 'toggle on' : 'toggle'} onClick={() => setStep(s.id, { enabled: !s.enabled })} />
                  <button className="row-icon" aria-label="Remove step" onClick={() => setR({ ...r, steps: r.steps.filter((x) => x.id !== s.id) })}>
                    <Trash size={13} />
                  </button>
                </div>
                {open === s.id && <StepOptions s={s} set={(p) => setStep(s.id, p)} />}
              </div>
            ))}
            {adding ? (
              <div className="r-add-menu">
                {missing.map((k: RoutineStepKind) => (
                  <button
                    key={k}
                    className="r-chip"
                    onClick={() => {
                      const s = makeStep(k)
                      setR({ ...r, steps: [...r.steps, s] })
                      if (STEPS[k].needsValue || ['news', 'stocks', 'sports'].includes(k)) setOpen(s.id)
                      setAdding(false)
                    }}
                  >
                    <StepIcon kind={k} size={11} /> {STEPS[k].label}
                  </button>
                ))}
              </div>
            ) : (
              <button className="r-add" onClick={() => setAdding(true)}>
                <Plus size={12} /> Add a step
              </button>
            )}
          </div>

          <h5>Schedule</h5>
          <div className="r-schedule">
            <button role="switch" aria-checked={r.schedule.enabled} aria-label="Run on a schedule" className={r.schedule.enabled ? 'toggle on' : 'toggle'} onClick={() => setR({ ...r, schedule: { ...r.schedule, enabled: !r.schedule.enabled } })} />
            <select disabled={!r.schedule.enabled} value={r.schedule.repeat} onChange={(e) => setR({ ...r, schedule: { ...r.schedule, repeat: e.target.value as Routine['schedule']['repeat'] } })}>
              <option value="daily">Every day</option>
              <option value="weekdays">Weekdays</option>
              <option value="weekends">Weekends</option>
            </select>
            <input type="time" disabled={!r.schedule.enabled} value={r.schedule.time} onChange={(e) => setR({ ...r, schedule: { ...r.schedule, time: e.target.value || '07:30' } })} />
          </div>
        </div>

        <footer className="r-sheet-foot">
          {start.id &&
            (sure ? (
              <button
                className="chore-btn danger"
                onClick={() => {
                  window.watson.removeRoutine(start.id)
                  onClose()
                }}
              >
                Delete routine
              </button>
            ) : (
              <button className="chore-btn ghost" onClick={() => setSure(true)}>
                Delete
              </button>
            ))}
          <span className="r-spacer" />
          <button className="chore-btn" onClick={onClose}>
            Cancel
          </button>
          <button className="chore-btn primary" onClick={save}>
            Save
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  )
}

export function RoutinesSection({ s, head }: { s: UIState | null; head: React.ReactNode }) {
  const list = s?.routines ?? []
  const [editing, setEditing] = useState<Routine | null>(null)
  return (
    <section className="routines">
      <div className="routines-head">
        {head}
        <button className="chore-btn small" onClick={() => setEditing(blank())}>
          <Plus size={11} /> New
        </button>
      </div>
      <div className="routine-cards">
        {list.map((r) => (
          <div key={r.id} className="routine-card" data-routine={r.name}>
            <button className="routine-body" onClick={() => setEditing(r)} aria-label={`Edit ${r.name}`}>
              <div className="routine-name">{r.name}</div>
              <div className="routine-phrases">{r.phrases.length ? r.phrases.map((p) => `“${p}”`).join('  ') : 'No phrase'}</div>
              <div className="routine-steps">
                {r.steps
                  .filter((x) => x.enabled)
                  .map((x) => (
                    <span key={x.id} className="brief-icon" data-kind={x.kind} title={STEPS[x.kind].label}>
                      <StepIcon kind={x.kind} size={11} />
                    </span>
                  ))}
              </div>
              <div className="routine-when">{r.schedule.enabled ? describeSchedule(r.schedule.time, r.schedule.repeat, r.nextAt ?? Date.now()) : 'When you say it'}</div>
            </button>
            <button className="routine-run" aria-label={`Run ${r.name}`} title="Run now" onClick={() => window.watson.runRoutine(r.id)}>
              <Play size={13} />
            </button>
          </div>
        ))}
      </div>
      {editing && <Editor start={editing} onClose={() => setEditing(null)} />}
    </section>
  )
}
