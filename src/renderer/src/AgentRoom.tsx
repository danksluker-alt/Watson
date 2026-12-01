// The agents room at the top of the dashboard's AI agents tab: a desk per AI with a little worker that
// grabs Watson's requests and works on them. Click a desk to look at its computer: what Watson sent,
// what the AI is writing, Watson's short take, an estimate of the tokens, and a box to message it.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { caption, deskJobs, desks, formatTokens, jobTokens, lookOf, type Desk, type RoomJob } from '@shared/agentRoom'
import type { HistoryData, UIState } from '@shared/types'
import { AgentMark } from './components/AgentMark'
import { Markdown } from './components/Markdown'
import { FileChip } from './components/FileChip'
import { Worker } from './components/Worker'
import { AgentAskCard } from './widgets/AgentAsk'
import { STATUS } from './widgets/Delegation'

const LIVE_POSES = new Set(['grab', 'thinking', 'typing', 'handing', 'asking', 'waitingOnYou'])
const time = (ms?: number) => (ms ? new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '')

function ago(ms: number | undefined, now: number): string {
  if (!ms) return ''
  const m = Math.round((now - ms) / 60_000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  return h < 24 ? `${h} h ago` : new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric' })
}

/** Re-render every few seconds only while something is happening (cheer → idle needs a tick too). */
function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const t = setInterval(() => setNow(Date.now()), 2000)
    return () => clearInterval(t)
  }, [active])
  return active ? now : Date.now()
}

function DeskCard({ d, now, onOpen }: { d: Desk; now: number; onOpen: () => void }) {
  const live = LIVE_POSES.has(d.pose)
  const say = caption(d.pose)
  const total = d.tokens.sent + d.tokens.received
  const status = d.job ? (live || d.pose === 'cheer' || d.pose === 'stuck' ? (STATUS[d.job.status] ?? d.job.status) : `Asked ${ago(d.job.endedAt ?? d.job.at, now)}`) : 'Ready'
  return (
    <button className={`desk pose-${d.pose}${live ? ' live' : ''}${d.enabled ? '' : ' off'}`} onClick={onOpen} aria-label={`${d.name}: ${status}. Open its computer`} data-agent={d.id}>
      <div className="desk-scene">
        {say && <span className="desk-bubble">{say}</span>}
        <Worker pose={d.pose} look={lookOf(d.id, d.name)} live={live} />
        {(d.pose === 'idle' || d.pose === 'cheer') && (
          <span className={`desk-screen-mark${d.pose === 'cheer' ? ' done' : ''}`}>{d.pose === 'cheer' ? '✓' : <AgentMark name={d.name} size={18} />}</span>
        )}
      </div>
      <div className="desk-plate">
        <AgentMark name={d.name} small />
        <div className="desk-text">
          <span className="desk-name">{d.name}</span>
          <span className="desk-status">{status}</span>
        </div>
        {d.today > 0 && (
          <span className="desk-count" title={`${d.today} today · about ${total} tokens (estimated from the text)`}>
            {d.today} · ≈{formatTokens(total)}
          </span>
        )}
      </div>
    </button>
  )
}

