import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { changeLines, colIndex, colName, parseCsv, parseRef, readCells, setCells, sharedStrings, sheetList, writeCsv } from '../src/shared/xlsx.ts'
import { readZip, writeZip } from '../src/main/zip.ts'
import { describe, newWorkbook, openInExcel, plannedEdits, readSheet, writeSheet } from '../src/main/spreadsheet.ts'

test('column letters and cell refs', () => {
  assert.equal(colIndex('A'), 0)
  assert.equal(colIndex('AB'), 27)
  assert.equal(colName(27), 'AB')
  assert.equal(colName(701), 'ZZ')
  assert.deepEqual(parseRef('$b$4'), { col: 1, row: 4 })
  assert.equal(parseRef('B0'), null)
  assert.equal(parseRef('budget'), null)
})

const SHEET =
  '<worksheet><dimension ref="A1:B2"/><sheetData><row r="1" spans="1:2"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s" s="3"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2" s="5"><v>12.5</v></c><c r="C2"><f>B2*2</f><v>25</v></c></row></sheetData></worksheet>'
const SHARED = '<sst><si><t>Item</t></si><si><r><t>Am</t></r><r><t>ount</t></r></si><si><t>Rent &amp; bills</t></si></sst>'

test('reads shared strings (rich text joined), numbers and formulas', () => {
  const shared = sharedStrings(SHARED)
  assert.deepEqual(shared, ['Item', 'Amount', 'Rent & bills'])
  const cells = readCells(SHEET, shared)
  assert.equal(cells.get('B1')?.value, 'Amount')
  assert.equal(cells.get('A2')?.value, 'Rent & bills')
  assert.equal(cells.get('B2')?.value, '12.5')
  assert.deepEqual(cells.get('C2'), { value: '25', formula: 'B2*2' })
})

test('sets cells in place: style kept, new cells and rows in order, dimension follows', () => {
  const xml = setCells(SHEET, [
    { ref: 'B2', value: '15' },
    { ref: 'A4', value: 'Food <weekly>' },
    { ref: 'A3', value: 'Phone' },
    { ref: 'B3', value: '=B2+1' },
    { ref: 'D1', value: 'Note' },
  ])
  assert.match(xml, /<c r="B2" s="5"><v>15<\/v><\/c>/)
  assert.match(xml, /<c r="B1" t="s" s="3">/)
  assert.ok(xml.indexOf('r="3"') < xml.indexOf('r="4"'))
  assert.match(xml, /<c r="A4" t="inlineStr"><is><t xml:space="preserve">Food &lt;weekly&gt;<\/t><\/is><\/c>/)
  assert.match(xml, /<c r="B3"><f>B2\+1<\/f><\/c>/)
  assert.match(xml, /<c r="C2"><f>B2\*2<\/f><v>25<\/v><\/c><c r="D1"|<c r="D1" t="inlineStr">/)
  assert.ok(xml.indexOf('r="B1"') < xml.indexOf('r="D1"'))
  assert.match(xml, /<dimension ref="A1:D4"\/>/)
  assert.ok(!/spans=/.test(xml))
  const back = readCells(xml, sharedStrings(SHARED))
  assert.equal(back.get('A4')?.value, 'Food <weekly>')
  assert.equal(back.get('B2')?.value, '15')
  assert.throws(() => setCells(SHEET, [{ ref: 'Total', value: '1' }]), /isn’t a cell/)
  assert.match(setCells('<worksheet><sheetData/></worksheet>', [{ ref: 'A1', value: 'x' }]), /<sheetData><row r="1"><c r="A1"/)
})

test('sheet list follows the workbook rels', () => {
  const wb = '<workbook><sheets><sheet name="Budget" sheetId="1" r:id="rId2"/><sheet name="Q&amp;A" sheetId="2" r:id="rId1"/></sheets></workbook>'
  const rels = '<Relationships><Relationship Id="rId1" Target="worksheets/sheet2.xml"/><Relationship Id="rId2" Target="/xl/worksheets/sheet1.xml"/></Relationships>'
  assert.deepEqual(sheetList(wb, rels), [
    { name: 'Budget', path: 'xl/worksheets/sheet1.xml' },
    { name: 'Q&A', path: 'xl/worksheets/sheet2.xml' },
  ])
})

test('change lines skip cells that stay the same', () => {
  const cells = readCells(SHEET, sharedStrings(SHARED))
  assert.deepEqual(
    changeLines(cells, [
      { ref: 'b2', value: '12.5' },
      { ref: 'B2', value: '20' },
      { ref: 'C9', value: 'Paid' },
      { ref: 'C2', value: '' },
    ]),
    {
      lines: ['B2: 12.5 → 20', 'C9: empty → Paid', 'C2: =B2*2 → cleared'],
      changed: 3,
    },
  )
})

