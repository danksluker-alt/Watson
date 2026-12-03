// The teleprompter in the notch: a script split into sections (Markdown headings, else paragraphs) and short lines
// (wrapped by width, never inside a word), and where the reading line is at a given moment for a reading speed.
// Pure, unit-tested (tests/prompter.test.ts). Renderer: src/renderer/src/Prompter.tsx.

/** 1.0× reads at this many words a minute (a calm speaking pace). */
export const BASE_WPM = 140
export const MIN_SPEED = 0.5
export const MAX_SPEED = 3
/** A line with hardly any words still stays a moment. */
const MIN_LINE_S = 0.5

export type PrompterLine = { text: string; section: number; words: number }
/** Lines `start` (inclusive) to `end` (exclusive). */
export type PrompterSection = { title: string; start: number; end: number }
export type Script = { sections: PrompterSection[]; lines: PrompterLine[] }

/** Markdown marks off one line: emphasis, code, links (their words), list and quote markers, tags. */
export function stripMarkdown(line: string): string {
  return line
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/`+([^`]*)`+/g, '$1')
    .replace(/^\s{0,3}>\s?/, '')
    .replace(/^\s*(?:[-*+•]|\d{1,3}[.)])\s+(?:\[[ xX]\]\s+)?/, '')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[^*\w])\*(?=\S)([^*\n]*?\S)\*(?!\*)/g, '$1$2')
    .replace(/(^|[^_\w])_(?=\S)([^_\n]*?\S)_(?!\w)/g, '$1$2')
    .replace(/~~(.+?)~~/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

const HEADING = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/
const RULE = /^\s{0,3}(?:[-*_]\s*){3,}$/

/**
 * Words into lines no wider than `max` (as `measure` counts: characters by default, pixels in the renderer). A word
 * is never broken: one longer than a line sits on a line of its own.
 */
export function wrapText(text: string, max: number, measure: (s: string) => number = (s) => s.length): string[] {
  const words = text.split(/\s+/).filter(Boolean)
  const out: string[] = []
  let cur = ''
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w
    if (cur && measure(next) > max) {
      out.push(cur)
      cur = w
    } else cur = next
  }
  if (cur) out.push(cur)
  return out
}

const countWords = (s: string) => s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length

/**
 * A script into sections and lines. Headings start sections (and aren't read); with none, each blank-line paragraph
 * is a section ("Part 1", "Part 2"…), or one "Script" when it's a single paragraph. Words before the first heading are
 * the "Opening". Sections with nothing to read are left out.
 */
export function parseScript(text: string, max: number, measure?: (s: string) => number): Script {
  const src = text.replace(/\r\n?/g, '\n')
  const rows = src.split('\n')
  const hasHeadings = rows.some((r) => HEADING.test(r) && stripMarkdown(r.replace(HEADING, '$1')))
  type Raw = { title: string; paras: string[][] }
  const raws: Raw[] = []
  let cur: Raw | null = null
  let para: string[] = []
  const endPara = () => {
    if (!para.length) return
    if (!cur) raws.push((cur = { title: '', paras: [] }))
    cur.paras.push(para)
    para = []
  }
  for (const row of rows) {
    const h = HEADING.exec(row)
    if (h && hasHeadings) {
      endPara()
      raws.push((cur = { title: stripMarkdown(h[1]), paras: [] }))
      continue
    }
    if (!row.trim() || RULE.test(row)) {
      endPara()
      continue
    }
    const words = stripMarkdown(row)
    if (words) para.push(words)
  }
  endPara()
  // No headings: every paragraph is its own section.
  const groups: Raw[] = hasHeadings ? raws : (raws[0]?.paras ?? []).map((p, i, all) => ({ title: all.length > 1 ? `Part ${i + 1}` : 'Script', paras: [p] }))
  const sections: PrompterSection[] = []
  const lines: PrompterLine[] = []
  for (const g of groups) {
    const start = lines.length
    for (const p of g.paras) for (const row of p) for (const l of wrapText(row, max, measure)) lines.push({ text: l, section: sections.length, words: countWords(l) })
    if (lines.length === start) continue
    sections.push({ title: g.title || 'Opening', start, end: lines.length })
  }
  return { sections, lines }
}

/** How long one line takes to read at `wpm`. */
export function lineSeconds(words: number, wpm: number): number {
  return Math.max(MIN_LINE_S, (Math.max(0, words) * 60) / Math.max(1, wpm))
}

/** Start times of every line, plus the end: `cum[i]` = seconds before line i, `cum[n]` = the whole script. */
export function timeline(lines: Pick<PrompterLine, 'words'>[], wpm: number): number[] {
  const cum = [0]
  for (const l of lines) cum.push(cum[cum.length - 1] + lineSeconds(l.words, wpm))
  return cum
}

/** Seconds into the script at position `pos` (line i is read while pos goes from i to i + 1). */
export function timeAt(pos: number, cum: number[]): number {
  const n = cum.length - 1
  if (n <= 0 || pos <= 0) return 0
  if (pos >= n) return cum[n]
  const i = Math.floor(pos)
  return cum[i] + (pos - i) * (cum[i + 1] - cum[i])
}

/** The position `t` seconds into the script (the inverse of timeAt). */
export function posAt(t: number, cum: number[]): number {
  const n = cum.length - 1
  if (n <= 0 || t <= 0) return 0
  if (t >= cum[n]) return n
  let lo = 0
  let hi = n - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (cum[mid] <= t) lo = mid
    else hi = mid - 1
  }
  const span = cum[lo + 1] - cum[lo]
  return lo + (span > 0 ? (t - cum[lo]) / span : 0)
}

/** `dt` seconds of reading later. */
export function advance(pos: number, dt: number, cum: number[]): number {
  return posAt(timeAt(pos, cum) + dt, cum)
}

/**
 * Where line i rests on the reading line: halfway through its time (it glides up across the marker while it's read),
 * so the script starts and stops with a line centred on it.
 */
export const restPos = (line: number) => line + 0.5
/** Rows scrolled for a position: line i is centred on the reading line at restPos(i). */
export const visualPos = (pos: number) => pos - 0.5
/** The furthest a script goes: its last line resting on the reading line. */
export const endPos = (lines: number) => Math.max(restPos(0), restPos(lines - 1))
export const clampPos = (pos: number, lines: number) => Math.min(endPos(lines), Math.max(restPos(0), pos))

/** The section a line is in (0 when there are none). */
export function sectionAt(sections: PrompterSection[], line: number): number {
  for (let i = sections.length - 1; i >= 0; i--) if (line >= sections[i].start) return i
  return 0
}

/** ←/→: the previous or next section's first line, resting on the reading line (stays put at either end). */
export function jumpSection(sections: PrompterSection[], pos: number, dir: -1 | 1): number {
  if (!sections.length) return pos
  const i = sectionAt(sections, Math.floor(pos))
  const j = Math.max(0, Math.min(sections.length - 1, i + dir))
  return restPos(sections[j].start)
}

/** Speeds in tenths from 0.5× to 3×. */
export function clampSpeed(x: number): number {
  if (!Number.isFinite(x)) return 1
  return Math.round(Math.min(MAX_SPEED, Math.max(MIN_SPEED, x)) * 10) / 10
}

export const stepSpeed = (speed: number, dir: -1 | 1) => clampSpeed(clampSpeed(speed) + dir * 0.1)

export const speedLabel = (speed: number) => `${clampSpeed(speed).toFixed(1)}×`

/** "about 2 min" for a script at a speed (the tooltip on the speed). */
export function readingTime(lines: Pick<PrompterLine, 'words'>[], speed: number): string {
  const s = timeline(lines, BASE_WPM * clampSpeed(speed)).at(-1) ?? 0
  return s < 60 ? `${Math.max(1, Math.round(s))} s` : `about ${Math.round(s / 60)} min`
}
