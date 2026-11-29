import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { applyTidy, folderFor, groupsOf, planTidy, scanDesktop, undoTidy, uniqueName, type DeskEntry } from '../src/main/desktopTidy.ts'

const NOW = new Date(2026, 10, 28, 12).getTime()
const DAY = 86_400_000
const e = (name: string, extra: Partial<DeskEntry> = {}): DeskEntry => ({ name, isDir: false, isLink: false, isAlias: false, mtimeMs: NOW - DAY, ...extra })

test('kinds of files go to their folders; folders, aliases, links and hidden files stay', () => {
  assert.equal(folderFor(e('Screenshot 2026-11-20 at 10.01.22.png')), 'Screenshots')
  assert.equal(folderFor(e('Screen Recording 2026-11-20.mov')), 'Videos')
  assert.equal(folderFor(e('holiday.HEIC')), 'Images')
  assert.equal(folderFor(e('taxes.pdf')), 'PDFs')
  assert.equal(folderFor(e('notes.md')), 'Documents')
  assert.equal(folderFor(e('Budget.numbers', { isDir: true })), 'Documents')
  assert.equal(folderFor(e('song.mp3')), 'Audio')
  assert.equal(folderFor(e('backup.tar.gz')), 'Archives')
  assert.equal(folderFor(e('script.py')), 'Code')
  assert.equal(folderFor(e('Installer.dmg')), 'Apps & Installers')
  assert.equal(folderFor(e('mystery.xyz')), 'Other')
  assert.equal(folderFor(e('Projects', { isDir: true })), null)
  assert.equal(folderFor(e('Shortcut', { isAlias: true })), null)
  assert.equal(folderFor(e('link.pdf', { isLink: true })), null)
  assert.equal(folderFor(e('.DS_Store')), null)
})

test('plan: archive old files, screenshots by month, folders counted as left', () => {
  const entries = [e('a.png'), e('Screenshot 1.png', { mtimeMs: new Date(2026, 9, 3).getTime() }), e('old.pdf', { mtimeMs: NOW - 40 * DAY }), e('Work', { isDir: true }), e('.hidden')]
  const plain = planTidy(entries, { now: NOW })
  assert.deepEqual(plain.moves, [
    { name: 'a.png', folder: 'Images' },
    { name: 'Screenshot 1.png', folder: 'Screenshots' },
    { name: 'old.pdf', folder: 'PDFs' },
  ])
  assert.equal(plain.left, 1)
  const fancy = planTidy(entries, { now: NOW, archiveDays: 30, screenshotsByMonth: true })
  assert.deepEqual(fancy.moves.map((m) => m.folder), ['Images', 'Archive', 'Archive'])
  const monthly = planTidy([e('Screenshot 1.png', { mtimeMs: new Date(2026, 9, 3).getTime() })], { now: NOW, screenshotsByMonth: true })
  assert.equal(monthly.moves[0].folder, 'Screenshots/2026-10')
  assert.deepEqual(groupsOf(plain).map((g) => [g.folder, g.count]), [['Images', 1], ['Screenshots', 1], ['PDFs', 1]])
})

test('name clashes become "name 2.ext", like Finder', () => {
  const taken = new Set(['photo.png', 'photo 2.png', 'README'])
  const t = (n: string) => taken.has(n)
  assert.equal(uniqueName(t, 'photo.png'), 'photo 3.png')
  assert.equal(uniqueName(t, 'README'), 'README 2')
  assert.equal(uniqueName(t, 'new.png'), 'new.png')
})

test('apply moves (never deletes) and undo puts everything back exactly', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'watson-tidy-'))
  const desk = path.join(root, 'Desktop')
  fs.mkdirSync(desk)
  const files = { 'photo.png': 'p1', 'Screenshot 2026-11-01 at 9.00.00.png': 's', 'report.pdf': 'r', 'notes.txt': 'n', '.secret': 'h' }
  for (const [n, c] of Object.entries(files)) fs.writeFileSync(path.join(desk, n), c)
  fs.mkdirSync(path.join(desk, 'Projects'))
  // An Images folder already holds a photo.png: the moved one becomes "photo 2.png".
  fs.mkdirSync(path.join(desk, 'Images'))
  fs.writeFileSync(path.join(desk, 'Images', 'photo.png'), 'older')
  const log = path.join(root, 'undo.json')

  const plan = planTidy(scanDesktop(desk))
  assert.equal(plan.moves.length, 4)
  const done = applyTidy(desk, plan, log, 't1')
  assert.equal(done.moves.length, 4)
  assert.equal(fs.readFileSync(path.join(desk, 'Images', 'photo 2.png'), 'utf8'), 'p1')
  assert.equal(fs.readFileSync(path.join(desk, 'Images', 'photo.png'), 'utf8'), 'older')
  assert.ok(fs.existsSync(path.join(desk, 'Screenshots', 'Screenshot 2026-11-01 at 9.00.00.png')))
  assert.ok(fs.existsSync(path.join(desk, 'PDFs', 'report.pdf')))
  assert.ok(fs.existsSync(path.join(desk, 'Documents', 'notes.txt')))
  assert.ok(fs.existsSync(path.join(desk, '.secret')) && fs.existsSync(path.join(desk, 'Projects')))
  assert.deepEqual(done.created.map((d) => path.basename(d)).sort(), ['Documents', 'PDFs', 'Screenshots'])

  const back = undoTidy(log)!
  assert.deepEqual(back, { restored: 4, renamed: 0, missing: 0 })
  for (const [n, c] of Object.entries(files)) assert.equal(fs.readFileSync(path.join(desk, n), 'utf8'), c)
  assert.equal(fs.readFileSync(path.join(desk, 'Images', 'photo.png'), 'utf8'), 'older')
  assert.deepEqual(fs.readdirSync(desk).sort(), ['.secret', 'Images', 'Projects', ...Object.keys(files).filter((n) => !n.startsWith('.'))].sort())
  assert.equal(undoTidy(log), null)
  fs.rmSync(root, { recursive: true, force: true })
})
