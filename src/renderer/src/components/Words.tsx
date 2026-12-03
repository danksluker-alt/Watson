import { useEffect, useState } from 'react'
// Words that arrive one by one: each new word fades in from a soft blur (CSS only, on mount).
// Keys are the word's position in the whole text, so words already shown never animate again,
// even when only the tail is shown (`maxChars`) or the recognizer revises a later word.
export function Words({ text, maxChars, className }: { text: string; maxChars?: number; className?: string }) {
  const all = text.split(/\s+/).filter(Boolean)
  let start = 0
  if (maxChars) {
    let n = 0
    for (let i = all.length - 1; i >= 0; i--) {
      n += all[i].length + 1
      if (n > maxChars) {
        // Always keep the last word, even one longer than maxChars (a long link at the end).
        start = Math.min(i + 1, all.length - 1)
        break
      }
    }
  }
  return (
    <span className={className}>
      {start > 0 && '… '}
      {all.slice(start).map((w, i) => (
        <span key={`${start + i}:${w}`} className="word">
          {w}{' '}
        </span>
      ))}
    </span>
  )
}

/**
 * The sentence Watson is saying, its words appearing at the voice's pace (`ms` = how long it takes to say, from `at`).
 * Pinned to the bottom of its box: a long sentence moves up line by line, so the word being said is always in view.
 * A new sentence replaces the last one (keyed by `at`). Ticks only while words are still to come.
 */
export function SpokenLine({ text, at, ms, className }: { text: string; at: number; ms: number; className?: string }) {
  const words = text.split(/\s+/).filter(Boolean)
  const shownAt = (t: number) => Math.min(words.length, Math.max(1, Math.ceil(words.length * Math.min(1, (t - at) / ms) + 0.35)))
  const [n, setN] = useState(() => shownAt(Date.now()))
  useEffect(() => {
    setN(shownAt(Date.now()))
    if (shownAt(Date.now()) >= words.length) return
    const t = setInterval(() => {
      const k = shownAt(Date.now())
      setN(k)
      if (k >= words.length) clearInterval(t)
    }, 70)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, at, ms])
  return (
    <span key={at} className={`spoken-line${className ? ` ${className}` : ''}`}>
      <span className="spoken-inner">
        {words.slice(0, n).map((w, i) => (
          <span key={`${i}:${w}`} className="word">
            {w}{' '}
          </span>
        ))}
      </span>
    </span>
  )
}
