// One value Watson needs to finish a setup (the school's Canvas address, a city, a key): a labelled
// box and a button. Enter sends, Esc cancels; addresses are checked before they go; secrets are
// masked and go straight to the Keychain in the main process (never to the model).
import { useEffect, useRef, useState } from 'react'
import type { AskData } from '@shared/types'
import { Check } from '../components/Icons'

/** A school name ("byu"), a domain or a web address. */
const ADDRESS = /^(https?:\/\/)?[a-z0-9-]+(\.[a-z0-9-]+)*(:\d+)?(\/\S*)?$/i

export function AskCard({ data }: { data: AskData }) {
  const [value, setValue] = useState('')
  const [problem, setProblem] = useState('')
  const [sent, setSent] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const open = (data.state ?? 'open') === 'open'
  useEffect(() => {
    if (!open) return
    setSent(false)
    window.watson.focus()
    const t = setTimeout(() => input.current?.focus(), 60)
    return () => clearTimeout(t)
  }, [open, data.error])

  const submit = () => {
    const v = value.trim()
    if (!v || sent) return
    if (data.kind === 'url' && !ADDRESS.test(v)) return setProblem('That doesn’t look like an address, e.g. canvas.school.edu')
    setProblem('')
    setSent(true)
    window.watson.answerAsk(data.id, v)
    if (data.kind === 'secret') setValue('')
  }

  if (!open)
    return (
      <div className="card ask done" data-ask={data.id} data-state={data.state}>
        <div className="ask-label">{data.label}</div>
        <div className="ask-note">
          {data.state === 'done' && <Check size={12} />} {data.note ?? (data.state === 'cancelled' ? 'Cancelled' : 'Done')}
        </div>
      </div>
    )

  return (
    <div className="card ask" data-ask={data.id}>
      <label className="ask-label" htmlFor={`ask-${data.id}`}>
        {data.label}
      </label>
      <div className="ask-row">
        <input
          id={`ask-${data.id}`}
          ref={input}
          className="setup-input"
          type={data.kind === 'secret' ? 'password' : 'text'}
          autoComplete="off"
          spellCheck={false}
          placeholder={data.placeholder}
          value={value}
          disabled={sent}
          onChange={(e) => {
            setValue(e.target.value)
            setProblem('')
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) submit()
            if (e.key === 'Escape') {
              // Only this card: the rest of the panel stays.
              e.stopPropagation()
              window.watson.answerAsk(data.id, null)
            }
          }}
        />
        <button className="btn primary" disabled={!value.trim() || sent} onClick={submit}>
          {data.button ?? 'Continue'}
        </button>
      </div>
      {(problem || data.error) && <div className="ask-error">{problem || data.error}</div>}
    </div>
  )
}
