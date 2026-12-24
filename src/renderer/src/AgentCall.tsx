// A live voice call with a personal agent, in the notch (its website's own voice mode runs hidden inside Watson). Built
// like Watson's live talk: the agent on the left (its buddy or logo, breathing and swelling with its voice), who and how
// long in the middle with a small wave of your own voice, and mute / end on the right. Nothing here reaches Watson.
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import type { UIState } from '@shared/types'
import { AgentMark } from './components/AgentMark'
import { Buddy } from './components/Buddy'
import { Close, Mic, Monitor } from './components/Icons'
import { ApprovalDetails } from './ApprovalDetails'
import { Mascot } from './components/Mascot'
import { VoiceField } from './components/VoiceField'

/**
 * Who you can talk to live: Watson and each of your agents whose site has a voice mode (or isn't checked yet). The one on
 * the line is lit; a tap on another goes straight over to it (the island cross-fades, no pill in between).
 */
export function CallSwitch({ s, current }: { s: UIState; current: string }) {
  // Every agent: one without a voice mode on its site talks through Watson instead (main falls back by itself).
  const agents = s.partners ?? []
  if (!agents.length) return null
  const go = (id: string) => (e: React.MouseEvent) => {
    e.stopPropagation()
    if (id !== current) window.watson.agentCall('switch', id)
    // The one on the line: its chat, under the call bar (again = away). The call goes on.
    else if (id !== 'watson') window.watson.partnerToggle(id, !s.agentCall?.app)
  }
  return (
    <span className="call-switch" onPointerDown={(e) => e.stopPropagation()}>
      {/* Watson has no voice of his own now: he's only here while you're in his live talk (someone with no agents). */}
      {current === 'watson' && <button className="cs-face on" onClick={go('watson')} aria-label={current === 'watson' ? 'Talking with Watson' : 'Talk with Watson instead'} title="Watson">
        <Mascot finish={s.faceFinish ?? 'phosphor'} mood="listen" size={20} still />
      </button>}
      {agents.map((p) => (
        <button key={p.id} className={current === p.id ? 'cs-face on' : 'cs-face'} onClick={go(p.id)} aria-label={current === p.id ? chatLabel(p.name, p.open) : `Talk with ${p.name} instead`} title={current === p.id ? chatLabel(p.name, p.open) : p.name}>
          {p.look?.style === 'buddy' ? <Buddy look={p.look} size={26} agent={p.id} /> : <AgentMark name={p.mark} size={22} />}
        </button>
      ))}
    </span>
  )
}

/** What a tap on the agent you're talking to does. */
const chatLabel = (name: string, open?: boolean) => `${open ? 'Close' : 'Open'} ${name}’s chat (the call goes on)`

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
  const shown = c.showing === 'sending' ? 'Showing your screen…' : c.showing === 'sent' ? `${first} has your screen` : c.showing === 'failed' ? (c.showWhy ?? 'Couldn’t show your screen') : ''
  const ended = c.step === 'ended'
  const chatOpen = (c.app || s.partnerShown === c.id) && Boolean(s.partners?.find((p) => p.id === c.id)?.open)
  const status = c.step === 'connecting' ? `Calling ${first}…` : c.step === 'failed' ? (c.why ?? 'The call didn’t start') : ended ? (c.since ? `Call ended · ${clock(Date.now() - c.since)}` : 'Call ended') : shown || (c.muted ? 'Muted' : clock(Date.now() - (c.since ?? c.at)))
  return (
    <div ref={root} className={`agent-call ac-${c.step}${c.muted ? ' muted' : ''}${belowShows(c, chatOpen) ? ' with-below' : ''}`} style={{ '--tint': c.tint } as CSSProperties}>
      {/* Both voices in light along the lower edge (whoever is louder); a sweeping beam while the call connects. */}
      {(c.step === 'live' || c.step === 'connecting') && <VoiceField who={c.step === 'connecting' ? 'thinking' : 'call'} tint={c.tint} />}
      <button
        className={chatOpen ? 'ac-face open' : 'ac-face'}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation()
          window.watson.partnerToggle(c.id, !c.app)
        }}
        aria-label={chatLabel(c.name, chatOpen)}
        title={chatLabel(c.name, chatOpen)}
      >
        <span className="ac-halo" />
        <span className="ac-ring" />
        <span className="ac-mark">{c.look?.style === 'buddy' ? <Buddy look={c.look} size={44} agent={c.id} /> : <AgentMark name={c.mark} size={30} />}</span>
      </button>
      <span className="ac-text">
        <b>{c.name}</b>
        <small className={c.step === 'connecting' ? 'ac-shimmer' : undefined}>{status}</small>
      </span>
      {!ended && <CallSwitch s={s} current={c.id} />}
      <span className="ac-tools">
        {c.step === 'failed' && /sign in/i.test(c.why ?? '') && (
          <button
            className="ac-btn wide"
            onClick={() => {
              window.watson.agentCall('end')
              window.watson.partnerToggle(c.id, !c.app)
            }}
          >
            Sign in
          </button>
        )}
        {c.step === 'live' && !c.app && (
          <button
            className={`ac-btn${c.showing === 'sending' ? ' busy' : c.showing === 'sent' ? ' on' : ''}`}
            disabled={c.showing === 'sending'}
            onClick={() => window.watson.agentCall('screen')}
            aria-label={`Show ${first} your screen`}
            title={`Show ${first} the window you’re in`}
          >
            <Monitor size={14} />
          </button>
        )}
        {c.step === 'live' && (
          <button className={c.muted ? 'ac-btn on' : 'ac-btn'} onClick={() => window.watson.agentCall('mute')} aria-label={c.muted ? 'Unmute' : 'Mute'} title={c.muted ? 'Unmute' : 'Mute'}>
            <Mic size={14} />
            {c.muted && <span className="ac-slash" aria-hidden />}
          </button>
        )}
        <button className="ac-btn end" onClick={() => window.watson.agentCall('end')} aria-label={c.step === 'failed' || ended ? 'Close' : `End the call with ${first}`} title={c.step === 'failed' || ended ? 'Close' : 'End call'}>
          {c.step === 'failed' || ended ? <Close size={11} /> : (
            <svg viewBox="2 4 20 16" width="20" height="16" aria-hidden>
              <path d="M3.5 14.2c4.6-4.3 12.4-4.3 17 0l-1.9 2.6a1.2 1.2 0 0 1-1.6.3l-2.3-1.5a1.2 1.2 0 0 1-.5-1.1l.2-1.6a12 12 0 0 0-4.8 0l.2 1.6a1.2 1.2 0 0 1-.5 1.1L7 17.1a1.2 1.2 0 0 1-1.6-.3z" fill="currentColor" />
            </svg>
          )}
        </button>
      </span>
      <CallBelow c={c} chatOpen={chatOpen} />
    </div>
  )
}

