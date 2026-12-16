import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { groupByApp, heavyApps, parseDf, parseMemory, parsePs, parseUptimeDays, size } from '../src/shared/tuneupParse.ts'

const fx = (n: string) => fs.readFileSync(path.join(import.meta.dirname, 'fixtures/tuneup', n), 'utf8')

test('ps: processes are summed per app, helpers counted with their app', () => {
  const procs = parsePs(fx('ps.txt'))
  assert.equal(procs.length, 14)
  const apps = groupByApp(procs)
  const chrome = apps.find((a) => a.name === 'Google Chrome')!
  assert.equal(chrome.pids.length, 3)
  assert.equal(chrome.cpu, 64.6)
  assert.equal(chrome.mainPid, 1200)
  assert.equal(chrome.memMb, Math.round((820000 + 1450000 + 980000) / 1024))
  assert.ok(apps.find((a) => a.name === 'WindowServer')!.system)
  assert.ok(apps.find((a) => a.name === 'Finder')!.system)
  assert.equal(apps.find((a) => a.name === 'Docker')!.mainPid, 1500)
})

test('heavy apps: regular apps only, never Finder or Watson, the heaviest first', () => {
  const heavy = heavyApps(groupByApp(parsePs(fx('ps.txt'))))
  assert.deepEqual(heavy.map((a) => a.name), ['Google Chrome', 'Docker'])
})

test('memory: vm_stat pages, memory_pressure free percentage wins when present', () => {
  const total = 8 * 1024 ** 3
  const m = parseMemory(fx('vm_stat.txt'), total, fx('memory_pressure.txt'))
  assert.equal(m.totalGb, 8)
  assert.equal(m.freePct, 18)
  assert.equal(m.usedGb, 6.3)
  const computed = parseMemory(fx('vm_stat.txt'), total)
  assert.equal(computed.freePct, 22)
})

test('df and uptime', () => {
  const d = parseDf(fx('df.txt'))!
  assert.equal(d.freePct, 8)
  assert.equal(d.freeGb, 36.5)
  assert.equal(parseDf('garbage'), null)
  const now = Date.parse('2026-11-28T12:00:00Z')
  assert.equal(parseUptimeDays(`{ sec = ${Math.floor(now / 1000) - 9 * 86400 - 60}, usec = 0 } Thu Nov 19 11:59:00 2026`, now), 9)
  assert.equal(parseUptimeDays('nope', now), null)
})

test('sizes read well', () => {
  assert.equal(size(1.5 * 1024 ** 3), '1.5 GB')
  assert.equal(size(340 * 1024 ** 2), '340 MB')
  assert.equal(size(2048), '2 KB')
})

test('apps the user keeps are never offered; window-less apps are, minus music and calls', async () => {
  const { idleApps, isKept } = await import('../src/shared/tuneupParse.ts')
  assert.ok(isKept('Google Chrome', ['Chrome tabs']))
  assert.ok(isKept('Google Chrome', ['google chrome']))
  assert.ok(!isKept('Slack', ['Chrome']))
  const apps = groupByApp(parsePs(fx('ps.txt')))
  const idle = idleApps('Google Chrome\t0\nSlack\t0\nTextEdit\t0\nFinder\t0\n', apps, ['chrome'])
  assert.deepEqual(idle.map((a) => a.name), ['Slack']) // Chrome kept, TextEdit too small, Finder never
  assert.deepEqual(idleApps('Slack\t2\n', apps).length, 0)
  assert.ok(!heavyApps(apps.filter((a) => !isKept(a.name, ['Chrome']))).some((a) => a.name === 'Google Chrome'))
})

test('an app with windows on another desktop is never "no windows open"; browsers never are', async () => {
  const { idleApps } = await import('../src/shared/tuneupParse.ts')
  const apps = groupByApp(parsePs(fx('ps.txt')))
  // System Events said 0 for Slack and Chrome, but CoreGraphics sees Slack's window on another Space.
  assert.deepEqual(idleApps('Google Chrome\t0\nSlack\t0\n', apps, [], 'Slack\t1\n').map((a) => a.name), [])
  assert.deepEqual(idleApps('Google Chrome\t0\nSlack\t0\n', apps, [], '').map((a) => a.name), ['Slack'])
})

test('a spoken answer to the health card picks its fixes', async () => {
  const { applyFixWords, pickFixes } = await import('../src/shared/tuneupParse.ts')
  const fixes = [
    { id: 'quit_idle', kind: 'quit_idle', title: 'Quit 2 apps with no windows open', recommended: false },
    { id: 'clear_caches', kind: 'clear_caches', title: 'Clear app caches', recommended: true },
    { id: 'quit:Docker', kind: 'quit_app', app: 'Docker', title: 'Quit Docker', recommended: true },
    { id: 'restart', kind: 'restart', title: 'Restart the Mac', recommended: true },
  ]
  assert.deepEqual(applyFixWords('Yes, do it', fixes), ['clear_caches', 'quit:Docker'])
  assert.deepEqual(applyFixWords('apply them please', fixes), ['clear_caches', 'quit:Docker'])
  assert.deepEqual(applyFixWords('all of them', fixes), ['all'])
  assert.deepEqual(applyFixWords('clear the caches', fixes), ['clear_caches'])
  assert.deepEqual(applyFixWords('just quit Docker', fixes), ['quit:Docker'])
  assert.equal(applyFixWords('no, not now', fixes), null)
  assert.equal(applyFixWords('what is the weather tomorrow in Provo', fixes), null)
  assert.equal(applyFixWords('clear my calendar for tomorrow', fixes), null)
  assert.equal(applyFixWords('yes, empty the trash', fixes), null) // not on the card: the model answers
  assert.deepEqual(applyFixWords('yes please, go ahead', fixes), ['clear_caches', 'quit:Docker'])
  assert.deepEqual(pickFixes(fixes, ['all']).map((f) => f.id), ['quit_idle', 'clear_caches', 'quit:Docker'])
  assert.deepEqual(pickFixes(fixes, ['Clear app caches']).map((f) => f.id), ['clear_caches'])
})
