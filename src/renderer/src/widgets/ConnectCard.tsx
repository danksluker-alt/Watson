// "Claude isn't connected to Google Calendar": how to connect it, in three steps, with one button to the AI's own
// Connectors page, and the account it should use. Saying "try again" afterwards sends the same request again.
import type { ConnectCard as Data } from '@shared/connectors'
import { AgentMark } from '../components/AgentMark'

export function ConnectCard({ data }: { data: Data }) {
  return (
    <div className="card connect-card">
      <header className="connect-head">
        <AgentMark name={data.agent} />
        <div className="connect-titles">
          <b>
            Connect {data.service} to {data.agent}
          </b>
          <span>{data.seen ? `${data.agent} sees ${data.seen}${data.account ? `, not ${data.account}` : ''}` : `${data.agent} can’t reach ${data.service} yet`}</span>
        </div>
      </header>
      <ol className="connect-steps">
        {data.steps.map((s, i) => (
          <li key={i}>
            <span className="connect-n">{i + 1}</span>
            {s}
          </li>
        ))}
      </ol>
      {data.alt && <p className="connect-alt">{data.alt}</p>}
      <div className="connect-foot">
        <span className="connect-hint">Then say “try again”.</span>
        <button className="btn primary" onClick={() => window.watson.openConnect(data.url)}>
          Open {data.agent}’s Connectors
        </button>
      </div>
    </div>
  )
}
