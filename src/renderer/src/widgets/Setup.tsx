// A step of the first-run setup: one question, a tap to answer. Nothing is chosen in advance and
// there is no skipping: the way on is to pick (or type) an answer.
import { useEffect, useState } from 'react'
import type { NeuralStatus, SetupStep } from '@shared/types'
import { Bubble, Calendar, Check, Hand, Location, Mic, Monitor, Paperclip, Play, StopSquare } from '../components/Icons'
import { SpotifyConnect } from './SpotifyConnect'
import { Mascot } from '../components/Mascot'
import { AgentMark } from '../components/AgentMark'
import { play } from '../sounds'
import type { Mood } from '@shared/mascot'

const PERM_ICON: Record<string, React.ReactNode> = {
  'perm-voice': <Mic size={16} />,
  'perm-accessibility': <Hand size={16} />,
  'perm-calendar': <Calendar size={16} />,
  'perm-location': <Location size={15} />,
  'perm-screen': <Monitor size={15} />,
}

const FEATURE_ICON: Record<string, React.ReactNode> = {
  mic: <Mic size={15} />,
  agents: <Bubble size={15} />,
  reach: <Paperclip size={15} />,
  control: <StopSquare size={15} />,
  calendar: <Calendar size={15} />,
  screen: <Monitor size={15} />,
}

/** The permissions screen: one row each, live. Allow asks macOS; if it didn't stick, Open Settings (and Restart). */
function PermRows({ data }: { data: SetupStep }) {
  const [asking, setAsking] = useState('')
  useEffect(() => setAsking(''), [data])
  const tap = (value: string) => {
    if (value.startsWith('allow:')) setAsking(value)
    window.watson.answerSetup(data.id, [value], '')
  }
  return (
    <ul className="setup-perms">
      {data.perms!.map((p) => (
        <li key={p.id} className={p.on ? 'perm-row on' : p.waiting ? 'perm-row waiting' : 'perm-row'} data-perm={p.id} title={p.usedFor}>
          <span className="perm-ic" aria-hidden>
            {PERM_ICON[p.id]}
          </span>
          <span className="perm-name">{p.name}</span>
          {p.on ? (
            <span className="perm-on" aria-label="On">
              <Check size={13} />
            </span>
          ) : p.waiting ? (
            <span className="perm-btns">
              {p.restart && (
                <button className="btn small" onClick={() => tap(`restart:${p.id}`)} title="Screen Recording often works only after Watson reopens">
                  Restart
                </button>
              )}
              <button className="btn small primary" onClick={() => tap(`open:${p.id}`)} title="Switch Watson on there; this row ticks by itself">
                Open Settings
              </button>
            </span>
          ) : (
            <button className="btn small primary" disabled={asking === `allow:${p.id}`} onClick={() => tap(`allow:${p.id}`)}>
              Allow
            </button>
          )}
        </li>
      ))}
    </ul>
  )
}

/** The last card: "All set", plus the natural voice's download while it is still coming (or Try again). */
export function SetupDone({ text }: { text: string }) {
  const [voice, setVoice] = useState<NeuralStatus | null>(null)
  useEffect(() => {
    let live = true
    void window.watson.neuralStatus().then((s) => live && setVoice(s))
    const off = window.watson.onNeuralStatus((s) => setVoice(s))
    return () => {
      live = false
      off()
    }
  }, [])
  const pct = Math.round(voice?.progress ?? 0)
  return (
    <div className="card setup-card setup-done" data-step="done">
      <div className="setup-main">
        <span className="setup-perm">
          <Check size={20} />
        </span>
        <div className="setup-q">{text}</div>
      </div>
      {(voice?.state === 'downloading' || voice?.state === 'missing') && (
        <div className="setup-voice" data-voice="downloading">
          <span>Getting my natural voice ready{voice.state === 'downloading' && pct > 0 ? ` · ${pct}%` : '…'}</span>
          <span className="setup-bar">
            <i style={{ width: `${Math.max(4, pct)}%` }} />
          </span>
        </div>
      )}
      {voice?.state === 'error' && (
        <div className="setup-voice" data-voice="error">
          <span>My natural voice didn’t download. I’ll use the Mac’s voice until it does.</span>
          <button className="setup-link" onClick={() => window.watson.downloadNeural()}>
            Try again
          </button>
        </div>
      )}
    </div>
  )
}