function Computer({ d, jobs, s, onClose }: { d: Desk; jobs: RoomJob[]; s: UIState | null; onClose: () => void }) {
  const list = deskJobs(d.id, jobs)
  const [picked, setPicked] = useState<string | null>(null)
  const j = list.find((x) => x.jobId === picked) ?? (d.job ? list.find((x) => x.jobId === d.job!.jobId) ?? d.job : list[0])
  const [text, setText] = useState('')
  const [sent, setSent] = useState<string | null>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const screenRef = useRef<HTMLDivElement>(null)
  const asks = (s?.asks ?? []).filter((a) => a.agentId === d.id && (a.state === 'open' || a.state === 'sending'))
  const live = j ? !['done', 'failed'].includes(j.status) : false
  const t = j ? jobTokens(j) : null
  const today = d.tokens.sent + d.tokens.received

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    box.current?.focus()
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  // Follow the AI's writing while it types.
  useEffect(() => {
    const el = screenRef.current
    if (el && live) el.scrollTop = el.scrollHeight
  }, [j?.reply, live])

  const send = (newChat: boolean) => {
    const v = text.trim()
    if (!v) return
    window.watson.replyToAgent(d.id, v, newChat)
    setSent(newChat ? 'Asked in a new chat' : 'Sent in this chat')
    setText('')
    setPicked(null)
    setTimeout(() => setSent(null), 2500)
  }

  return (
    <div className="ag-computer" role="dialog" aria-label={`${d.name}'s computer`} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="ag-monitor" style={{ ['--agent' as string]: lookOf(d.id, d.name).hoodie }}>
        <header className="ag-titlebar">
          <span className="ag-lights">
            <button className="ag-light close" onClick={onClose} aria-label="Close" />
            <i />
            <i />
          </span>
          <AgentMark name={d.name} size={20} />
          <span className="ag-title">{d.name}’s computer</span>
          <span className={`ag-pill pose-${d.pose}`}>{caption(d.pose) || (d.enabled ? 'Ready' : 'Turned off')}</span>
        </header>

        <div className="ag-body">
          <aside className="ag-side">
            <div className="ag-worker-mini">
              <Worker pose={d.pose} look={lookOf(d.id, d.name)} live={LIVE_POSES.has(d.pose)} />
            </div>
            <div className="ag-meter">
              <div>
                <b>{d.today}</b>
                <span>today</span>
              </div>
              <div>
                <b>≈{formatTokens(today)}</b>
                <span>tokens today</span>
              </div>
            </div>
            <p className="ag-note">Token counts are estimated from the text Watson typed and read back.</p>
            <h4 className="ag-h">Requests</h4>
            <div className="ag-jobs">
              {!list.length && <p className="ag-empty">Nothing yet. Write below to ask {d.name}.</p>}
              {list.slice(0, 30).map((x) => (
                <button key={x.jobId} className={`ag-job ${x.status}${x.jobId === j?.jobId ? ' on' : ''}`} onClick={() => setPicked(x.jobId)}>
                  <i className="ag-job-dot" />
                  <span className="ag-job-prompt">{x.prompt}</span>
                  <span className="ag-job-time">{time(x.at ?? x.startedAt)}</span>
                </button>
              ))}
            </div>
          </aside>

          <section className="ag-main">
            {asks.map((a) => (
              <AgentAskCard key={a.id} data={a} />
            ))}
            {j ? (
              <>
                <div className="ag-block">
                  <h4 className="ag-h">
                    Watson sent <span className="ag-sub">{time(j.at ?? j.startedAt)}{t ? ` · ≈${formatTokens(t.sent)} tokens` : ''}</span>
                  </h4>
                  <div className="ag-sent">{j.prompt}</div>
                  {(j.chat || j.attachedFrom || j.screenshot || j.context) && (
                    <div className="job-meta">
                      {j.chat && <span className="job-meta-item">In “{j.chat}”</span>}
                      {j.attachedFrom && <span className="job-meta-item">+ {j.attachedFrom}’s answer</span>}
                      {j.screenshot && <span className="job-meta-item">+ screenshot of {j.screenshot.of}</span>}
                      {j.context && (
                        <span className="job-meta-item" title={j.context}>
                          + context about you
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
                </div>
                {j.summary && (
                  <div className="ag-block ag-take">
                    <h4 className="ag-h">Watson’s take</h4>
                    <p>{j.summary}</p>
                  </div>
                )}
                <div className="ag-block ag-screen-block">
                  <h4 className="ag-h">
                    On {d.name}’s screen <span className="ag-sub">{STATUS[j.status] ?? j.status}{t && t.received ? ` · ≈${formatTokens(t.received)} tokens` : ''}</span>
                  </h4>
                  <div className={`ag-screen${live ? ' live' : ''}`} ref={screenRef}>
                    {j.reply ? <Markdown text={j.reply} /> : <p className="ag-empty">{live ? `${d.name} hasn’t written anything yet.` : j.error ? '' : 'No answer was read.'}</p>}
                    {live && <span className="ag-caret" />}
                    {j.error && <div className="job-error">{j.error}</div>}
                  </div>
                </div>
              </>
            ) : (
              <div className="ag-block ag-blank">
                <AgentMark name={d.name} size={40} />
                <p>{d.name} hasn’t had a request yet.</p>
              </div>
            )}
          </section>
        </div>

        <footer className="ag-compose">
          <textarea
            ref={box}
            rows={2}
            value={text}
            placeholder={d.enabled ? `Message ${d.name}…` : `${d.name} is turned off in Settings → AI apps`}
            disabled={!d.enabled}
            aria-label={`Message ${d.name}`}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                send(!j)
              }
            }}
          />
          <div className="ag-compose-row">
            <span className="ag-sent-note" aria-live="polite">
              {sent ?? (j ? 'Enter replies in the same chat' : '')}
            </span>
            <button className="btn small" disabled={!d.enabled || !text.trim()} onClick={() => send(true)}>
              New chat
            </button>
            {j && (
              <button className="btn small primary" disabled={!d.enabled || !text.trim()} onClick={() => send(false)}>
                Reply in this chat
              </button>
            )}
          </div>
        </footer>
      </div>
    </div>
  )
}

export function AgentRoom({ h, s }: { h: HistoryData; s: UIState | null }) {
  const [open, setOpen] = useState<string | null>(null)
  const asking = useMemo(() => new Set((s?.asks ?? []).filter((a) => a.state === 'open').map((a) => a.agentId)), [s?.asks])
  const anyLive = (s?.jobs ?? []).some((j) => !['done', 'failed'].includes(j.status)) || h.jobs.some((j) => j.endedAt && Date.now() - j.endedAt < 70_000)
  const now = useNow(anyLive)
  const agents = s?.handTo?.length ? s.handTo : (s?.agents ?? [])
  const room = useMemo(() => desks(agents, h.jobs, now, asking, s?.jobs ?? []), [agents, h.jobs, now, asking, s?.jobs])
  const working = room.filter((d) => LIVE_POSES.has(d.pose)).length
  const desk = room.find((d) => d.id === open)
  const close = useCallback(() => setOpen(null), [])
  const allJobs = useMemo(() => {
    const m = new Map<string, RoomJob>()
    for (const j of h.jobs) m.set(j.jobId, j)
    for (const j of s?.jobs ?? []) m.set(j.jobId, { ...m.get(j.jobId), ...j })
    return [...m.values()]
  }, [h.jobs, s?.jobs])

  if (!room.length) return null
  return (
    <section className="agent-room" aria-label="Your AI team">
      <h3 className="agents-title">
        Your AI team
        {working > 0 && (
          <span className="room-working">
            <span className="agents-dot live" /> {working} working
          </span>
        )}
      </h3>
      <div className="room-floor">
        {room.map((d) => (
          <DeskCard key={d.id} d={d} now={now} onOpen={() => setOpen(d.id)} />
        ))}
      </div>
      {desk && <Computer d={desk} jobs={allJobs} s={s} onClose={close} />}
    </section>
  )
}
