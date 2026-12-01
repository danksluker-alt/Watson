// Excel and CSV files (brain tool `spreadsheet`): read a sheet as a table, and fill cells after the user's OK. The
// .xlsx is edited in place (only the changed sheet's XML is rewritten, styles kept); a copy of the file as it was goes
// to userData/backups first. A workbook open in Excel (its "~$" lock file) is never written behind Excel's back.
import fs from 'node:fs'
import path from 'node:path'
import { appendEdits, changeLines, csvFormat, parseRef, csvCells, grid, parseCsv, readCells, refOf, setCells, sharedStrings, sheetList, tableForModel, writeCsv, type Cell, type Edit } from '../shared/xlsx.ts'
import { readZip, writeZip, type ZipEntry } from './zip.ts'

export type Sheet = { file: string; kind: 'xlsx' | 'csv'; sheet: string; sheets: string[]; cells: Map<string, Cell> }

const text = (e?: ZipEntry) => e?.data.toString('utf8') ?? ''

function workbook(file: string) {
  const entries = readZip(fs.readFileSync(file))
  const get = (name: string) => entries.find((e) => e.name === name)
  const sheets = sheetList(text(get('xl/workbook.xml')), text(get('xl/_rels/workbook.xml.rels')))
  if (!sheets.length) throw new Error('I couldn’t find any sheets in that workbook.')
  return { entries, get, sheets, shared: sharedStrings(text(get('xl/sharedStrings.xml'))) }
}

const pickSheet = <T extends { name: string }>(sheets: T[], name?: string): T => {
  if (!name) return sheets[0]
  const n = name.trim().toLowerCase()
  const hit = sheets.find((s) => s.name.toLowerCase() === n) ?? sheets.find((s) => s.name.toLowerCase().includes(n))
  if (!hit) throw new Error(`There's no sheet called “${name}”. Sheets: ${sheets.map((s) => s.name).join(', ')}.`)
  return hit
}

export function kindOf(file: string): 'xlsx' | 'csv' {
  const ext = path.extname(file).toLowerCase()
  if (ext === '.xlsx' || ext === '.xlsm') return 'xlsx'
  if (ext === '.csv') return 'csv'
  if (ext === '.xls') throw new Error('That’s an old .xls file: open it in Excel and save it as .xlsx, then ask again.')
  if (ext === '.numbers') throw new Error('That’s a Numbers file: in Numbers, File → Export To → Excel, then ask again (or I can type the values in while it’s open).')
  throw new Error('That isn’t a spreadsheet I can read (Excel .xlsx or .csv).')
}

/** Excel holds "~$Name.xlsx" next to a workbook while it's open. */
export const openInExcel = (file: string) =>
  fs.existsSync(path.join(path.dirname(file), `~$${path.basename(file)}`)) || fs.existsSync(path.join(path.dirname(file), `~$${path.basename(file).slice(2)}`))

export function readSheet(file: string, sheet?: string): Sheet {
  if (kindOf(file) === 'csv') {
    const rows = parseCsv(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''))
    return { file, kind: 'csv', sheet: path.basename(file), sheets: [path.basename(file)], cells: csvCells(rows) }
  }
  const wb = workbook(file)
  const s = pickSheet(wb.sheets, sheet)
  return { file, kind: 'xlsx', sheet: s.name, sheets: wb.sheets.map((x) => x.name), cells: readCells(text(wb.get(s.path)), wb.shared) }
}

export function describe(s: Sheet, maxRows = 200): string {
  const g = grid(s.cells, maxRows)
  return [
    `${path.basename(s.file)}${s.kind === 'xlsx' ? `, sheet “${s.sheet}”${s.sheets.length > 1 ? ` (sheets: ${s.sheets.join(', ')})` : ''}` : ''}${g.range ? `, used ${g.range}` : ''}:`,
    tableForModel(g, s.cells),
  ].join('\n')
}