/**
 * The very first card: Watson wakes up. The screen flickers on, the eyes open and look around, then a little hop and a
 * chirp to say hi; the words follow, then one button. Reduce Motion skips straight to the end.
 */
export function SetupIntro({ data }: { data: SetupStep }) {
  const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  const [mood, setMood] = useState<Mood>(still ? 'rest' : 'sleep')
  const [stage, setStage] = useState(still ? 3 : 0)
  const [sent, setSent] = useState(false)
  useEffect(() => {
    if (still) return
    const at = (ms: number, fn: () => void) => setTimeout(fn, ms)
    const t = [
      at(500, () => setMood('rest')), // the screen comes on
      at(1200, () => setMood('wait')), // a curious look around
      at(2000, () => {
        setMood('hello') // and a hop to say hi
        play('hello', 'chirps')
        setStage(1)
      }),
      at(2700, () => setStage(2)),
      at(3300, () => {
        setMood('rest')
        setStage(3)
      }),
    ]
    return () => t.forEach(clearTimeout)
  }, [still])
  const go = () => {
    if (sent) return
    setSent(true)
    window.watson.answerSetup(data.id, ['go'], '')
  }
  return (
    <div className="card setup-card setup-intro" data-step="intro">
      <div className="intro-face">
        <Mascot mood={mood} size={104} />
        <span className="intro-shadow" aria-hidden />
      </div>
      <div className={stage >= 1 ? 'intro-hi show' : 'intro-hi'}>{data.question}</div>
      <p className={stage >= 2 ? 'intro-note show' : 'intro-note'}>{data.note}</p>
      {data.features && (
        <ul className={stage >= 2 ? 'intro-features show' : 'intro-features'}>
          {data.features.map((f) => (
            <li key={f.title}>
              <span className="feat-ic" aria-hidden>
                {FEATURE_ICON[f.icon]}
              </span>
              <b>{f.title}</b>
              <span>{f.sub}</span>
            </li>
          ))}
        </ul>
      )}
      <div className={stage >= 3 ? 'intro-go show' : 'intro-go'}>
        <button className="btn primary" disabled={sent || stage < 3} onClick={go}>
          {data.options[0]?.label ?? 'Let’s go'}
        </button>
      </div>
    </div>
  )
}

