// Recording questions, one at a time. Before: a meeting on this Mac, or the room around you? After:
// what kind of notes, where they go, and which AI writes them. The last answer hands the transcript to
// that AI (its usual Send card first); its notes are saved where you chose.
import { useEffect, useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import type { RecordAskData, RecordingCardData, RecordingState } from '@shared/types'
import { KIND_LABEL, type SavePlace, type SummaryStyle } from '@shared/recording'
import { Back, Check, Checklist, Chevron, List, Monitor, Note, Pause, Play, Sparkle, StopSquare, Wave } from '../components/Icons'
import { AgentMark } from '../components/AgentMark'

const EASE = [0.22, 1, 0.36, 1] as const

const clock = (ms: number) => {
  const t = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(t / 3600)
  const m = Math.floor((t % 3600) / 60)
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(t % 60).padStart(2, '0')}`
}

type Option<T extends string> = { id: T; title: string; detail: string; icon: ReactNode; tag?: string }

/** One question: a title, a few rows; a tap marks it and moves on. */
function Question<T extends string>({ title, options, picked, onPick }: { title: string; options: Option<T>[]; picked?: T | null; onPick: (id: T) => void }) {
  return (
    <div className="rq">
      <div className="rq-title">{title}</div>
      <div className="rq-options" role="radiogroup" aria-label={title}>
        {options.map((o) => (
          <button key={o.id} className={picked === o.id ? 'rq-option on' : 'rq-option'} role="radio" aria-checked={picked === o.id} onClick={() => onPick(o.id)}>
            <span className="rq-icon">{o.icon}</span>
            <span className="rq-text">
              <span className="rq-name">
                {o.title}
                {o.tag && <span className="rq-tag">{o.tag}</span>}
              </span>
              <span className="rq-detail">{o.detail}</span>
            </span>
            <span className="rq-go">{picked === o.id ? <Check size={13} /> : <Chevron size={12} />}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

/**
 * Before recording: online or in person, since that decides where the sound comes from (the Mac's sound and your mic,
 * so you and the others stay apart, or the room). Watson marks its guess with a tag; nothing is chosen for you.
 */
export function RecordAskCard({ data }: { data: RecordAskData }) {
  const [picked, setPicked] = useState<'call' | 'room' | null>(null)
  const room = data.room ?? 'lecture'
  const pick = (k: 'call' | 'room') => {
    if (picked) return
    setPicked(k)
    setTimeout(() => window.watson.startRecording(k === 'call' ? 'call' : room, data.title), 160)
  }
  const guess = data.detected ? `${data.detected} is open` : data.online ? 'It has a video link' : undefined
  return (
    <div className="card rec-card rec-ask">
      {data.title && <div className="rq-for">{data.title}</div>}
      <Question
        title={data.title ? 'Is it online or in person?' : 'What should I record?'}
        picked={picked}
        onPick={pick}
        options={[
          { id: 'call', title: data.title ? 'Online' : 'A meeting on this Mac', detail: 'Zoom, Meet, Teams: the call’s sound and your mic, so your words and theirs stay apart', icon: <Monitor size={16} />, tag: guess },
          { id: 'room', title: data.title ? 'In person' : 'The room around me', detail: room === 'meeting' ? 'People around a table, through the microphone' : 'A lecture or a class, through the microphone', icon: <Wave size={16} /> },
        ]}
      />
    </div>
  )
}

const STYLE_OPTIONS: Option<SummaryStyle>[] = [
  { id: 'key', title: 'Key points', detail: 'The main ideas, short and grouped', icon: <List size={15} /> },
  { id: 'notes', title: 'Detailed notes', detail: 'Everything in order, as a careful student would', icon: <Note size={15} /> },
  { id: 'study', title: 'Study guide', detail: 'Concepts, terms, and practice questions', icon: <Sparkle size={15} /> },
  { id: 'actions', title: 'Action items', detail: 'Who does what, by when', icon: <Checklist size={15} /> },
]

const PLACE_OPTIONS: Option<SavePlace>[] = [
  { id: 'notes', title: 'Apple Notes', detail: 'A new note, formatted, with the date', icon: <span className="rq-notes-icon" /> },
  { id: 'file', title: 'A Markdown file', detail: 'In Documents › Watson Notes, for Obsidian and others', icon: <Note size={15} /> },
  { id: 'none', title: 'Just show me', detail: 'On screen here, nothing saved', icon: <Monitor size={15} /> },
]

/** After recording: one question at a time, then the hand-off. */
export function RecordingCard({ data }: { data: RecordingCardData }) {
  const [style, setStyle] = useState<SummaryStyle | null>(data.style ?? null)
  const [place, setPlace] = useState<SavePlace | null>(data.place ?? null)
  const [agentId, setAgentId] = useState<string | null>(data.agents.length === 1 ? data.agents[0].id : (data.agents.find((a) => a.name === data.agent)?.id ?? null))
  useEffect(() => {
    if (data.style) setStyle(data.style)
    if (data.place) setPlace(data.place)
  }, [data.style, data.place])
  const steps = ['style', 'place', ...(data.agents.length > 1 ? ['agent'] : [])] as const
  const step = !style ? 0 : !place ? 1 : !agentId && data.agents.length > 1 ? 2 : -1
  const ready = step === -1 && data.step === 'choose'
  // The last answer goes straight on (a short beat so the tick is seen).
  useEffect(() => {
    if (!ready || !style || !place) return
    const agent = agentId ?? data.agents[0]?.id
    if (!agent) return
    const t = setTimeout(() => window.watson.summarizeRecording(data.id, style, place, agent), 220)
    return () => clearTimeout(t)
  }, [ready, style, place, agentId, data.id, data.agents])
  const back = () => {
    if (step === 1) setStyle(null)
    else if (step === 2) setPlace(null)
  }
  const agentName = data.agents.find((a) => a.id === agentId)?.name ?? data.agent ?? data.agents[0]?.name
  const empty = data.words === 0

  return (
    <div className="card rec-card" data-step={data.step}>
      <div className="rec-meta">
        <span className="rec-wave" aria-hidden>
          <i />
          <i />
          <i />
          <i />
        </span>
        <span>{`${KIND_LABEL[data.kind] ?? 'Recording'} · ${clock(data.endedAt - data.startedAt)} · ${data.words.toLocaleString('en-US')} words`}</span>
        {step >= 0 && !empty && data.step === 'choose' && (
          <span className="rq-progress" aria-label={`Question ${step + 1} of ${steps.length}`}>
            {steps.map((k, i) => (
              <i key={k} className={i < step ? 'done' : i === step ? 'now' : ''} />
            ))}
          </span>
        )}
      </div>
      {empty ? (
        <div className="rec-empty">Nothing was heard. Check that the mic wasn’t muted, or that the call’s sound was playing on this Mac.</div>
      ) : (
        <>
          <blockquote className="rec-preview">{data.preview}</blockquote>
          <div className="rec-files">
            <button className="rec-file" onClick={() => window.watson.openRecordingFile(data.id, 'transcript')}>
              <Note size={13} /> Transcript
            </button>
            {data.hasAudio && (
              <button className="rec-file" onClick={() => window.watson.openRecordingFile(data.id, 'audio')}>
                <Play size={11} /> Listen
              </button>
            )}
          </div>
          <AnimatePresence mode="wait" initial={false}>
            {data.step === 'choose' && step >= 0 ? (
              <motion.div
                key={step}
                className="rq-step"
                initial={{ opacity: 0, x: 18, filter: 'blur(4px)' }}
                animate={{ opacity: 1, x: 0, filter: 'blur(0px)', transition: { duration: 0.32, ease: EASE } }}
                exit={{ opacity: 0, x: -14, filter: 'blur(3px)', transition: { duration: 0.16 } }}
              >
                {step > 0 && (
                  <button className="rq-back" onClick={back} aria-label="Back">
                    <Back size={12} /> Back
                  </button>
                )}
                {step === 0 && data.agents.length > 0 && (
                  <button
                    className="rec-quick"
                    onClick={() => {
                      setAgentId(agentId ?? data.agents[0].id)
                      setPlace('notes')
                      setStyle('key')
                    }}
                  >
                    <AgentMark name={agentName ?? data.agents[0].name} size={20} />
                    <span className="rec-quick-text">
                      <b>Summary in Apple Notes</b>
                      <span>{`Written by ${agentName ?? data.agents[0].name}`}</span>
                    </span>
                  </button>
                )}
                {step === 0 && <Question title="Or pick the kind of notes" options={STYLE_OPTIONS} picked={style} onPick={setStyle} />}
                {step === 1 && <Question title="Where should they go?" options={PLACE_OPTIONS} picked={place} onPick={setPlace} />}
                {step === 2 && (
                  <Question
                    title="Which AI should write them?"
                    options={data.agents.map((a) => ({ id: a.id, title: a.name, detail: 'Uses your own plan, not Watson’s', icon: <AgentMark name={a.name} size={26} /> }))}
                    picked={agentId}
                    onPick={setAgentId}
                  />
                )}
              </motion.div>
            ) : (
              <motion.div key="status" className="rq-status" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0, transition: { duration: 0.3, ease: EASE } }}>
                {data.step === 'saved' ? (
                  <div className="rec-done">
                    <span className="rec-done-mark">
                      <Check size={12} />
                    </span>
                    <span className="rec-done-text">{data.place === 'none' ? `Notes by ${data.agent}` : `Saved to ${data.place === 'notes' ? 'Apple Notes' : 'Documents › Watson Notes'}`}</span>
                    {data.place !== 'none' && (
                      <button className="btn small" onClick={() => window.watson.openRecordingNotes(data.id)}>
                        {data.place === 'notes' ? 'Open note' : 'Open file'}
                      </button>
                    )}
                  </div>
                ) : data.step === 'failed' ? (
                  <div className="rec-fail">
                    <span>{data.error ?? 'That didn’t work.'}</span>
                    <button className="btn small" onClick={() => style && place && window.watson.summarizeRecording(data.id, style, place, agentId ?? data.agents[0]?.id ?? '')}>
                      Try again
                    </button>
                  </div>
                ) : (
                  <div className="rec-sending">
                    {agentName && <AgentMark name={agentName} size={22} />}
                    <span>
                      Writing in the background with {agentName}, nothing opens on your screen. The notes go to {place === 'notes' ? 'Apple Notes' : place === 'file' ? 'a Markdown file' : 'here'} when they're ready.
                    </span>
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </>
      )}
    </div>
  )
}

/**
 * A recording that started (the Conversation and Watson on the side): while it runs, its kind, title, the running time,
 * the words heard so far and Pause / Stop; once it has ended, one quiet line (its notes card follows as its own turn).
 * Reads the live recording from Watson's state; the clock ticks only while it's recording.
 */
export function RecordLiveCard({ data }: { data: { id: string; title: string; kind: keyof typeof KIND_LABEL; startedAt: number } }) {
  const [rec, setRec] = useState<RecordingState | null>(null)
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    let on = true
    void window.watson.getState().then((s) => on && setRec(s?.recording ?? null))
    const off = window.watson.onState((s) => setRec(s.recording ?? null))
    return () => {
      on = false
      off()
    }
  }, [])
  const live = rec && rec.id === data.id ? rec : null
  const ticking = live?.state === 'recording'
  useEffect(() => {
    if (!ticking) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [ticking])
  const kind = KIND_LABEL[data.kind] ?? 'Recording'
  if (!live) {
    return (
      <div className="card rec-live ended">
        <span className="rec-live-dot" aria-hidden />
        <span className="rec-live-text">
          <b>{data.title}</b>
          <small>{kind} · recorded</small>
        </span>
      </div>
    )
  }
  const paused = live.state === 'paused'
  const ms = (paused ? (live.pausedAt ?? now) : now) - live.startedAt - (live.pausedMs ?? 0)
  const status = live.state === 'starting' ? 'Starting…' : live.state === 'downloading' ? 'Getting the speech model…' : live.state === 'stopping' ? 'Finishing…' : paused ? 'Paused' : 'Recording'
  return (
    <div className={`card rec-live${paused ? ' paused' : ''}`}>
      <span className="rec-live-dot" aria-hidden />
      <span className="rec-live-text">
        <b>{data.title}</b>
        <small>
          {status} · {kind}
          {live.words > 0 ? ` · ${live.words.toLocaleString('en-US')} words` : ''}
        </small>
      </span>
      <span className="rec-live-time">{clock(ms)}</span>
      {(live.state === 'recording' || paused) && (
        <span className="rec-live-btns">
          <button className="rec-live-btn" onClick={() => (paused ? window.watson.resumeRecording() : window.watson.pauseRecording())} title={paused ? 'Resume' : 'Pause'} aria-label={paused ? 'Resume recording' : 'Pause recording'}>
            {paused ? <Play size={12} /> : <Pause size={12} />}
          </button>
          <button className="rec-live-btn stop" onClick={() => window.watson.finishRecording()} title="Stop and make notes" aria-label="Stop recording">
            <StopSquare size={11} />
          </button>
        </span>
      )}
    </div>
  )
}
