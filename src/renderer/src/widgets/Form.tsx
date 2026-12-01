// A form Watson is filling on the Mac: every field with what's in it now. A tick = Watson filled it, a lock = the
// user types it (passwords, card numbers), amber = it didn't take, a hollow dot = still empty. One quiet progress
// line at the top; when it's submitted, the card says so.
import type { FormView } from '@shared/forms'
import { Check, Lock } from '../components/Icons'

const STEP: Record<FormView['step'], string> = { reading: 'Reading', filling: 'Filling in', review: 'Ready for your OK', submitted: 'Submitted' }

export function FormCard({ data }: { data: FormView }) {
  const mine = data.fields.filter((f) => f.state !== 'yours')
  const done = mine.filter((f) => f.state === 'filled' || f.state === 'kept').length
  const pct = mine.length ? Math.round((done / mine.length) * 100) : 0
  return (
    <div className={`card form-card step-${data.step}`} data-form={data.id}>
      <header className="form-head">
        <div className="form-titles">
          <b>{data.title}</b>
          <span>
            {data.app} · {STEP[data.step]}
          </span>
        </div>
        <span className="form-count">
          {done}/{mine.length}
        </span>
      </header>
      <div className="form-progress" aria-hidden>
        <i style={{ width: `${pct}%` }} />
      </div>
      <ul className="form-fields">
        {data.fields.map((f, i) => (
          <li key={i} className={`form-field ${f.state}`} title={f.why}>
            <span className="form-mark" aria-hidden>
              {f.state === 'filled' ? <Check size={10} /> : f.state === 'yours' ? <Lock size={10} /> : null}
            </span>
            <span className="form-label">{f.label}</span>
            <span className="form-value">{f.state === 'yours' ? 'You type this' : f.state === 'failed' ? (f.why ?? 'Didn’t take') : f.value || '—'}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