export function SetupCard({ data }: { data: SetupStep }) {
  const [picked, setPicked] = useState<string[]>([])
  const [text, setText] = useState('')
  const [sent, setSent] = useState(false)
  // The same step can turn into its next part (music → Connect Spotify): a fresh question takes taps again.
  useEffect(() => setSent(false), [data.question])
  const send = (values: string[]) => {
    if (sent) return
    // "Open Settings" can be tapped again (the step stays open until the switch is on).
    if (values[0] !== 'open') setSent(true)
    window.watson.answerSetup(data.id, values, text)
  }
  // "None of these" stands alone: picking it clears the others, picking another clears it.
  const toggle = (v: string) =>
    setPicked((p) => (p.includes(v) ? p.filter((x) => x !== v) : v === 'none' ? ['none'] : data.max && p.filter((x) => x !== 'none').length >= data.max ? p : [...p.filter((x) => x !== 'none'), v]))
  const single = !data.multiple && !data.input && !data.perms && !data.spotify

  return (
    <div className="card setup-card" data-step={data.id}>
      <div className="setup-top">
        <span className="setup-dots" aria-label={`Step ${data.index + 1} of ${data.total}`}>
          {Array.from({ length: data.total }, (_, i) => (
            <i key={i} className={i < data.index ? 'done' : i === data.index ? 'on' : ''} />
          ))}
        </span>
        <span className="setup-count" aria-hidden>
          {data.index + 1} of {data.total}
        </span>
      </div>
      <div className="setup-main">
        {data.visual === 'permission' && <span className="setup-perm">{PERM_ICON[data.id]}</span>}
        <div className="setup-q">{data.question}</div>
      </div>
      {data.note && (
        <div className="setup-note" role="status">
          {data.waiting && <span className="setup-wait" aria-hidden />}
          {data.note}
        </div>
      )}
      {data.perms && <PermRows data={data} />}
      {data.spotify && <SpotifyConnect compact />}
      {data.input && (
        <input
          className="setup-input"
          type={data.input.secret ? 'password' : 'text'}
          value={text}
          autoFocus
          spellCheck={false}
          autoComplete="off"
          placeholder={data.input.placeholder}
          onFocus={() => window.watson.focus()}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && text.trim() && send(['ok'])}
        />
      )}
      {data.multiple && (
        <div className={data.options.some((o) => o.sub) ? 'setup-chips list' : 'setup-chips'} role="group">
          {data.options.map((o) => {
            const on = picked.includes(o.value)
            const full = Boolean(data.max) && !on && o.value !== 'none' && picked.filter((x) => x !== 'none').length >= (data.max ?? 0)
            return (
              <button key={o.value} data-value={o.value} disabled={full} className={`${on ? 'setup-chip on' : 'setup-chip'}${o.sub ? ' rich' : ''}${data.id === 'agent' ? ' with-mark' : ''}`} role="checkbox" aria-checked={on} onClick={() => toggle(o.value)}>
                {on && <Check size={11} />}
                {data.id === 'agent' && (o.mark ? <AgentMark name={o.mark} size={28} /> : <span className="setup-just-watson" aria-hidden><Mascot mood="rest" size={28} still /></span>)}
                {o.sub ? (
                  <span className="rich-text">
                    <b>{o.label}</b>
                    <span>{o.sub}</span>
                  </span>
                ) : (
                  o.label
                )}
                {o.hint === 'app' && (
                  <span className="setup-chip-app" title="Mac app on this Mac" aria-label="Mac app">
                    <Monitor size={10} />
                  </span>
                )}
              </button>
            )
          })}
        </div>
      )}
      {single ? (
        <div className={data.options.some((o) => o.sub) ? 'setup-choices list' : data.options.length > 2 ? 'setup-choices grid' : 'setup-choices'}>
          {data.options.map((o) =>
            o.sub ? (
              <div key={o.value} className="setup-choice rich-wrap">
                <button className="setup-choice rich" data-value={o.value} disabled={sent} onClick={() => send([o.value])}>
                  {data.id === 'look' && <span className={`shape-ic ${o.value}`} aria-hidden />}
                  {data.id === 'agent' && (o.mark ? <AgentMark name={o.mark} size={30} /> : <span className="setup-just-watson" aria-hidden><Mascot mood="rest" size={30} still /></span>)}
                  <span className="rich-text">
                    <b>{o.label}</b>
                    <span>{o.sub}</span>
                  </span>
                </button>
                {o.preview && (
                  <button className="setup-play" aria-label={`Hear ${o.label}`} title={`Hear ${o.label}`} onClick={() => window.watson.previewCharacter(o.value)}>
                    <Play size={11} />
                  </button>
                )}
              </div>
            ) : (
              <button key={o.value} className={data.options.length === 1 ? 'setup-choice only' : 'setup-choice'} disabled={sent} onClick={() => send([o.value])}>
                {o.label}
              </button>
            ),
          )}
        </div>
      ) : (
        <div className="setup-actions">
          {data.link && (
            <button className="setup-link" onClick={() => window.watson.openExternal(data.link!.url)}>
              {data.link.label}
            </button>
          )}
          <span className="setup-grow" />
          {/* The key step: or no key at all, on the user's Claude plan. */}
          {data.input && data.options.some((o) => o.value === 'plan') && (
            <button className="btn" disabled={sent} onClick={() => send(['plan'])}>
              {data.options.find((o) => o.value === 'plan')!.label}
            </button>
          )}
          <button
            className="btn primary setup-next"
            disabled={sent || (data.input ? !text.trim() : data.multiple ? picked.length === 0 : Boolean(data.options[0]?.off))}
            onClick={() => send(data.multiple ? picked : data.input ? ['ok'] : [data.options[0]?.value ?? 'ok'])}
          >
            {data.multiple ? 'Continue' : ((data.options.find((o) => o.value === 'ok') ?? data.options[0])?.label ?? 'Continue')}
          </button>
        </div>
      )}
    </div>
  )
}
