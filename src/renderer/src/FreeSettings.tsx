// Settings for free answers: one switch in AI apps, the order of the sites under Advanced.
import type { ReactNode } from 'react'
import { ASSISTANTS } from '@shared/aiApps'
import { FREE_PROVIDERS } from '@shared/freeAnswer'
import type { Settings } from '@shared/types'
import { ChevronLeft } from './components/RichIcons'

type RowProps = { label: string; hint?: ReactNode; children?: ReactNode }

const nameOf = (id: string) => ASSISTANTS.find((a) => a.id === id)?.name ?? id

/** The free sites in the user's order (unknown ids dropped, missing ones added at the end). */
export const freeOrder = (s: Settings) => [...new Set([...(s.freeProviders ?? []), ...FREE_PROVIDERS])].filter((id) => (FREE_PROVIDERS as readonly string[]).includes(id))

export function FreeAnswersRow({ s, save, Row, Toggle }: { s: Settings; save: (p: Partial<Settings>) => void; Row: (p: RowProps) => ReactNode; Toggle: (p: { on: boolean; onChange: (v: boolean) => void }) => ReactNode }) {
  const on = freeOrder(s).filter((id) => s.agents.some((a) => a.id === id && a.enabled))
  const hint = !s.freeAnswers
    ? 'Simple questions use your API key'
    : on.length
      ? `Homework, definitions and explanations go to ${on.map(nameOf).join(', ')} first. Saves your API key.`
      : 'Turn on ChatGPT, Gemini, Perplexity or Copilot above to use it.'
  return (
    <Row label="Use free AI websites for simple questions" hint={hint}>
      <Toggle on={s.freeAnswers} onChange={(v) => save({ freeAnswers: v })} />
    </Row>
  )
}

export function FreeOrderRow({ s, save, Row }: { s: Settings; save: (p: Partial<Settings>) => void; Row: (p: RowProps) => ReactNode }) {
  const order = freeOrder(s)
  const move = (i: number) => {
    if (i <= 0) return
    const next = [...order]
    ;[next[i - 1], next[i]] = [next[i], next[i - 1]]
    save({ freeProviders: next })
  }
  return (
    <Row label="Free sites, in order" hint="Tried in this order; one that hits its free limit is skipped for a few hours">
      <div className="free-order">
        {order.map((id, i) => {
          const enabled = s.agents.some((a) => a.id === id && a.enabled)
          return (
            <span key={id} className={`free-chip${enabled ? '' : ' off'}`} title={enabled ? undefined : 'Turned off in AI apps'}>
              {i > 0 && (
                <button className="free-up" onClick={() => move(i)} aria-label={`Try ${nameOf(id)} before ${nameOf(order[i - 1])}`}>
                  <ChevronLeft size={10} />
                </button>
              )}
              {nameOf(id)}
            </span>
          )
        })}
      </div>
    </Row>
  )
}
