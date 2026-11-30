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