test('CSV: quotes, semicolons, write back', () => {
  assert.deepEqual(parseCsv('a,"b, c","say ""hi"""\r\n1,2,3\n'), [
    ['a', 'b, c', 'say "hi"'],
    ['1', '2', '3'],
  ])
  assert.deepEqual(parseCsv('x;y\n1;2'), [
    ['x', 'y'],
    ['1', '2'],
  ])
  assert.equal(writeCsv([['a', 'b']], [{ ref: 'C2', value: 'x, y' }]), 'a,b,\n,,"x, y"\n')
})

test('zip round trip keeps every part', () => {
  const entries = [
    { name: 'a.xml', data: Buffer.from('<a/>') },
    { name: 'dir/ü.txt', data: Buffer.from('x'.repeat(5000)) },
  ]
  const back = readZip(writeZip(entries))
  assert.deepEqual(
    back.map((e) => [e.name, e.data.toString()]),
    entries.map((e) => [e.name, e.data.toString()]),
  )
  assert.throws(() => readZip(Buffer.from('not a zip at all, sorry about that')), /readable Excel/)
})

test('a workbook: read, fill after a backup, read back; Excel lock respected; CSV too', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'watson-xlsx-'))
  const file = path.join(dir, 'Budget.xlsx')
  fs.writeFileSync(
    file,
    newWorkbook(
      [
        ['Item', 'Amount'],
        ['Rent', '1200'],
        ['Food', ''],
      ],
      'Budget',
    ),
  )
  const s = readSheet(file)
  assert.equal(s.sheet, 'Budget')
  assert.match(describe(s), /Budget\.xlsx, sheet “Budget”, used A1:B3:\n {3}\| A \| B\n {2}1\| Item \| Amount/)
  const edits = plannedEdits(s, [{ ref: 'b3', value: '450' }], [['Phone', '60']])
  assert.deepEqual(edits, [
    { ref: 'B3', value: '450' },
    { ref: 'A4', value: 'Phone' },
    { ref: 'B4', value: '60' },
  ])
  const backup = writeSheet(s, edits, path.join(dir, 'backups'))
  assert.equal(readSheet(backup).cells.get('B3'), undefined)
  const after = readSheet(file, 'budget')
  assert.equal(after.cells.get('B3')?.value, '450')
  assert.equal(after.cells.get('A4')?.value, 'Phone')
  fs.writeFileSync(path.join(dir, '~$Budget.xlsx'), '')
  assert.ok(openInExcel(file))
  assert.throws(() => writeSheet(after, [{ ref: 'A1', value: 'x' }], path.join(dir, 'backups')), /open in Excel/)
  assert.throws(() => readSheet(file, 'Taxes'), /no sheet called “Taxes”/)
  const csv = path.join(dir, 'list.csv')
  fs.writeFileSync(csv, 'Name,Email\nAna,ana@x.com\n')
  writeSheet(readSheet(csv), [{ ref: 'C1', value: 'Paid' }], path.join(dir, 'backups'))
  assert.equal(fs.readFileSync(csv, 'utf8'), 'Name,Email,Paid\nAna,ana@x.com,\n')
  assert.throws(() => readSheet(path.join(dir, 'x.numbers')), /Numbers file/)
})

test('review fixes: numbers keep their digits, shared formulas are refused, CSV keeps its format, rows without r', async () => {
  const { csvFormat } = await import('../src/shared/xlsx.ts')
  const xml = setCells('<worksheet><sheetData/></worksheet>', [{ ref: 'A1', value: '12.50' }, { ref: 'A2', value: '02134' }, { ref: 'A3', value: '42' }, { ref: 'A4', value: '1e400' }, { ref: 'A5', value: 'bell\u0007' }])
  const c = readCells(xml, [])
  assert.deepEqual(['A1', 'A2', 'A3', 'A4', 'A5'].map((r) => c.get(r)?.value), ['12.50', '02134', '42', '1e400', 'bell'])
  assert.match(xml, /<c r="A3"><v>42<\/v><\/c>/)
  const shared = '<worksheet><sheetData><row r="1"><c r="A1"><f t="shared" ref="A1:A3" si="0">B1*2</f><v>2</v></c></row></sheetData></worksheet>'
  assert.throws(() => setCells(shared, [{ ref: 'A1', value: '5' }]), /formula other cells share/)
  const raw = '﻿Name;Amount\r\nAna;1,5\r\n'
  assert.deepEqual(csvFormat(raw), { sep: ';', eol: '\r\n', bom: true })
  assert.equal(writeCsv(parseCsv(raw), [{ ref: 'B3', value: '2,0' }], csvFormat(raw)), '﻿Name;Amount\r\nAna;1,5\r\n;2,0\r\n')
  const noR = '<worksheet><sheetData><row><c><v>1</v></c></row><row><c><v>2</v></c></row></sheetData></worksheet>'
  assert.deepEqual([...readCells(noR, []).keys()], ['A1', 'A2'])
})
