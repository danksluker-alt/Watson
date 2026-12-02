// A connected app asks the user something while it works (MCP elicitation): its question with a few fields (a single
// choice shows as buttons), or a page it wants opened (opened only on the user's click). Nothing is sent until Send.
import { useState } from 'react'
import type { ElicitData } from '@shared/types'
import { ServiceMark } from '../components/ServiceMark'

export function ElicitCard({ data }: { data: ElicitData }) {
  const [values, setValues] = useState<Record<string, string | boolean>>({})
  const open = data.state === 'open'
  const fields = data.fields ?? []
  // One question with a few answers: tapping an answer sends it.
  const quick = fields.length === 1 && fields[0].type === 'choice' && (fields[0].options?.length ?? 0) <= 4 ? fields[0] : null
  const send = (v = values) => window.watson.answerElicit(data.id, 'accept', v)
  return (
    <div className={`card elicit${open ? '' : ' answered'}`} data-state={data.state}>
      <header className="elicit-head">
        <ServiceMark name={data.app} site={data.site} size={24} />
        <span className="elicit-app">{data.app} asks</span>
      </header>
      <p className="elicit-message">{data.message}</p>
      {data.url ? (
        <p className="elicit-url">{new URL(data.url).host}</p>
      ) : quick ? (
        <div className="elicit-quick">
          {quick.options!.map((o) => (
            <button key={o.value} className="btn" disabled={!open} onClick={() => send({ [quick.key]: o.value })}>
              {o.label}
            </button>
          ))}
        </div>
      ) : (
        <div className="elicit-fields">
          {fields.map((f) => (
            <label key={f.key} className={`elicit-field ${f.type}`}>
              <span>
                {f.label}
                {f.required && f.type !== 'bool' ? '' : f.type === 'bool' ? '' : ' (optional)'}
              </span>
              {f.type === 'bool' ? (
                <input type="checkbox" disabled={!open} checked={values[f.key] === true} onChange={(e) => setValues({ ...values, [f.key]: e.target.checked })} />
              ) : f.type === 'choice' ? (
                <div className="elicit-options" role="radiogroup" aria-label={f.label}>
                  {f.options!.map((o) => (
                    <button
                      key={o.value}
                      role="radio"
                      aria-checked={values[f.key] === o.value}
                      className={values[f.key] === o.value ? 'on' : ''}
                      disabled={!open}
                      onClick={() => setValues({ ...values, [f.key]: o.value })}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
              ) : (
                <input
                  className="elicit-input"
                  inputMode={f.type === 'number' ? 'decimal' : undefined}
                  disabled={!open}
                  value={String(values[f.key] ?? '')}
                  onFocus={() => window.watson.focus()}
                  onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
                  onKeyDown={(e) => e.key === 'Enter' && send()}
                />
              )}
              {f.hint && <small>{f.hint}</small>}
            </label>
          ))}
        </div>
      )}
      {data.error && <p className="elicit-error">{data.error}</p>}
      {open ? (
        <div className="elicit-actions">
          <button className="btn" onClick={() => window.watson.answerElicit(data.id, 'decline', {})}>
            {data.url ? 'Not now' : 'Don’t answer'}
          </button>
          {!quick && (
            <button className="btn primary" onClick={() => send()}>
              {data.url ? 'Open page' : 'Send'}
            </button>
          )}
        </div>
      ) : (
        <p className="elicit-done">{data.state === 'done' ? 'Answered' : 'Not answered'}</p>
      )}
    </div>
  )
}
