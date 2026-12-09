import { chatWorthShowing } from '@shared/agentRoom'
import { useState } from 'react'
import type { DelegationData } from '@shared/types'
import { Check, Chevron, Warning } from '../components/Icons'
import { Markdown } from '../components/Markdown'
import { FileChip } from '../components/FileChip'
import { AgentMark, UnreadMark } from '../components/AgentMark'

/** A hand-off's state in words: one set for the panel's card and the dashboard's AI agents tab. */
export const STATUS: Record<DelegationData['status'], string> = {
  confirming: 'Waiting for your OK',
  choosing: 'Pick a chat',
  sending: 'Typing your request',
  waiting: 'Working on it',
  reading: 'Reading the answer',
  done: 'Answered',
  failed: 'Didn’t go through',
}

export { AgentMark, UnreadMark }

export function DelegationCard({ data }: { data: DelegationData }) {
  const [open, setOpen] = useState(false)
  const [ctx, setCtx] = useState(false)
  const busy = !['done', 'failed'].includes(data.status)
  return (
    <div className="card delegation">
      <div className="delegation-head">
        <AgentMark name={data.agent} />
        <div className="delegation-title">
          <strong>{data.agent}</strong>
          <span className={`status ${data.status}`}>
            {data.status === 'confirming' || data.status === 'choosing' ? <span className="wait-dot" /> : busy ? <span className="spinner" /> : data.status === 'done' ? <Check size={12} /> : <Warning size={12} />}
            {/* Called off before anything was typed (a No on the Send card, Esc): it isn't a failure. */}
            {data.status === 'failed' && /^(Cancelled|Not sent)/.test(data.error ?? '') ? 'Not sent' : STATUS[data.status]}
          </span>
        </div>
      </div>
      <div className="delegation-prompt">
        “{data.prompt}”{data.attachedFrom && <span className="delegation-attached"> + {data.attachedFrom}’s answer</span>}
        {data.screenshot && <span className="delegation-attached"> + {data.screenshot.attached === false ? 'screenshot (not taken)' : `screenshot of ${data.screenshot.of}`}</span>}
        {data.context && (
          <button className="delegation-context" title={data.context} aria-expanded={ctx} onClick={() => setCtx(!ctx)}>
            + context
          </button>
        )}
      </div>
      {data.files && data.files.length > 0 && (
        <div className="file-chips">
          {data.files.map((f) => (
            <FileChip key={f.path} name={f.name} kind={f.kind} size={f.size} state={f.attached === true ? 'ok' : f.attached === false ? 'failed' : undefined} />
          ))}
        </div>
      )}
      {data.context && ctx && <div className="delegation-context-text">{data.context}</div>}
      {chatWorthShowing(data.chat, data.prompt) && <div className="delegation-chat">In “{data.chat}”</div>}
      {data.status === 'done' && data.watchingUntil && data.watchingUntil > Date.now() && <div className="delegation-watch">Watching for new messages</div>}
      {busy && data.status === 'waiting' && data.reply && <div className="delegation-live">{data.reply.trim().split('\n').filter(Boolean).pop()?.slice(-140)}</div>}
      {data.error && <div className="delegation-error">{data.error}</div>}
      {data.reply && data.status === 'done' && (
        <>
          <button className="disclosure" onClick={() => setOpen(!open)}>
            <Chevron size={12} open={open} /> {open ? 'Hide' : 'Show'} full answer
          </button>
          {open && (
            <div className="delegation-reply">
              <Markdown text={data.reply} />
            </div>
          )}
        </>
      )}
    </div>
  )
}
