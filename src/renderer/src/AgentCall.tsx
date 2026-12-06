// A live voice call with a personal agent, in the notch (its website's own voice mode runs hidden inside Watson). Built
// like Watson's live talk: the agent on the left (its buddy or logo, breathing and swelling with its voice), who and how
// long in the middle with a small wave of your own voice, and mute / end on the right. Nothing here reaches Watson.
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import type { UIState } from '@shared/types'
import { AgentMark } from './components/AgentMark'
import { Buddy } from './components/Buddy'
import { Close, Mic } from './components/Icons'
import { Mascot } from './components/Mascot'

/**
 * Who you can talk to live: Watson and each of your agents whose site has a voice mode (or isn't checked yet). The one on
 * the line is lit; a tap on another goes straight over to it (the island cross-fades, no pill in between).
 */
export function CallSwitch({ s, current }: { s: UIState; current: string }) {
  const agents = (s.partners ?? []).filter((p) => s.agentVoice?.[p.id] !== false)
  if (!agents.length) return null
  const go = (id: string) => (e: React.MouseEvent) => {
    e.stopPropagation()
    if (id !== current) window.watson.agentCall('switch', id)
  }
  return (
    <span className="call-switch" onPointerDown={(e) => e.stopPropagation()}>
      <button className={current === 'watson' ? 'cs-face on' : 'cs-face'} onClick={go('watson')} aria-label={current === 'watson' ? 'Talking with Watson' : 'Talk with Watson instead'} title="Watson">
        <Mascot finish={s.faceFinish ?? 'phosphor'} mood={current === 'watson' ? 'listen' : 'rest'} size={20} still />
      </button>
      {agents.map((p) => (
        <button key={p.id} className={current === p.id ? 'cs-face on' : 'cs-face'} onClick={go(p.id)} aria-label={current === p.id ? `Talking with ${p.name}` : `Talk with ${p.name} instead`} title={p.name}>
          {p.look?.style === 'buddy' ? <Buddy look={p.look} size={26} /> : <AgentMark name={p.mark} size={18} />}
        </button>
      ))}
    </span>
  )
}

const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
/** A raw loudness (RMS, 0–~0.4) → 0–1, quiet sounds still showing. */
const shape = (rms: number) => Math.min(1, Math.pow(Math.min(1, rms * 5), 0.7))

export function AgentCallView({ s }: { s: UIState }) {
  const c = s.agentCall
  const root = useRef<HTMLDivElement>(null)
  const [, tick] = useState(0)
  // The call's clock: once a second while it's live.
  useEffect(() => {
    if (c?.step !== 'live') return
    const t = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [c?.step])
  // The call's sound moves the agent and your wave: CSS variables set straight on the view (no re-render), rising fast and
  // falling slowly so it reads as voice, not flicker.
  useEffect(() => {
    let agent = 0
    let you = 0
    return window.watson.onAgentCallLevel((l) => {
      const a = shape(l.agent)
      const y = shape(l.you)
      agent = a > agent ? agent + (a - agent) * 0.7 : agent * 0.72
      you = y > you ? you + (y - you) * 0.7 : you * 0.72
      const el = root.current
      if (!el) return
      el.style.setProperty('--agent', agent.toFixed(3))
      el.style.setProperty('--you', you.toFixed(3))
      el.dataset.talking = agent > 0.12 ? 'agent' : you > 0.12 ? 'you' : ''
    })
  }, [])
  if (!c) return null
  const first = c.name.split(' ')[0]
  const status = c.step === 'connecting' ? `Calling ${first}…` : c.step === 'failed' ? (c.why ?? 'The call didn’t start') : c.muted ? 'Muted' : clock(Date.now() - (c.since ?? c.at))
  return (
    <div ref={root} className={`agent-call ac-${c.step}${c.muted ? ' muted' : ''}`} style={{ '--tint': c.tint } as CSSProperties}>
      <span className="ac-face" aria-hidden>
        <span className="ac-halo" />
        <span className="ac-ring" />
        <span className="ac-mark">{c.look?.style === 'buddy' ? <Buddy look={c.look} size={44} /> : <AgentMark name={c.mark} size={30} />}</span>
      </span>
      <span className="ac-text">
        <b>{c.name}</b>
        <small className={c.step === 'connecting' ? 'ac-shimmer' : undefined}>{status}</small>
      </span>
      {c.step === 'live' && (
        <span className="ac-you" aria-hidden>
          {[0.55, 0.85, 1, 0.8, 0.5].map((k, i) => (
            <i key={i} style={{ '--k': k } as CSSProperties} />
          ))}
        </span>
      )}
      <CallSwitch s={s} current={c.id} />
      <span className="ac-tools">
        {c.step === 'failed' && /sign in/i.test(c.why ?? '') && (
          <button
            className="ac-btn wide"
            onClick={() => {
              window.watson.agentCall('end')
              window.watson.partnerToggle(c.id)
            }}
          >
            Sign in
          </button>
        )}
        {c.step === 'live' && (
          <button className={c.muted ? 'ac-btn on' : 'ac-btn'} onClick={() => window.watson.agentCall('mute')} aria-label={c.muted ? 'Unmute' : 'Mute'} title={c.muted ? 'Unmute' : 'Mute'}>
            <Mic size={14} />
            {c.muted && <span className="ac-slash" aria-hidden />}
          </button>
        )}
        <button className="ac-btn end" onClick={() => window.watson.agentCall('end')} aria-label={c.step === 'failed' ? 'Close' : `End the call with ${first}`} title={c.step === 'failed' ? 'Close' : 'End call'}>
          {c.step === 'failed' ? <Close size={11} /> : (
            <svg viewBox="2 4 20 16" width="20" height="16" aria-hidden>
              <path d="M3.5 14.2c4.6-4.3 12.4-4.3 17 0l-1.9 2.6a1.2 1.2 0 0 1-1.6.3l-2.3-1.5a1.2 1.2 0 0 1-.5-1.1l.2-1.6a12 12 0 0 0-4.8 0l.2 1.6a1.2 1.2 0 0 1-.5 1.1L7 17.1a1.2 1.2 0 0 1-1.6-.3z" fill="currentColor" />
            </svg>
          )}
        </button>
      </span>
    </div>
  )
}
