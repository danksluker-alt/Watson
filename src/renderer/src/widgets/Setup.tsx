// A step of the first-run setup: one question, a tap to answer. Nothing is chosen in advance and
// there is no skipping: the way on is to pick (or type) an answer.
import { useState } from 'react'
import type { SetupStep } from '@shared/types'
import { Calendar, Check, Hand, Location, Mic, Monitor, Wave } from '../components/Icons'

const PERM_ICON: Record<string, React.ReactNode> = {
  'perm-microphone': <Mic size={20} />,
  'perm-speech': <Wave size={20} />,
  'perm-accessibility': <Hand size={20} />,
  'perm-calendar': <Calendar size={20} />,
  'perm-location': <Location size={19} />,
}

export function SetupCard({ data }: { data: SetupStep }) {
  const [picked, setPicked] = useState<string[]>([])
  const [text, setText] = useState('')
  const [sent, setSent] = useState(false)
  const send = (values: string[]) => {
    if (sent) return
    setSent(true)
    window.watson.answerSetup(data.id, values, text)
  }
  // "None of these" stands alone: picking it clears the others, picking another clears it.
  const toggle = (v: string) =>
    setPicked((p) => (p.includes(v) ? p.filter((x) => x !== v) : v === 'none' ? ['none'] : [...p.filter((x) => x !== 'none'), v]))
  const single = !data.multiple && !data.input

  return (
    <div className="card setup-card" data-step={data.id}>
      <div className="setup-top">
        <span className="setup-dots" aria-label={`Step ${data.index + 1} of ${data.total}`}>
          {Array.from({ length: data.total }, (_, i) => (
            <i key={i} className={i < data.index ? 'done' : i === data.index ? 'on' : ''} />
          ))}
        </span>
      </div>
      <div className="setup-main">
        {data.visual === 'permission' && <span className="setup-perm">{PERM_ICON[data.id]}</span>}
        <div className="setup-q">{data.question}</div>
      </div>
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
        <div className="setup-chips" role="group">
          {data.options.map((o) => {
            const on = picked.includes(o.value)
            return (
              <button key={o.value} className={on ? 'setup-chip on' : 'setup-chip'} role="checkbox" aria-checked={on} onClick={() => toggle(o.value)}>
                {on && <Check size={11} />}
                {o.label}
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
        <div className={data.options.length > 2 ? 'setup-choices grid' : 'setup-choices'}>
          {data.options.map((o) => (
            <button key={o.value} className={data.options.length === 1 ? 'setup-choice only' : 'setup-choice'} disabled={sent} onClick={() => send([o.value])}>
              {o.label}
            </button>
          ))}
        </div>
      ) : (
        <div className="setup-actions">
          {data.link && (
            <button className="setup-link" onClick={() => window.watson.openExternal(data.link!.url)}>
              {data.link.label}
            </button>
          )}
          <span className="setup-grow" />
          <button
            className="btn primary"
            disabled={sent || (data.input ? !text.trim() : picked.length === 0)}
            onClick={() => send(data.multiple ? picked : ['ok'])}
          >
            {data.multiple ? 'Continue' : (data.options[0]?.label ?? 'Continue')}
          </button>
        </div>
      )}
    </div>
  )
}
