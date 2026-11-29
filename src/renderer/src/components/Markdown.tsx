// A small Markdown renderer that builds React elements (no innerHTML except KaTeX's own output).
// Covers what answers actually use: headings, paragraphs, lists, quotes, tables, code (with a copy
// button), math ($…$, \(…\), $$…$$, \[…\] via KaTeX, bundled with its fonts) and ```chart blocks.
import katex from 'katex'
import 'katex/dist/katex.min.css'
import { Fragment, memo, useMemo, useState, type ReactNode } from 'react'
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

function plainInline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = []
  const re = /(`[^`]+`)|(\*\*[^*]+\*\*)|(__[^_]+__)|(\*[^*\s][^*]*\*)|(\[[^\]]+\]\((https?:\/\/[^)\s]+)\))/g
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
      out.push(
        <a
          key={k}
          href={href}
          onClick={(e) => {
            e.preventDefault()
            window.watson.openExternal(href)
          }}
        >
          {label}
        </a>,
      )
    }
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
      out.push(
        <div key={key} className="md-table">
          <table>
            <thead>
              <tr>
                {head.map((c, j) => (
                  <th key={j} style={align[j] ? { textAlign: align[j] } : undefined}>
                    {inline(c, `${key}h${j}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri}>
                  {head.map((_, j) => (
                    <td key={j} style={align[j] ? { textAlign: align[j] } : undefined}>
                      {inline(r[j] ?? '', `${key}r${ri}-${j}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      )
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
  const rendered = useMemo(() => blocks(text.replace(/\r/g, '').split('\n'), 'b'), [text])
  return <div className="md">{rendered}</div>
}
