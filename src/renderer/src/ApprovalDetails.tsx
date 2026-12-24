// What an agent's approval would grant, in full: each app with what Claude may do in it and the app's own warning, how long it
// lasts, and the request it's for. Never folded away: you see all of it before you press Allow.
import type { AskDetails } from '@shared/duetApp'

export function ApprovalDetails({ d }: { d: AskDetails }) {
  return (
    <div className="apd">
      {d.request && <p className="apd-for">{d.request}</p>}
      {d.rows.length > 0 && (
        <ul className="apd-rows">
          {d.rows.map((r, i) => (
            <li key={`${r.name}${i}`}>
              <span className="apd-app">
                <b>{r.name}</b>
                <span>{r.can}</span>
              </span>
              {r.warn && (
                <span className="apd-warn">
                  <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
                    <path d="M8 2.2 14.6 13.6H1.4z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
                    <path d="M8 6.4v3.4M8 11.6v.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                  {r.warn[0].toUpperCase() + r.warn.slice(1)}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {d.rest.map((x, i) => (
        <p key={i} className="apd-line">
          {x}
        </p>
      ))}
      {(d.lasts || d.intro) && <p className="apd-foot">{[d.lasts && `Lasts ${d.lasts[0].toLowerCase()}${d.lasts.slice(1)}`, d.intro].filter(Boolean).join(' · ')}</p>}
    </div>
  )
}