const belowShows = (c: NonNullable<UIState['agentCall']>, chatOpen: boolean) => c.step === 'live' && !chatOpen && Boolean(c.ask || c.said)

/**
 * Under the call (Claude Duet's Mac app): what it just said, with its links one tap away, or its question with its own
 * buttons, so you never leave the call to answer or copy something.
 */
function CallBelow({ c, chatOpen }: { c: NonNullable<UIState['agentCall']>; chatOpen: boolean }) {
  const [copied, setCopied] = useState('')
  // A click already on its way when the question arrives is never an answer.
  const askSince = useRef(0)
  const askHash = c.ask?.hash
  useEffect(() => void (askSince.current = performance.now()), [askHash])
  const stop = (e: React.PointerEvent) => e.stopPropagation()
  // Its chat open under the bar shows the same words.
  if (!belowShows(c, chatOpen)) return null
  if (c.ask) {
    const { ask } = c
    return (
      <div className="ac-below ac-asking" key={ask.hash} role="alertdialog" aria-label={ask.question} onPointerDown={stop}>
        <span className="ac-q">
          <b>{ask.question}</b>
          {ask.details && <ApprovalDetails d={ask.details} />}
        </span>
        <span className="ac-answers">
          {ask.buttons.map((b, i) => (
            <button key={b} className={i === ask.buttons.length - 1 ? 'go' : undefined} onClick={() => performance.now() - askSince.current > 700 && window.watson.agentCall('press', `${ask.hash}|${b}`)}>
              {b}
            </button>
          ))}
        </span>
      </div>
    )
  }
  const copy = (text: string) => {
    window.watson.copyText(text)
    setCopied(text)
    setTimeout(() => setCopied(''), 1600)
  }
  return (
    <div className="ac-below" key="said" onPointerDown={stop}>
      <p className="ac-said">{c.said}</p>
      <span className="ac-answers">
        {c.links?.map((u) => (
          <button key={u} className="go" title={u} onClick={() => window.watson.openExternal(u)}>
            {new URL(u).hostname.replace(/^www\./, '')}
          </button>
        ))}
        <button onClick={() => copy(c.links?.[0] ?? c.said!)}>{copied ? 'Copied' : c.links?.length ? 'Copy link' : 'Copy'}</button>
      </span>
    </div>
  )
}

/** The picker's island: snug around its faces (84 each, 6 apart, 16 in from each side), never narrower than a call bar's half. */
export const callPickWidth = (n: number) => Math.max(260, Math.min(720, n * 84 + (n - 1) * 6 + 32))

/**
 * The live button's first step: who to talk with. Watson and your agents in a row, the last one you called already picked
 * with a ring that fills while it waits; when it's full the call starts, so you can just start talking. A tap on another
 * face calls that one at once; ←/→ move the pick, Enter calls now, Esc closes.
 */
export function CallPicker({ s }: { s: UIState }) {
  const p = s.callPick
  // Your agents (Watson himself only when you have none: he has no voice otherwise).
  const agents = (s.partners ?? []).map((a) => ({ id: a.id, name: a.name }))
  const people = agents.length ? agents : [{ id: 'watson', name: 'Watson' }]
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') window.watson.callPick('move', 1)
      else if (e.key === 'ArrowLeft') window.watson.callPick('move', -1)
      else if (e.key === 'Enter') window.watson.callPick('call')
      else if (e.key === 'Escape') window.watson.callPick('close')
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [])
  if (!p) return null
  return (
    <div className="call-pick" onPointerDown={(e) => e.stopPropagation()}>
      <div className="cp-row" role="radiogroup" aria-label="Talk with">
        {people.map((who) => {
          const a = s.partners?.find((x) => x.id === who.id)
          const on = p.sel === who.id
          return (
            <button key={who.id} className={on ? 'cp-who on' : 'cp-who'} role="radio" aria-checked={on} aria-label={`Talk with ${who.name}`} onClick={() => window.watson.callPick('choose', who.id)}>
              <span className="cp-face">
                {on && (
                  <svg className="cp-ring" key={p.at} viewBox="0 0 52 52" aria-hidden>
                    <circle cx="26" cy="26" r="24" />
                  </svg>
                )}
                {who.id === 'watson' ? (
                  <Mascot finish={s.faceFinish ?? 'phosphor'} mood={on ? 'listen' : 'rest'} size={30} still />
                ) : a?.look?.style === 'buddy' ? (
                  <Buddy look={a.look} size={38} agent={a.id} />
                ) : (
                  <AgentMark name={a?.mark ?? who.name} size={26} />
                )}
              </span>
              <span className="cp-name">{who.name}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
