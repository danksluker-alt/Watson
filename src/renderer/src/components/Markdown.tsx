// A small Markdown renderer that builds React elements (no innerHTML except KaTeX's own output).
// Covers what answers actually use: headings, paragraphs, lists, quotes, tables, code (with a copy
// button), math ($…$, \(…\), $$…$$, \[…\] via KaTeX, bundled with its fonts) and ```chart blocks.
// Long URLs show as small link chips (the site's name and ↗; the whole address on hover), and tables
// balance their columns, or turn into one card per row when there isn't room for them.
import katex from 'katex'
import 'katex/dist/katex.min.css'
import { Fragment, memo, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { parseChartBlock } from '@shared/freeAnswer'
import { displayOpen, readDisplay, splitMath } from '@shared/mathText'
import { BarChart, LineChart } from './Charts'
import { CopyIcon, DoneIcon } from './RichIcons'

const texCache = new Map<string, string>()

function texHtml(tex: string, display: boolean): string {
  const key = `${display ? 'D' : 'I'}${tex}`
  let html = texCache.get(key)
  if (html === undefined) {
    html = katex.renderToString(tex, { displayMode: display, throwOnError: false, strict: 'ignore', trust: false, output: 'htmlAndMathml' })
    if (texCache.size > 400) texCache.clear()
    texCache.set(key, html)
  }
  return html
}

const Tex = memo(function Tex({ tex, display }: { tex: string; display: boolean }) {
  const html = useMemo(() => texHtml(tex, display), [tex, display])
  return display ? <div className="md-math" dangerouslySetInnerHTML={{ __html: html }} /> : <span className="md-tex" dangerouslySetInnerHTML={{ __html: html }} />
})

/** The site a link goes to, for its chip: "khanacademy.org". */
export function hostOf(href: string): string {
  try {
    return new URL(href).hostname.replace(/^www\./, '')
  } catch {
    return href.replace(/^https?:\/\//, '').split(/[/?#]/)[0]
  }
}

const opener = (href: string) => (e: MouseEvent) => {
  e.preventDefault()
  window.watson.openExternal(href)
}

/** An address written out: the site's name and ↗ (the whole address on hover). */
function LinkChip({ href }: { href: string }) {
  return (
    <a className="md-chip" href={href} title={href} onClick={opener(href)}>
      <span>{hostOf(href)}</span>
      <svg width="9" height="9" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M4 2.5h5.5V8M9.2 2.8 2.8 9.2" />
      </svg>
    </a>
  )
}

const looksLikeUrl = (s: string) => /^(https?:\/\/|www\.)\S+$/i.test(s.trim())
const URL_ONLY = /^\s*(<?https?:\/\/\S+?>?|\[[^\]]+\]\(https?:\/\/[^)\s]+\))\s*$/

