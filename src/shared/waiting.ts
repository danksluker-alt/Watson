// Is something on a panel waiting for the user (an open ask box, an AI's open question, a chat pick, a form ready to
// submit)? Then the panel's × puts it away in the pill instead of closing it. Answered or cancelled cards don't count.
import type { Block } from './types'

export function blockWaits(b: Block): boolean {
  if (b.type === 'ask') return b.data.state === 'open' || b.data.state === undefined
  if (b.type === 'agentAsk') return b.data.state === 'open'
  if (b.type === 'elicit') return b.data.state === 'open'
  if (b.type === 'choices') return Boolean(b.data.pickChat || b.data.pickPlace)
  if (b.type === 'form') return b.data.step === 'review'
  return false
}
