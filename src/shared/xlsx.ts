// Reading and filling spreadsheets (the spreadsheet tool): cells of an .xlsx sheet's XML and of a CSV, and the edits
// Watson makes. Edits change only the cells named (their style is kept); everything else in the file stays as it was.
// Pure, unit-tested.

export type Cell = { value: string; formula?: string }
export type Edit = { ref: string; value: string }

export function colIndex(letters: string): number {
  let n = 0
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}

export function colName(i: number): string {
  let s = ''
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  return s
}

/** "b4" → { col: 1, row: 4 }; null for anything that isn't one cell. */
export function parseRef(ref: string): { col: number; row: number } | null {
  const m = /^\s*\$?([A-Za-z]{1,3})\$?(\d{1,7})\s*$/.exec(ref)
  if (!m) return null
  const row = Number(m[2])
  return row >= 1 ? { col: colIndex(m[1]), row } : null
}

export const refOf = (col: number, row: number) => `${colName(col)}${row}`

const unescape = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, '&')
export const xmlEscape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const attr = (tag: string, name: string) => {
  const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag)
  return m ? unescape(m[1]) : undefined
}
const texts = (xml: string) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unescape(m[1])).join('')

/** The workbook's shared strings (each <si>, rich text joined). */
export function sharedStrings(xml: string): string[] {
  return [...xml.matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map((m) => (m[1] ? texts(m[1].replace(/<rPh\b[\s\S]*?<\/rPh>/g, '')) : ''))
}

/** Sheet names and their part paths, in the workbook's order. */
export function sheetList(workbookXml: string, relsXml: string): { name: string; path: string }[] {
  const rels = new Map<string, string>()
  for (const m of relsXml.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = attr(m[0], 'Id')
    const target = attr(m[0], 'Target')
    if (id && target) rels.set(id, target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`)
  }
  return [...workbookXml.matchAll(/<sheet\b[^>]*>/g)].map((m) => ({ name: attr(m[0], 'name') ?? '', path: rels.get(attr(m[0], 'r:id') ?? '') ?? '' })).filter((s) => s.name && s.path)
}

const CELL = /<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g
const ROW = /<row\b[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g

/** Every cell with a value: ref → its shown value (and formula). */
export function readCells(sheetXml: string, shared: string[]): Map<string, Cell> {
  const out = new Map<string, Cell>()
  let prevRow = 0
  for (const rm of sheetXml.matchAll(ROW)) {
    const rowNo = Number(attr(rm[0].slice(0, rm[0].indexOf('>') + 1), 'r') ?? prevRow + 1)
    prevRow = rowNo
    let col = -1
    for (const cm of rm[0].matchAll(CELL)) {
      const open = cm[0].slice(0, cm[0].indexOf('>') + 1)
      const r = attr(open, 'r')
      const at = r ? parseRef(r) : null
      col = at ? at.col : col + 1
      const row = at ? at.row : rowNo
      const t = attr(open, 't')
      const v = /<v>([\s\S]*?)<\/v>/.exec(cm[0])?.[1]
      const f = /<f(?:\s[^>]*)?>([\s\S]*?)<\/f>/.exec(cm[0])?.[1]
      let value = ''
      if (t === 's') value = shared[Number(v)] ?? ''
      else if (t === 'inlineStr') value = texts(/<is>([\s\S]*?)<\/is>/.exec(cm[0])?.[1] ?? '')
      else if (t === 'b') value = v === '1' ? 'TRUE' : v === '0' ? 'FALSE' : ''
      else value = v !== undefined ? unescape(v) : ''
      if (value === '' && !f) continue
      out.set(refOf(col, row), { value, ...(f ? { formula: unescape(f) } : {}) })
    }
  }
  return out
}

/** The used area as rows (row 1 first), capped, with its A1 range. */
export function grid(cells: Map<string, Cell>, maxRows = 200, maxCols = 26): { range: string; rows: string[][]; more: boolean } {
  let rows = 0
  let cols = 0
  for (const ref of cells.keys()) {
    const p = parseRef(ref)!
    rows = Math.max(rows, p.row)
    cols = Math.max(cols, p.col + 1)
  }
  const out: string[][] = []
  for (let r = 1; r <= Math.min(rows, maxRows); r++) out.push(Array.from({ length: Math.min(cols, maxCols) }, (_, c) => cells.get(refOf(c, r))?.value ?? ''))
  return { range: rows ? `A1:${refOf(cols - 1, rows)}` : '', rows: out, more: rows > maxRows || cols > maxCols }
}

/** For the model: a compact table with row numbers and column letters. */
export function tableForModel(g: { rows: string[][]; more: boolean }, cells?: Map<string, Cell>): string {
  if (!g.rows.length) return '(empty sheet)'
  const width = Math.max(...g.rows.map((r) => r.length))
  const head = `   | ${Array.from({ length: width }, (_, i) => colName(i)).join(' | ')}`
  const body = g.rows.map(
    (r, i) =>
      `${String(i + 1).padStart(3)}| ${r
        .map((v, c) => {
          const f = cells?.get(refOf(c, i + 1))?.formula
          return (f ? `${v.slice(0, 40)} (=${f.slice(0, 40)})` : v.slice(0, 60)).replace(/\s*\n\s*/g, ' ').replace(/\|/g, '/')
        })
        .join(' | ')}`,
  )
  return [head, ...body, ...(g.more ? ['(more rows or columns not shown: ask for a range)'] : [])].join('\n')
}

const NUMBER = /^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i

function cellXml(ref: string, value: string, style?: string): string {
  const s = style ? ` s="${style}"` : ''
  if (value === '') return `<c r="${ref}"${s}/>`
  if (value.startsWith('=') && value.length > 1) return `<c r="${ref}"${s}><f>${xmlEscape(value.slice(1))}</f></c>`
  // A number only when it reads back the same ("12.50", "02134" and long IDs stay text, so nothing is lost).
  if (NUMBER.test(value) && String(Number(value)) === value) return `<c r="${ref}"${s}><v>${value}</v></c>`
  const clean = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${xmlEscape(clean)}</t></is></c>`
}

/**
 * The sheet with these cells set (a value, a number, "=FORMULA", or '' to clear). A cell keeps its style; new cells
 * and rows go in their proper order; the dimension follows. Nothing else in the sheet changes.
 */
export function setCells(sheetXml: string, edits: Edit[]): string {
  const want = new Map<number, Map<number, string>>()
  for (const e of edits) {
    const p = parseRef(e.ref)
    if (!p) throw new Error(`“${e.ref}” isn’t a cell (like B4).`)
    if (!want.has(p.row)) want.set(p.row, new Map())
    want.get(p.row)!.set(p.col, e.value)
  }
  let xml = sheetXml.replace(/<sheetData\s*\/>/, '<sheetData></sheetData>')
  const start = xml.indexOf('<sheetData')
  const open = xml.indexOf('>', start) + 1
  const close = xml.indexOf('</sheetData>', open)
  if (start < 0 || close < 0) throw new Error('That sheet has no cells area I can edit.')
  type Row = { r: number; attrs: string; cells: { col: number; xml: string }[] }
  const rows: Row[] = []
  for (const rm of xml.slice(open, close).matchAll(ROW)) {
    const head = rm[0].slice(0, rm[0].indexOf('>') + 1)
    const r = Number(attr(head, 'r') ?? (rows.length ? rows[rows.length - 1].r + 1 : 1))
    const attrs = head
      .replace(/^<row\b/, '')
      .replace(/\/?>$/, '')
      .replace(/\s(r|spans)="[^"]*"/g, '')
    let col = -1
    const cells = [...rm[0].matchAll(CELL)].map((cm) => {
      const at = parseRef(attr(cm[0].slice(0, cm[0].indexOf('>') + 1), 'r') ?? '')
      col = at ? at.col : col + 1
      return { col, xml: at ? cm[0] : cm[0].replace(/^<c\b/, `<c r="${refOf(col, r)}"`) }
    })
    rows.push({ r, attrs, cells })
  }
  for (const [r, cols] of want) {
    let row = rows.find((x) => x.r === r)
    if (!row) {
      row = { r, attrs: '', cells: [] }
      rows.push(row)
    }
    for (const [col, value] of cols) {
      const i = row.cells.findIndex((c) => c.col === col)
      // A formula other cells share (or an array formula) can't be replaced without breaking them: Excel does that part.
      if (i >= 0 && /<f\b[^>]*\bt="(shared|array)"[^>]*\bref="/.test(row.cells[i].xml)) throw new Error(`${refOf(col, r)} holds a formula other cells share: change that one in Excel.`)
      const style = i >= 0 ? attr(row.cells[i].xml.slice(0, row.cells[i].xml.indexOf('>') + 1), 's') : undefined
      const next = { col, xml: cellXml(refOf(col, r), value, style) }
      if (i >= 0) row.cells[i] = next
      else row.cells.push(next)
    }
    row.cells.sort((a, b) => a.col - b.col)
  }
  rows.sort((a, b) => a.r - b.r)
  const data = rows.map((r) => (r.cells.length ? `<row r="${r.r}"${r.attrs}>${r.cells.map((c) => c.xml).join('')}</row>` : `<row r="${r.r}"${r.attrs}/>`)).join('')
  xml = xml.slice(0, open) + data + xml.slice(close)
  // The used range, so readers that trust it see the new cells.
  let maxRow = 0
  let maxCol = 0
  for (const r of rows)
    for (const c of r.cells) {
      maxRow = Math.max(maxRow, r.r)
      maxCol = Math.max(maxCol, c.col)
    }
  return maxRow ? xml.replace(/<dimension\s+ref="[^"]*"\s*\/>/, `<dimension ref="A1:${refOf(maxCol, maxRow)}"/>`) : xml
}

/** Rows appended under the last used row (from column A, or `fromCol`), as edits. */
export function appendEdits(cells: Map<string, Cell>, rows: string[][], fromCol = 0): Edit[] {
  let last = 0
  for (const ref of cells.keys()) last = Math.max(last, parseRef(ref)!.row)
  return rows.flatMap((r, i) => r.map((value, c) => ({ ref: refOf(fromCol + c, last + 1 + i), value: String(value ?? '') }))).filter((e) => e.value !== '')
}

/** "B4: 12 → 15", "C9: empty → Paid": what the OK card shows. */
export function changeLines(cells: Map<string, Cell>, edits: Edit[]): { lines: string[]; changed: number } {
  const lines: string[] = []
  for (const e of edits) {
    const was = cells.get(refOf(parseRef(e.ref)!.col, parseRef(e.ref)!.row))
    const before = was ? (was.formula ? `=${was.formula}` : was.value) : ''
    if (before === e.value) continue
    lines.push(`${e.ref.toUpperCase().replace(/\$/g, '')}: ${before === '' ? 'empty' : before.slice(0, 40)} → ${e.value === '' ? 'cleared' : e.value.slice(0, 60)}`)
  }
  return { lines, changed: lines.length }
}

// ---- CSV ----

/** How a CSV is written: its separator, line ending and byte-order mark, kept when Watson writes it back. */
export type CsvFormat = { sep: ',' | ';' | '\t'; eol: '\n' | '\r\n'; bom: boolean }
export function csvFormat(text: string): CsvFormat {
  const first = text.replace(/^\uFEFF/, '').split('\n')[0]
  const count = (c: string) => first.split(c).length - 1
  const sep = count('\t') > Math.max(count(','), count(';')) ? '\t' : count(';') > count(',') ? ';' : ','
  return { sep, eol: /\r\n/.test(text) ? '\r\n' : '\n', bom: text.startsWith('\uFEFF') }
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const sep = csvFormat(text).sep
  text = text.replace(/^\uFEFF/, '')
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"'
        i++
      } else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"' && cell === '') quoted = true
    else if (ch === sep) {
      row.push(cell)
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += ch
  }
  if (cell !== '' || row.length) {
    row.push(cell)
    rows.push(row)
  }
  return rows
}

export function csvCells(rows: string[][]): Map<string, Cell> {
  const out = new Map<string, Cell>()
  rows.forEach((r, ri) => r.forEach((v, ci) => v !== '' && out.set(refOf(ci, ri + 1), { value: v })))
  return out
}

export function writeCsv(rows: string[][], edits: Edit[], fmt: CsvFormat = { sep: ',', eol: '\n', bom: false }): string {
  const g = rows.map((r) => [...r])
  for (const e of edits) {
    const p = parseRef(e.ref)
    if (!p) throw new Error(`“${e.ref}” isn’t a cell (like B4).`)
    while (g.length < p.row) g.push([])
    const r = g[p.row - 1]
    while (r.length <= p.col) r.push('')
    r[p.col] = e.value
  }
  const width = Math.max(0, ...g.map((r) => r.length))
  const out =
    g
      .map((r) =>
        Array.from({ length: width }, (_, i) => r[i] ?? '')
          .map((v) => (v.includes(fmt.sep) || /["\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v))
          .join(fmt.sep),
      )
      .join(fmt.eol) + fmt.eol
  return fmt.bom ? `\uFEFF${out}` : out
}
