// Talking to a personal agent in the notch ("Hey Claude, …", "Hey Duet, …"). Small on purpose: the agent's logo and name,
// your words as you say them, then its answer to read right here, and one line to answer back (typed, or the mic).
// The logo (or the ↗ button) opens the agent's whole app beside the notch. Nothing here talks to Watson.
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import type { UIState } from '@shared/types'
import { ApprovalDetails } from './ApprovalDetails'
import { AgentMark } from './components/AgentMark'
import { ArrowOut, ArrowUp, Close, Mic } from './components/Icons'
import { Markdown } from './components/Markdown'
import { CHART_LINE } from '@shared/partner'

/** The answer in pieces: Markdown text, and chart numbers where the agent drew a chart. */
function replyParts(reply: string): (string | number)[] {
  const out: (string | number)[] = []
  let text: string[] = []
  for (const line of reply.split('\n')) {
    const m = CHART_LINE.exec(line.trim())
    if (!m) {
      text.push(line)
      continue
    }
    if (text.join('').trim()) out.push(text.join('\n'))
    text = []
    out.push(Number(m[1]))
  }
  if (text.join('').trim()) out.push(text.join('\n'))
  return out
}
import { VoiceField } from './components/VoiceField'

const STATUS = { listening: 'Listening', sending: 'Sending', working: 'Working on it', answered: 'Answered', failed: 'Didn’t go through', asking: 'Needs you' } as const
/** Allow-ish or no-ish: how an agent's own button is drawn (its label is what gets pressed). */
const NO = /^(deny|don'?t allow|do not allow|decline|reject|cancel|no|not now|skip|dismiss|take over)\b/i

export function AgentTalkView({ s }: { s: UIState }) {
  const t = s.agentTalk
  const [text, setText] = useState('')
  const boxRef = useRef<HTMLInputElement>(null)
  const sentAt = useRef(0)
  // A new exchange starts with an empty reply box.
  useEffect(() => setText(''), [t?.at])
  // "More": the agent's whole message behind its question (folded again for each new question).
  const [more, setMore] = useState(false)
  useEffect(() => setMore(false), [t?.ask?.hash])
  // You opened its question: the keys come here at once, and a question in words puts the cursor in the box.
  const askHash = t?.step === 'asking' ? t.ask?.hash : undefined
  const askDetails = Boolean(t?.step === 'asking' && t.ask?.details)
  // When this card arrived: a click already on its way to whatever was under it is never an answer.
  const askSince = useRef(0)
  useEffect(() => void (askSince.current = performance.now()), [askHash, t?.open])
  const askWords = t?.step === 'asking' && t.ask?.kind !== 'approval'
  useEffect(() => {
    // An approval with its details came down by itself: it never takes the keys you're typing with, nor waits on Return.
    if (!askHash || askDetails) return
    window.watson.focus()
    const id = setTimeout(() => (askWords ? boxRef.current?.focus() : (document.querySelector('.at-choice.go') as HTMLElement | null)?.focus()), 60)
    return () => clearTimeout(id)
  }, [askHash, askWords, askDetails])
  // 1, 2, 3… press the agent's answers in the order shown (not while typing in the box).
  useEffect(() => {
    if (!askHash) return
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement)?.tagName === 'INPUT') return
      const n = Number(e.key)
      if (!Number.isInteger(n) || n < 1) return
      const b = document.querySelectorAll<HTMLButtonElement>('.agent-talk .at-choice')[n - 1]
      if (!b) return
      e.preventDefault()
      b.click()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [askHash])
  if (!t) return null
  const listening = t.step === 'listening'
  const busy = t.step === 'sending' || t.step === 'working'
  const done = t.step === 'answered' || t.step === 'failed'
  const ask = t.step === 'asking' ? t.ask : undefined
  // Its question can be answered in words too (a question, or anything besides its buttons): the reply box shows.
  const replyable = done || (ask && ask.kind !== 'approval')
  const act = window.watson.agentTalk
  const send = () => {
    const words = text.trim()
    // A double Enter (or Enter while an IME is composing) never sends twice.
    if (!words || Date.now() - sentAt.current < 600) return
    sentAt.current = Date.now()
    setText('')
    act('send', words)
  }
  return (
    <div className={`agent-talk at-${t.step}`} style={{ '--tint': t.tint } as CSSProperties}>
      {/* Your voice along the card's lower edge while you talk to it; a sweeping beam while it works on your words. */}
      {(listening || busy) && <VoiceField who={listening ? 'you' : 'thinking'} />}
      <header className="at-head">
        <button className="at-mark" title={`Open ${t.name}`} aria-label={`Open ${t.name}`} onClick={() => act('full')}>
          <AgentMark name={t.mark} size={20} />
        </button>
        <span className="at-title">
          <b>{t.name}</b>
          <small className={busy ? 'at-shimmer' : ask?.summary && !ask.guessed ? 'at-summary' : undefined} title={ask?.summary}>
            {ask?.summary && !ask.guessed ? ask.summary : STATUS[t.step]}
          </small>
        </span>
        {listening ? (
          <span className="at-wave" aria-hidden />
        ) : (
          <span className="at-tools">
            <button className="at-icon" title={`Open in ${t.name}`} aria-label={`Open in ${t.name}`} onClick={() => act('full')}>
              <ArrowOut size={13} />
            </button>
            <button className="at-icon" title={done ? 'Done' : 'Put away'} aria-label="Close" onClick={() => act(done ? 'dismiss' : 'fold')}>
              <Close size={11} />
            </button>
          </span>
        )}
      </header>

      {listening ? (
        <p className={`at-heard${s.transcript ? '' : ' empty'}`}>{s.transcript || `Talk to ${t.name.split(' ')[0]}…`}</p>
      ) : (
        !ask && (
          <p className="at-asked" title={t.asked}>
            {t.asked}
          </p>
        )
      )}
      {ask && (
        // What it waits on you for, and its own answers: one tap presses that button in its page (only while the same
        // question still shows there), or sends that option as your answer.
        <div className={`at-ask${ask.details ? ' grants' : ''}`}>
          {ask.context && <p className="at-context">{ask.context}</p>}
          <p className="at-question">{ask.question}</p>
          {ask.details && <ApprovalDetails d={ask.details} />}
          {ask.message && (
            <>
              <button type="button" className={`at-more${more ? ' open' : ''}`} aria-expanded={more} onClick={() => setMore((x) => !x)}>
                {more ? 'Less' : 'Full message'}
                <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden>
                  <path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
              {more && (
                <div className="at-message">
                  <Markdown text={ask.message} />
                </div>
              )}
            </>
          )}
          {ask.command && <code className="at-command">{ask.command}</code>}
          {(() => {
            const choices = ask.buttons?.length ? [...ask.buttons].sort((a, b) => Number(!NO.test(a)) - Number(!NO.test(b))) : ask.options?.length ? ask.options : ask.kind === 'yesno' ? ['No', 'Yes'] : []
            if (!choices.length) return null
            return (
              <div className={`at-choices${ask.options?.length ? ' list' : ''}`}>
                {choices.map((c, i) => (
                  <button key={c} className={`at-choice${ask.options?.length ? '' : NO.test(c) ? ' no' : ' go'}`} title={i < 9 ? `${c} (${i + 1})` : c} onClick={() => (!ask.details || performance.now() - askSince.current > 700) && act('press', c, ask.hash)}>
                    {choices.length > 1 && i < 9 && <kbd className="at-key">{i + 1}</kbd>}
                    {c}
                  </button>
                ))}
              </div>
            )
          })()}
        </div>
      )}
      {!listening && Boolean(t.attached?.length) && (
        <p className="at-files">
          {t.attached!.map((f) => (
            <span key={f} className="at-file" title={f}>
              <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden><rect x="2" y="3" width="12" height="10" rx="2" fill="none" stroke="currentColor" strokeWidth="1.4" /><circle cx="6" cy="6.8" r="1.2" fill="currentColor" /><path d="M3 12l3.5-3.2L9 11l2-1.6 2.2 2" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" /></svg>
              {/^screen ?shot/i.test(f) ? 'Screenshot' : f.replace(/\.[a-z0-9]+$/i, '')}
            </span>
          ))}
        </p>
      )}

      {busy && (
        <div className="at-busy" aria-live="polite">
          <span className="at-dots" aria-hidden>
            <i />
            <i />
            <i />
          </span>
        </div>
      )}

      {t.step === 'answered' && t.reply && (
        <div className="at-reply">
          {replyParts(t.reply).map((part, i) =>
            typeof part === 'number' ? (
              t.charts?.[part] ? <img key={i} className="md-img at-chart" src={t.charts[part]} alt="Chart" /> : null
            ) : (
              <Markdown key={i} text={part} />
            ),
          )}
        </div>
      )}
      {t.step === 'failed' && <p className="at-why">{t.why}</p>}
      {t.signin && (
        <button
          className="at-signin"
          onClick={() => {
            act('dismiss')
            window.watson.partnerToggle(t.id, true)
          }}
        >
          <AgentMark name={t.mark} size={16} />
          Sign in to {t.name}
        </button>
      )}

      {replyable && (
        <footer className="at-foot">
          <input
            ref={boxRef}
            className="at-box"
            value={text}
            placeholder={ask ? `Answer ${t.name.split(' ')[0]}…` : `Reply to ${t.name.split(' ')[0]}`}
            onPointerDown={() => window.watson.focus()}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault()
                send()
              }
              // Esc with words in the box clears them; an empty box lets Esc close the answer.
              if (e.key === 'Escape' && text) {
                e.stopPropagation()
                setText('')
              }
            }}
          />
          {text.trim() ? (
            <button className="at-send" title="Send" aria-label="Send" onClick={send}>
              <ArrowUp size={13} />
            </button>
          ) : (
            <button className="at-send mic" title="Say it" aria-label={`Talk to ${t.name}`} onClick={() => act('reply')}>
              <Mic size={13} />
            </button>
          )}
        </footer>
      )}
    </div>
  )
}
