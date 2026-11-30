// After a lecture or call: what was heard, then pick a kind of summary and where it goes. Summarize
// hands the transcript to one of your AIs (its usual Send card first); its notes are saved there.
import { useEffect, useState } from 'react'
import type { RecordingCardData } from '@shared/types'
import { SAVE_PLACES, SUMMARY_STYLES, type SavePlace, type SummaryStyle } from '@shared/recording'
import { Check } from '../components/Icons'

const clock = (ms: number) => {
  const t = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(t / 3600)
  const m = Math.floor((t % 3600) / 60)
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(t % 60).padStart(2, '0')}`
}

export function RecordingCard({ data }: { data: RecordingCardData }) {
  const [style, setStyle] = useState<SummaryStyle | null>(data.style ?? null)
  const [place, setPlace] = useState<SavePlace | null>(data.place ?? null)
  const [agentId, setAgentId] = useState(data.agents.find((a) => a.name === data.agent)?.id ?? data.agents[0]?.id ?? '')
  // A spoken choice ("key points in Apple Notes") arrives as new data: show it.
  useEffect(() => {
    if (data.style) setStyle(data.style)
    if (data.place) setPlace(data.place)
  }, [data.style, data.place])
  const agent = data.agents.find((a) => a.id === agentId)
  const locked = data.step === 'sending' || data.step === 'saved'
  const empty = data.words === 0
  const meta = `${data.kind === 'lecture' ? 'Lecture' : 'Call'} · ${clock(data.endedAt - data.startedAt)} · ${data.words.toLocaleString('en-US')} words`

  return (
    <div className="card rec-card" data-step={data.step}>
      <div className="rec-meta">
        <span className="rec-wave" aria-hidden>
          <i />
          <i />
          <i />
          <i />
        </span>
        {meta}
      </div>
      {empty ? (
        <div className="rec-empty">Nothing was heard. Check that the mic wasn’t muted, or that the call’s sound was playing on this Mac.</div>
      ) : (
        <>
          <blockquote className="rec-preview">{data.preview}</blockquote>
          {data.step === 'saved' ? (
            <div className="rec-done">
              <span className="rec-done-mark">
                <Check size={12} />
              </span>
              <span className="rec-done-text">{data.place === 'none' ? `Notes by ${data.agent}` : `Saved to ${data.place === 'notes' ? 'Apple Notes' : 'Documents › Watson Notes'}`}</span>
              {data.place !== 'none' && (
                <button className="btn small" onClick={() => window.watson.openRecordingNotes(data.id)}>
                  {data.place === 'notes' ? 'Open note' : 'Open file'}
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="rec-row">
                <span className="rec-label">Summary</span>
                <div className="rec-chips" role="radiogroup" aria-label="Summary">
                  {SUMMARY_STYLES.map((s) => (
                    <button key={s.id} className={style === s.id ? 'chip on' : 'chip'} role="radio" aria-checked={style === s.id} disabled={locked} onClick={() => setStyle(s.id)}>
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="rec-row">
                <span className="rec-label">Save to</span>
                <div className="rec-chips" role="radiogroup" aria-label="Save to">
                  {SAVE_PLACES.map((p) => (
                    <button key={p.id} className={place === p.id ? 'chip on' : 'chip'} role="radio" aria-checked={place === p.id} disabled={locked} onClick={() => setPlace(p.id)}>
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
              {data.agents.length > 1 && (
                <div className="rec-row">
                  <span className="rec-label">With</span>
                  <div className="rec-chips" role="radiogroup" aria-label="Which AI">
                    {data.agents.map((a) => (
                      <button key={a.id} className={agentId === a.id ? 'chip on' : 'chip'} role="radio" aria-checked={agentId === a.id} disabled={locked} onClick={() => setAgentId(a.id)}>
                        {a.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="rec-foot">
                <span className="rec-status">
                  {data.step === 'sending'
                    ? `With ${data.agent}. Your notes go to ${data.place === 'notes' ? 'Apple Notes' : data.place === 'file' ? 'a Markdown file' : 'the screen'} when it answers.`
                    : data.step === 'failed'
                      ? data.error ?? 'That didn’t work.'
                      : ''}
                </span>
                {data.step !== 'sending' && (
                  <button className="btn primary" disabled={!style || !place || !agent} onClick={() => style && place && agent && window.watson.summarizeRecording(data.id, style, place, agent.id)}>
                    {agent ? `Summarize with ${agent.name}` : 'Turn on an AI app in Settings'}
                  </button>
                )}
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}