// Code, bold, bold, italics, [label](link), <link>, and a bare address (it ends before trailing
// punctuation: "see https://x.org.").
const INLINE = /(`[^`]+`)|(\*\*[^*]+\*\*)|(__[^_]+__)|(\*[^*\s][^*]*\*)|(\[[^\]]+\]\((https?:\/\/[^)\s]+)\))|<(https?:\/\/[^>\s]+)>|(https?:\/\/[^\s<>()[\]]*[^\s<>()[\].,;:!?'"*_])/g

function plainInline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = []
  const re = new RegExp(INLINE.source, 'g')
  let last = 0
  let m: RegExpExecArray | null
  let i = 0
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index))
    const k = `${key}-${i++}`
    if (m[1]) out.push(<code key={k}>{m[1].slice(1, -1)}</code>)
    else if (m[2]) out.push(<strong key={k}>{inline(m[2].slice(2, -2), k)}</strong>)
    else if (m[3]) out.push(<strong key={k}>{m[3].slice(2, -2)}</strong>)
    else if (m[4]) out.push(<em key={k}>{m[4].slice(1, -1)}</em>)
    else if (m[5]) {
      const label = m[5].slice(1, m[5].indexOf(']'))
      const href = m[6]
      // [https://…](https://…) is an address too: a chip, not a wall of text.
      if (looksLikeUrl(label)) out.push(<LinkChip key={k} href={href} />)
      else
        out.push(
          <a key={k} href={href} title={href} onClick={opener(href)}>
            {label}
          </a>,
        )
    } else if (m[7] || m[8]) out.push(<LinkChip key={k} href={m[7] || m[8]} />)
    last = m.index + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

/** Inline text: math first (so `*` and `_` inside formulas stay math), then bold, code and links. */
function inline(text: string, key = ''): ReactNode[] {
  // Code spans keep their dollars: split them out before looking for math.
  const parts = text.split(/(`[^`]+`)/g)
  const out: ReactNode[] = []
  parts.forEach((part, p) => {
    if (!part) return
    if (/^`[^`]+`$/.test(part)) return out.push(<code key={`${key}c${p}`}>{part.slice(1, -1)}</code>)
    splitMath(part).forEach((piece, j) => {
      const k = `${key}m${p}-${j}`
      if (piece.t === 'math') out.push(<Tex key={k} tex={piece.v} display={piece.display} />)
      else out.push(<Fragment key={k}>{plainInline(piece.v, k)}</Fragment>)
    })
  })
  return out
}

function CodeBlock({ code, lang }: { code: string; lang: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="md-code-wrap">
      <pre className="md-code" data-lang={lang || undefined}>
        <code>{code}</code>
      </pre>
      <button
        className={`md-copy${copied ? ' done' : ''}`}
        aria-label="Copy code"
        title="Copy"
        onClick={() => {
          window.watson.copyText(code)
          setCopied(true)
          setTimeout(() => setCopied(false), 1400)
        }}
      >
        {copied ? <DoneIcon size={12} /> : <CopyIcon size={12} />}
      </button>
    </div>
  )
}

function ChartFence({ src }: { src: string }) {
  const spec = useMemo(() => parseChartBlock(src), [src])
  if (!spec) return <CodeBlock code={src} lang="chart" />
  return (
    <figure className="md-chart">
      {spec.title && <figcaption>{spec.title}</figcaption>}
      {spec.type === 'bar' ? <BarChart labels={spec.labels} series={spec.series} /> : <LineChart labels={spec.labels} series={spec.series} area={spec.series.length === 1} />}
      {spec.series.length > 1 && (
        <div className="md-chart-legend">
          {spec.series.map((s, i) => (
            <span key={i}>
              <i style={{ background: ['#0A84FF', '#30D158', '#FF9F0A', '#BF5AF2', '#FF375F', '#64D2FF'][i % 6] }} />
              {s.name}
            </span>
          ))}
        </div>
      )}
    </figure>
  )
}

const LIST = /^(\s*)([-*•+]|\d+[.)])\s+/
const SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/

/** Table cells: split at `|` that isn't inside math or code. */
function cells(row: string): string[] {
  const s = row.trim().replace(/^\|/, '').replace(/\|$/, '')
  const out: string[] = []
  let cur = ''
  let math = false
  let code = false
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (c === '\\' && s[i + 1] === '|') {
      cur += '|'
      i++
      continue
    }
    if (c === '`') code = !code
    if (c === '$' && !code) math = !math
    if (c === '|' && !math && !code) {
      out.push(cur.trim())
      cur = ''
      continue
    }
    cur += c
  }
  out.push(cur.trim())
  return out
}

