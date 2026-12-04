// Say it or show it, not both: when the cards already show what Watson says (a scripture read out from its
// quote card, a list read from its list), the words are spoken but not printed again above the card.
// Pure, unit-tested; used by the panel (Overlay.tsx) and the Conversation tab (Home.tsx).
import type { Block } from './types'

const words = (t: string) =>
  t
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .split(' ')
    .filter((w) => w.length >= 3)

/** The plain text a block shows (only the kinds that carry words). */
export function blockText(b: Block): string {
  switch (b.type) {
    case 'text':
      return b.markdown
    case 'cards':
      return b.items.map((i) => [i.title, i.subtitle, i.body].filter(Boolean).join(' ')).join(' ')
    case 'list':
      return b.items.map((i) => [i.title, i.detail, i.meta].filter(Boolean).join(' ')).join(' ')
    case 'table':
      return [b.columns.join(' '), ...b.rows.map((r) => r.join(' '))].join(' ')
    case 'stats':
      return b.items.map((i) => `${i.label} ${i.value}`).join(' ')
    case 'captureOffer':
      return `${b.question} ${b.detail ?? ''}`
    default:
      return ''
  }
}

/**
 * True when the reply mostly repeats the cards: at least 8 words and three quarters of its words are on the
 * cards. A short lead-in ("Here's today's verse.") is never hidden, nor a reply that adds its own point.
 */
export function replyRepeatsPanel(reply: string, blocks: Block[] | undefined): boolean {
  if (!blocks?.length) return false
  const said = words(reply)
  if (said.length < 8) return false
  const shown = new Set(words(blocks.map(blockText).join(' ')))
  if (shown.size < 8) return false
  const hits = said.filter((w) => shown.has(w)).length
  return hits / said.length >= 0.75
}
