// Finding LaTeX in answer text: $…$ and \(…\) inline, $$…$$ and \[…\] on their own. Pure, so the
// Markdown renderer and the unit tests share it.

export type MathPiece = { t: 'text'; v: string } | { t: 'math'; v: string; display: boolean }

/**
 * Splits a line of text into plain text and math. A `$` only opens math when the next character
 * isn't a space and closes when the one before isn't a space and no digit follows, so prices
 * ("$5 and $10") stay text. `\$` is a literal dollar sign.
 */
export function splitMath(text: string): MathPiece[] {
  const out: MathPiece[] = []
  let buf = ''
  let i = 0
  const flush = () => {
    if (buf) out.push({ t: 'text', v: buf })
    buf = ''
  }
  while (i < text.length) {
    const c = text[i]
    if (c === '\\' && text[i + 1] === '$') {
      buf += '$'
      i += 2
      continue
    }
    if (c === '\\' && (text[i + 1] === '(' || text[i + 1] === '[')) {
      const close = text[i + 1] === '(' ? '\\)' : '\\]'
      const end = text.indexOf(close, i + 2)
      if (end > i + 2) {
        flush()
        out.push({ t: 'math', v: text.slice(i + 2, end).trim(), display: text[i + 1] === '[' })
        i = end + 2
        continue
      }
    }
    if (c === '$' && text[i + 1] === '$') {
      const end = text.indexOf('$$', i + 2)
      if (end > i + 2) {
        flush()
        out.push({ t: 'math', v: text.slice(i + 2, end).trim(), display: true })
        i = end + 2
        continue
      }
    }
    if (c === '$' && text[i + 1] && !/\s/.test(text[i + 1])) {
      let j = i + 1
      let end = -1
      while (j < text.length) {
        if (text[j] === '\\') {
          j += 2
          continue
        }
        if (text[j] === '$') {
          if (!/\s/.test(text[j - 1]) && !/\d/.test(text[j + 1] ?? '')) end = j
          break
        }
        j++
      }
      if (end > i + 1) {
        flush()
        out.push({ t: 'math', v: text.slice(i + 1, end), display: false })
        i = end + 1
        continue
      }
    }
    buf += c
    i++
  }
  flush()
  return out
}

/** Whether a line opens a display-math block: `$$` or `\[` at its start. Returns the closing marker. */
export function displayOpen(line: string): '$$' | '\\]' | null {
  const t = line.trim()
  if (t.startsWith('$$')) return '$$'
  if (t.startsWith('\\[')) return '\\]'
  return null
}

/**
 * Reads a display-math block starting at `lines[i]`: its TeX and the index after it. Handles
 * `$$x$$` on one line and blocks spread over several lines.
 */
export function readDisplay(lines: string[], i: number): { tex: string; next: number } | null {
  const close = displayOpen(lines[i])
  if (!close) return null
  const first = lines[i].trim().slice(2)
  const inline = first.indexOf(close)
  if (inline >= 0) {
    // "$$ x $$" alone on its line (text after it is dropped into its own paragraph by the caller).
    if (first.slice(inline + 2).trim()) return null
    return { tex: first.slice(0, inline).trim(), next: i + 1 }
  }
  const body = [first]
  for (let j = i + 1; j < Math.min(lines.length, i + 60); j++) {
    const k = lines[j].indexOf(close)
    if (k >= 0) {
      body.push(lines[j].slice(0, k))
      return { tex: body.join('\n').trim(), next: j + 1 }
    }
    body.push(lines[j])
  }
  return null
}
