// What one of your AIs is waiting on you for, answered without opening it: its options to tap, Confirm
// or Reject, a reply box, its own approval buttons, or a file for its Open dialog. Nothing is picked in
// advance. An approval shows exactly which of the app's buttons Watson will press, and presses it only
// after you confirm that one. Voice works too (the mic, then "the second one", "deny", "tell it …").
import { useState } from 'react'
import type { AgentAsk } from '@shared/agentAsk'
import { ArrowUp, Check, Mic, Warning } from '../components/Icons'
import { AgentMark } from './Delegation'

const send = (a: AgentAsk, answer: Parameters<typeof window.watson.answerAgentAsk>[2]) => window.watson.answerAgentAsk(a.id, a.hash, answer)

const KIND: Record<AgentAsk['kind'], string> = {
  approval: 'needs your approval',
  options: 'asks you to choose',
  yesno: 'asks',
  question: 'asks',
  file: 'needs a file',
}

export function AgentAskCard({ data: a }: { data: AgentAsk }) {
  const [picked, setPicked] = useState<number[]>([])
  const [button, setButton] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const open = a.state === 'open'
  const toggle = (i: number) => open && setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : a.multiple ? [...p, i].sort((x, y) => x - y) : [i]))
  const reply = () => {
    if (!open) return
    if (a.kind === 'options' && picked.length) {
      // A note typed next to the picks goes along after them.
      return note.trim() ? send(a, { type: 'text', text: `${picked.length > 1 ? 'I choose these' : 'I choose'}: ${picked.map((i) => `${i + 1}. ${a.options?.[i]?.title}`).join('; ')}. ${note.trim()}` }) : send(a, { type: 'options', picks: picked })
    }
    if (note.trim()) send(a, { type: 'text', text: note.trim() })
  }
  const canReply = open && (picked.length > 0 || note.trim().length > 0)

  return (
    <div className={`card agent-ask ${a.kind}`} data-state={a.state} data-ask={a.id}>
      <div className="ask-head">
        <AgentMark name={a.agent} small />
        <span className="ask-agent">{a.agent}</span>
        <span className="ask-kind">{KIND[a.kind]}</span>
        {a.chat && <span className="ask-chat">in “{a.chat}”</span>}
      </div>
      <div className="ask-q">{a.question}</div>

      {a.kind === 'approval' && (
        <>
          <div className="ask-buttons" role="radiogroup" aria-label={`${a.agent}'s buttons`}>
            {(a.buttons ?? []).map((b) => (
              <button key={b} className={button === b ? 'ask-btn on' : 'ask-btn'} role="radio" aria-checked={button === b} disabled={!open} onClick={() => open && setButton(button === b ? null : b)}>
                {b}
              </button>
            ))}
          </div>
          {open && button && (
            <div className="ask-press">
              <span className="ask-hint">Watson presses “{button}” in {a.agent}.</span>
              <button className="btn primary ask-press-btn" onClick={() => send(a, { type: 'button', label: button })}>
                Press “{button}”
              </button>
            </div>
          )}
        </>
      )}

      {a.kind === 'options' && (
        <div className="choices-list" role={a.multiple ? 'group' : 'radiogroup'}>
          {(a.options ?? []).map((o, i) => {
            const on = picked.includes(i)
            return (
              <button key={i} className={on ? 'choice on' : 'choice'} onClick={() => toggle(i)} role={a.multiple ? 'checkbox' : 'radio'} aria-checked={on} disabled={!open && !on}>
                <span className="choice-mark">{on ? <Check size={12} /> : i + 1}</span>
                <span className="choice-text">
                  <span className="choice-title">{o.title}</span>
                  {o.detail && <span className="choice-detail">{o.detail}</span>}
                </span>
              </button>
            )
          })}
        </div>
      )}

      {a.kind === 'yesno' && open && (
        <div className="ask-yesno">
          <button className="btn ask-reject" onClick={() => send(a, { type: 'no' })}>
            Reject
          </button>
          <button className="btn ask-confirm" onClick={() => send(a, { type: 'yes' })}>
            Confirm
          </button>
        </div>
      )}

      {a.kind === 'file' && open && (
        <div className="ask-yesno">
          <button className="btn primary ask-file" onClick={() => send(a, { type: 'file' })}>
            Choose the file…
          </button>
        </div>
      )}

      {open && a.kind !== 'approval' && a.kind !== 'file' && (
        <div className="choices-send">
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && canReply && reply()}
            onFocus={() => window.watson.focus()}
            placeholder={a.kind === 'options' ? 'Add a note' : `Reply to ${a.agent}`}
            spellCheck
          />
          <button className="icon-btn" onClick={() => window.watson.toggleListen()} aria-label="Say it instead" title="Say it instead">
            <Mic size={15} />
          </button>
          <button className="btn primary ask-send" onClick={reply} disabled={!canReply} aria-label={`Send to ${a.agent}`}>
            Send <ArrowUp size={13} />
          </button>
        </div>
      )}

      {open && a.kind === 'approval' && !button && (
        <div className="ask-foot">
          <button className="icon-btn" onClick={() => window.watson.toggleListen()} aria-label="Say it instead" title="Say it instead">
            <Mic size={15} />
          </button>
          <button className="link ask-later" onClick={() => send(a, { type: 'dismiss' })}>
            Answer in {a.agent}
          </button>
        </div>
      )}

      {!open && a.note && (
        <div className={`ask-note ${a.state}`}>
          {a.state === 'failed' ? <Warning size={12} /> : a.state === 'sending' ? <span className="spinner" /> : <Check size={12} />}
          {a.note}
        </div>
      )}
    </div>
  )
}