/** The edits for a request: cells by ref, plus rows added under the last one. */
export function plannedEdits(s: Sheet, cells: Edit[] = [], appendRows: string[][] = []): Edit[] {
  const all = [...cells.map((e) => ({ ref: e.ref.toUpperCase().replace(/\$/g, ''), value: String(e.value ?? '') })), ...appendEdits(s.cells, appendRows)]
  const bad = all.find((e) => !parseRef(e.ref))
  if (bad) throw new Error(`“${bad.ref}” isn’t a cell (like B4).`)
  if (all.length > 2000) throw new Error('That’s more than 2,000 cells at once: split it up.')
  return all
}

export { changeLines }

/** Writes the edits (after the OK): a backup first, then the file. Returns the backup's path. */
export function writeSheet(s: Sheet, edits: Edit[], backupDir: string): string {
  if (s.kind === 'xlsx' && openInExcel(s.file)) throw new Error('It’s open in Excel: save and close it there first, then say “go ahead” (or I can type the values into Excel instead).')
  fs.mkdirSync(backupDir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const backup = path.join(backupDir, `${path.basename(s.file, path.extname(s.file))} ${stamp}${path.extname(s.file)}`)
  fs.copyFileSync(s.file, backup)
  if (s.kind === 'csv') {
    const raw = fs.readFileSync(s.file, 'utf8')
    fs.writeFileSync(s.file, writeCsv(parseCsv(raw), edits, csvFormat(raw)))
    return backup
  }
  const wb = workbook(s.file)
  const target = pickSheet(wb.sheets, s.sheet)
  const formulas = edits.some((e) => e.value.startsWith('='))
  const entries: ZipEntry[] = []
  for (const e of wb.entries) {
    // Excel rebuilds its calculation chain; a stale one makes it offer to "repair" the file.
    if (e.name === 'xl/calcChain.xml') continue
    let data = e.data
    if (e.name === target.path) data = Buffer.from(setCells(e.data.toString('utf8'), edits), 'utf8')
    else if (e.name === '[Content_Types].xml') data = Buffer.from(e.data.toString('utf8').replace(/<Override\b[^>]*PartName="\/xl\/calcChain\.xml"[^>]*\/>/, ''), 'utf8')
    else if (e.name === 'xl/_rels/workbook.xml.rels') data = Buffer.from(e.data.toString('utf8').replace(/<Relationship\b[^>]*Target="[^"]*calcChain\.xml"[^>]*\/>/, ''), 'utf8')
    else if (e.name === 'xl/workbook.xml' && formulas) {
      // New formulas have no cached result: Excel works them out when the file opens.
      const x = e.data.toString('utf8')
      // calcPr goes before these elements (schema order), else at the end.
      const after = /<(oleSize|customWorkbookViews|pivotCaches|smartTagPr|smartTagTypes|webPublishing|fileRecoveryPr|webPublishObjects|extLst)\b/.exec(x)
      const added = after ? x.slice(0, after.index) + '<calcPr fullCalcOnLoad="1"/>' + x.slice(after.index) : x.replace('</workbook>', '<calcPr fullCalcOnLoad="1"/></workbook>')
      data = Buffer.from(/<calcPr\b/.test(x) ? x.replace(/<calcPr\b(?![^>]*fullCalcOnLoad)/, '<calcPr fullCalcOnLoad="1"') : added, 'utf8')
    }
    entries.push({ name: e.name, data })
  }
  const tmp = `${s.file}.watson-tmp`
  fs.writeFileSync(tmp, writeZip(entries))
  fs.renameSync(tmp, s.file)
  return backup
}

/** A new minimal workbook (tests and fixtures; also "make me a spreadsheet"). */
export function newWorkbook(rows: string[][], sheet = 'Sheet1'): Buffer {
  const entry = (name: string, xml: string) => ({ name, data: Buffer.from(xml, 'utf8') })
  const blank = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1"/><sheetData/></worksheet>'
  const edits = rows.flatMap((r, ri) => r.map((value, ci) => ({ ref: refOf(ci, ri + 1), value }))).filter((e) => e.value !== '')
  return writeZip([
    entry(
      '[Content_Types].xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    ),
    entry(
      '_rels/.rels',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    ),
    entry(
      'xl/workbook.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${sheet.replace(/[&<>"]/g, '')}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    ),
    entry(
      'xl/_rels/workbook.xml.rels',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    ),
    entry('xl/worksheets/sheet1.xml', setCells(blank, edits)),
  ])
}