/** A cell as the reader sees it: link labels instead of markup, an address as its short chip. */
const visible = (c: string) =>
  c
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_, label: string, href: string) => (looksLikeUrl(label) ? `${hostOf(href)} ↗` : label))
    .replace(/<?(https?:\/\/[^\s>]+)>?/g, (_, href: string) => `${hostOf(href)} ↗`)
    .replace(/[*_`]/g, '')

type Col = { link: boolean; short: boolean; minPx: number; longText: boolean }

/** What each column holds: only links (a chip each), short values (kept on one line) or text. */
function columns(head: string[], rows: string[][]): Col[] {
  return head.map((h, j) => {
    const raw = rows.map((r) => r[j] ?? '').filter((c) => c.trim())
    const shown = raw.map(visible)
    const link = raw.length > 0 && raw.filter((c) => URL_ONLY.test(c)).length >= Math.ceil(raw.length / 2)
    const longest = Math.max(visible(h).length, ...shown.map((c) => c.length), 0)
    const avg = shown.length ? shown.reduce((a, c) => a + c.length, 0) / shown.length : 0
    const word = Math.max(0, ...[h, ...shown].flatMap((c) => c.split(/\s+/)).map((w) => w.length))
    const short = !link && longest <= 14
    // Text columns get room for a few words a line (never one word per line); a link chip ~150 px.
    const minPx = link ? 120 : short ? Math.max(56, longest * 7.4 + 26) : Math.min(260, Math.max(130, word * 7.4 + 26, avg > 40 ? 180 : 0))
    return { link, short, minPx, longText: avg > 40 }
  })
}

/**
 * A Markdown table: balanced columns (links as chips, short values on one line, text wraps at words).
 * When the space can't hold it (three or more columns), each row becomes a card: its first column
 * as the title, the rest as label and value, links at the bottom. Sideways scrolling is the last resort.
 */
function MdTable({ head, align, rows, k }: { head: string[]; align: (string | undefined)[]; rows: string[][]; k: string }) {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const cols = useMemo(() => columns(head, rows), [head, rows])
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    setWidth(el.clientWidth)
    const ro = new ResizeObserver((e) => setWidth(Math.round(e[0].contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const need = cols.reduce((a, c) => a + c.minPx, 0)
  const stacked = width > 0 && head.length >= 3 && (width < need || (cols.some((c) => c.longText) && width < 520))
  const titleCol = Math.max(0, cols.findIndex((c) => !c.link))
  const body = stacked ? (
      <div className="md-cards" data-cols={head.length}>
        {rows.map((r, ri) => {
          const links = cols.map((c, j) => (c.link && r[j]?.trim() ? j : -1)).filter((j) => j >= 0)
          return (
            <article key={ri} className="md-card">
              <div className="md-card-title">{inline(r[titleCol] ?? '', `${k}t${ri}`)}</div>
              <dl>
                {head.map((h, j) =>
                  j === titleCol || cols[j].link || !r[j]?.trim() ? null : (
                    <div key={j} className="md-card-row">
                      <dt>{inline(h, `${k}l${ri}-${j}`)}</dt>
                      <dd>{inline(r[j], `${k}v${ri}-${j}`)}</dd>
                    </div>
                  ),
                )}
              </dl>
              {links.length > 0 && <div className="md-card-links">{links.map((j) => <Fragment key={j}>{inline(r[j], `${k}k${ri}-${j}`)}</Fragment>)}</div>}
            </article>
          )
        })}
      </div>
    ) : (
    <div className="md-table">
      <table style={{ minWidth: Math.round(need) }}>
        <thead>
          <tr>
            {head.map((c, j) => (
              <th key={j} className={cols[j].link ? 'link' : cols[j].short ? 'short' : undefined} style={{ minWidth: Math.round(cols[j].minPx), ...(align[j] ? { textAlign: align[j] as 'left' } : {}) }}>
                {inline(c, `${k}h${j}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, ri) => (
            <tr key={ri}>
              {head.map((_, j) => (
                <td key={j} className={cols[j].link ? 'link' : cols[j].short ? 'short' : undefined} style={align[j] ? { textAlign: align[j] as 'left' } : undefined}>
                  {inline(r[j] ?? '', `${k}r${ri}-${j}`)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
  // The box stays put when the table turns into cards, so its width is always measured.
  return (
    <div ref={box} className="md-tbl">
      {body}
    </div>
  )
}

const isBlockStart = (l: string) => /^(```|~~~|#{1,6}\s|>\s?|\s*([-*•+]|\d+[.)])\s+)/.test(l) || Boolean(displayOpen(l)) || /^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(l)

function blocks(lines: string[], prefix: string): ReactNode[] {
  const out: ReactNode[] = []
  let i = 0
  let n = 0
  while (i < lines.length) {
    const line = lines[i]
    const key = `${prefix}${n++}`
    const fence = /^\s*(```|~~~)\s*([\w+-]*)/.exec(line)
    if (fence) {
      const mark = fence[1]
      const lang = fence[2].toLowerCase()
      const code: string[] = []
      i++
      while (i < lines.length && !lines[i].trim().startsWith(mark)) code.push(lines[i++])
      i++
      const src = code.join('\n')
      if (lang === 'chart') out.push(<ChartFence key={key} src={src} />)
      else if (lang === 'math' || lang === 'latex' || lang === 'tex' || lang === 'katex') out.push(<Tex key={key} tex={src} display />)
      else out.push(<CodeBlock key={key} code={src} lang={lang} />)
      continue
    }
    // A picture on its own line (an agent's answer can carry one): shown, never fetched by anything but the page itself.
    const img = /^\s*!\[([^\]]*)\]\((https:\/\/[^)\s]+)\)\s*$/.exec(line)
    if (img) {
      out.push(<img key={key} className="md-img" src={img[2]} alt={img[1]} loading="lazy" referrerPolicy="no-referrer" />)
      i++
      continue
    }
    const dm = readDisplay(lines, i)
    if (dm) {
      out.push(<Tex key={key} tex={dm.tex} display />)
      i = dm.next
      continue
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line)
    if (h) {
      const level = Math.min(4, h[1].length + 1)
      const Tag = `h${level}` as 'h2' | 'h3' | 'h4'
      out.push(<Tag key={key}>{inline(h[2].replace(/\s+#+\s*$/, ''), key)}</Tag>)
      i++
      continue
    }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      out.push(<hr key={key} />)
      i++
      continue
    }
    if (line.includes('|') && i + 1 < lines.length && SEP.test(lines[i + 1])) {
      const head = cells(line)
      const align = cells(lines[i + 1]).map((c) => (/^:-+:$/.test(c) ? 'center' : /-:$/.test(c) ? 'right' : undefined))
      const rows: string[][] = []
      i += 2
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) rows.push(cells(lines[i++]))
      out.push(<MdTable key={key} k={key} head={head} align={align} rows={rows} />)
      continue
    }
    if (/^>\s?/.test(line)) {
      const quote: string[] = []
      while (i < lines.length && /^>\s?/.test(lines[i])) quote.push(lines[i++].replace(/^>\s?/, ''))
      out.push(<blockquote key={key}>{blocks(quote, `${key}q`)}</blockquote>)
      continue
    }
    const lm = LIST.exec(line)
    if (lm) {
      const ordered = /\d/.test(lm[2])
      const indent = lm[1].length
      const items: string[][] = []
      const start = ordered ? Number.parseInt(lm[2], 10) : 1
      while (i < lines.length) {
        const m = LIST.exec(lines[i])
        if (m && m[1].length <= indent + 1 && /\d/.test(m[2]) === ordered) {
          items.push([lines[i].slice(m[0].length)])
          i++
          continue
        }
        // An indented line (or a nested list) continues the item; a blank line only if the list goes on.
        const cur = items[items.length - 1]
        if (lines[i].trim() && /^\s{2,}/.test(lines[i]) && cur) {
          cur.push(lines[i].replace(new RegExp(`^\\s{0,${indent + 4}}`), ''))
          i++
          continue
        }
        if (!lines[i].trim() && cur) {
          let j = i
          while (j < lines.length && !lines[j].trim()) j++
          const next = lines[j] ?? ''
          const m2 = LIST.exec(next)
          if ((m2 && m2[1].length <= indent + 1 && /\d/.test(m2[2]) === ordered) || (/^\s{2,}\S/.test(next) && !m2)) {
            if (!m2) cur.push('')
            i = j
            continue
          }
        }
        break
      }
      const List = ordered ? 'ol' : 'ul'
      out.push(
        <List key={key} {...(ordered && start !== 1 ? { start } : {})}>
          {items.map((it, j) => (
            <li key={j}>{it.length === 1 ? inline(it[0], `${key}-${j}`) : blocks(it, `${key}-${j}-`)}</li>
          ))}
        </List>,
      )
      continue
    }
    if (!line.trim()) {
      i++
      continue
    }
    const para: string[] = []
    while (i < lines.length && lines[i].trim() && (para.length === 0 || !isBlockStart(lines[i])) && !(lines[i].includes('|') && SEP.test(lines[i + 1] ?? ''))) para.push(lines[i++])
    out.push(
      <p key={key}>
        {para.map((p, j) => (
          <Fragment key={j}>
            {j > 0 && <br />}
            {inline(p.trim(), `${key}-${j}`)}
          </Fragment>
        ))}
      </p>,
    )
  }
  return out
}

export function Markdown({ text }: { text: string }) {
  const rendered = useMemo(() => blocks(String(text ?? '').replace(/\r/g, '').split('\n'), 'b'), [text])
  return <div className="md">{rendered}</div>
}
