// "My computer is slow": a local check-up (no admin rights, nothing sent anywhere) and a few fixes
// the user picks. Every fix runs only after one confirmation that lists exactly what will happen;
// a force quit needs a second one. Never touches documents or system folders: caches are only the
// contents of ~/Library/Caches folders of apps that aren't running.
import { app } from 'electron'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { HealthData, HealthFinding, HealthFix } from '@shared/types'
import { groupByApp, heavyApps, idleApps, isKept, pickFixes, parseDf, parseMemory, parsePs, parseUptimeDays, size, type AppUse } from '@shared/tuneupParse'
import { asString, osascript, runOs } from './tools/os'

/** The user's home. Tests (WATSON_FAKE_OS) get a folder in their profile, so the real one is never touched. */
export function homeDir(): string {
  if (process.env.WATSON_HOME_DIR) return process.env.WATSON_HOME_DIR
  if (process.env.WATSON_FAKE_OS) return path.join(app.getPath('userData'), 'fake-home')
  return os.homedir()
}
export const desktopDir = () => process.env.WATSON_DESKTOP_DIR || path.join(homeDir(), 'Desktop')
const trashDir = () => path.join(homeDir(), '.Trash')
const cachesDir = () => path.join(homeDir(), 'Library', 'Caches')

/** Bytes under a folder, walked for at most `budgetMs` (big caches can hold a million files). */
async function folderSize(dir: string, budgetMs = 2500): Promise<{ bytes: number; files: number; partial: boolean }> {
  const until = Date.now() + budgetMs
  let bytes = 0
  let files = 0
  const stack = [dir]
  while (stack.length) {
    if (Date.now() > until) return { bytes, files, partial: true }
    const d = stack.pop()!
    let names: fs.Dirent[]
    try {
      names = await fs.promises.readdir(d, { withFileTypes: true })
    } catch {
      continue
    }
    for (const n of names) {
      const full = path.join(d, n.name)
      if (n.isSymbolicLink()) continue
      if (n.isDirectory()) stack.push(full)
      else {
        try {
          bytes += (await fs.promises.lstat(full)).size
          files++
        } catch {
          /* gone */
        }
      }
    }
  }
  return { bytes, files, partial: false }
}

/** Cache folders that belong to Apple's own services or something running now are left alone. */
function cacheFolders(running: { name: string; bundleId: string }[], procs: AppUse[]): string[] {
  let names: string[] = []
  try {
    names = fs.readdirSync(cachesDir())
  } catch {
    return []
  }
  const live = new Set([...running.map((r) => r.bundleId.toLowerCase()), ...running.map((r) => r.name.toLowerCase()), ...procs.map((p) => p.name.toLowerCase())])
  return names.filter((n) => {
    const l = n.toLowerCase()
    if (n.startsWith('.') || l.startsWith('com.apple.') || /^(cloudkit|familycircle|homekit|geoservices|siri)/.test(l)) return false
    if ([...live].some((x) => x && (l === x || l.startsWith(`${x}.`) || l.includes(x.replace(/\s+/g, '')) && x.length > 4))) return false
    try {
      const st = fs.lstatSync(path.join(cachesDir(), n))
      return st.isDirectory() && !st.isSymbolicLink()
    } catch {
      return false
    }
  })
}

type Diagnosis = HealthData & { heavy: AppUse[]; cacheBytes: number; trashBytes: number | null; trashItems: number; keep?: string[] }
let last: Diagnosis | null = null
export const lastHealth = () => last

const run = (cmd: string, args: string[]) => runOs(cmd, args, 8000).catch(() => '')

/** Every regular app with how many windows it has open (System Events; needs Accessibility, else nothing). */
const WINDOWS_SCRIPT = `-- watson:appwindows
tell application "System Events"
  set out to ""
  repeat with p in (every process whose background only is false)
    try
      set out to out & (name of p) & tab & (count of windows of p) & linefeed
    end try
  end repeat
  return out
end tell`

/**
 * Every app that has a real window anywhere (other desktops, full screen and minimized included): CoreGraphics' window
 * list, layer 0, at least 80 pt. System Events alone misses windows on other Spaces: it once called Chrome, with four
 * windows of tabs, "an app with no windows open" and offered to quit it.
 */
const CG_WINDOWS = `// watson:cgwindows
ObjC.import('CoreGraphics')
const arr = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionAll, 0))) || []
const n = {}
for (const w of arr) { if (w.kCGWindowLayer !== 0) continue; const b = w.kCGWindowBounds || {}; if ((b.Height || 0) < 80 || (b.Width || 0) < 80) continue; n[w.kCGWindowOwnerName] = (n[w.kCGWindowOwnerName] || 0) + 1 }
Object.entries(n).map(([k, v]) => k + '\\t' + v).join('\\n')`

export async function diagnose(runningApps: () => Promise<{ name: string; bundleId: string }[]>, keep: string[] = []): Promise<Diagnosis> {
  const [ps, vm, mem, pressure, df, boot, logins, running, windows, cgWindows] = await Promise.all([
    run('/bin/ps', ['-axo', 'pid=,pcpu=,rss=,comm=']),
    run('/usr/bin/vm_stat', []),
    run('/usr/sbin/sysctl', ['-n', 'hw.memsize']),
    run('/usr/bin/memory_pressure', ['-Q']),
    run('/bin/df', ['-k', '/']),
    run('/usr/sbin/sysctl', ['-n', 'kern.boottime']),
    osascript('tell application "System Events" to get the name of every login item', 6000).catch(() => ''),
    runningApps().catch(() => []),
    osascript(WINDOWS_SCRIPT, 8000).catch(() => ''),
    // No CoreGraphics list = nobody is offered as window-less (never guess that an app's windows are gone).
    runOs('/usr/bin/osascript', ['-l', 'JavaScript', '-e', CG_WINDOWS], 8000).catch(() => null),
  ])
  const apps = groupByApp(parsePs(ps))
  const heavy = heavyApps(apps.filter((a) => !isKept(a.name, keep)))
  const idle = cgWindows === null ? [] : idleApps(windows, apps, keep, cgWindows)
  const chrome = apps.find((a) => a.name === 'Google Chrome' && !a.system)
  const memory = vm ? parseMemory(vm, Number(mem) || 0, pressure) : null
  const disk = parseDf(df)
  const upDays = parseUptimeDays(boot)
  const [trash, caches] = await Promise.all([
    folderSize(trashDir()).catch(() => null),
    (async () => {
      let total = 0
      for (const f of cacheFolders(running, apps)) total += (await folderSize(path.join(cachesDir(), f), 800)).bytes
      return total
    })(),
  ])
  let trashItems = 0
  try {
    trashItems = fs.readdirSync(trashDir()).filter((n) => n !== '.DS_Store').length
  } catch {
    /* not readable without Full Disk Access */
  }
  const findings: HealthFinding[] = []
  const fixes: HealthFix[] = []
  // Watson itself is busy answering this very request (listening, thinking, speaking): never counted as the slow-down.
  const others = apps.filter((a) => !/^(Watson|Electron)$/i.test(a.name))
  const topCpu = [...others].sort((a, b) => b.cpu - a.cpu).slice(0, 3).filter((a) => a.cpu >= 5)
  findings.push({
    id: 'cpu',
    icon: 'cpu',
    title: topCpu.length ? `Busiest: ${topCpu.map((a) => `${a.name} ${Math.round(a.cpu)}%`).join(', ')}` : 'The processor is mostly idle',
    detail: 'Processor use right now',
    level: topCpu[0]?.cpu >= 80 ? 'bad' : topCpu[0]?.cpu >= 30 ? 'warn' : 'ok',
  })
  if (memory) {
    const topMem = [...others].sort((a, b) => b.memMb - a.memMb).slice(0, 3)
    findings.push({
      id: 'memory',
      icon: 'memory',
      title: `Memory ${memory.freePct}% free (${memory.usedGb} of ${memory.totalGb} GB in use)`,
      detail: `Most: ${topMem.map((a) => `${a.name} ${(a.memMb / 1024).toFixed(1)} GB`).join(', ')}`,
      level: memory.freePct < 15 ? 'bad' : memory.freePct < 30 ? 'warn' : 'ok',
    })
  }
  if (disk) findings.push({ id: 'disk', icon: 'disk', title: `${disk.freeGb} GB free on the disk (${disk.freePct}%)`, detail: disk.freePct < 10 ? 'Very low: the Mac slows down without free space' : 'Disk space', level: disk.freePct < 10 || disk.freeGb < 15 ? 'bad' : disk.freePct < 20 ? 'warn' : 'ok' })
  if (upDays !== null) findings.push({ id: 'uptime', icon: 'uptime', title: upDays === 0 ? 'Restarted today' : `Last restart ${upDays === 1 ? 'yesterday' : `${upDays} days ago`}`, detail: upDays > 7 ? 'A restart clears out slow-downs that build up' : 'Uptime', level: upDays > 14 ? 'bad' : upDays > 7 ? 'warn' : 'ok' })
  if (trash) findings.push({ id: 'trash', icon: 'trash', title: `Trash: ${size(trash.bytes)}${trashItems ? `, ${trashItems} item${trashItems === 1 ? '' : 's'}` : ''}`, detail: 'Space the Trash still takes up', level: trash.bytes > 5 * 1024 ** 3 ? 'warn' : 'ok' })
  findings.push({ id: 'cache', icon: 'cache', title: `App caches: ${size(caches)}`, detail: 'Of apps that aren’t running; they rebuild what they need', level: caches > 3 * 1024 ** 3 ? 'warn' : 'ok' })
  const loginNames = logins.split(',').map((s) => s.trim()).filter(Boolean)
  if (loginNames.length) findings.push({ id: 'login', icon: 'login', title: `${loginNames.length} login item${loginNames.length === 1 ? '' : 's'}`, detail: loginNames.slice(0, 5).join(', '), level: loginNames.length > 8 ? 'warn' : 'ok' })

  if (idle.length) {
    const mb = idle.reduce((n, a) => n + a.memMb, 0)
    fixes.push({ id: 'quit_idle', kind: 'quit_idle', apps: idle.map((a) => a.name), title: `Quit ${idle.length === 1 ? idle[0].name : `${idle.length} apps`} with no windows open`, detail: `${idle.map((a) => a.name).join(', ')} · about ${(mb / 1024).toFixed(1)} GB · nothing you’re looking at closes`, recommended: mb >= 1500 })
  }
  // Chrome's Memory Saver puts tabs you aren't using to sleep: they stay open and come back when clicked.
  if (chrome && chrome.memMb >= 1500) fixes.push({ id: 'memory_saver', kind: 'memory_saver', app: 'Google Chrome', title: 'Let Chrome sleep tabs you aren’t using', detail: `Chrome uses ${(chrome.memMb / 1024).toFixed(1)} GB · opens Chrome’s Memory Saver switch · no tab closes`, recommended: chrome.memMb >= 3000 })
  for (const h of heavy) {
    fixes.push({ id: `quit:${h.name}`, kind: 'quit_app', app: h.name, title: `Quit ${h.name}`, detail: `${Math.round(h.cpu)}% CPU · ${(h.memMb / 1024).toFixed(1)} GB · it asks to save open work`, recommended: h.cpu >= 50 || h.memMb >= 3000 })
  }
  // Low disk: the Mac's own Storage page lists what takes the room (big files, old downloads), for the user to decide.
  if (disk && (disk.freePct < 15 || disk.freeGb < 20)) fixes.push({ id: 'storage', kind: 'open_storage', title: 'See what fills your disk', detail: `${disk.freeGb} GB free · opens the Mac’s Storage page · nothing is deleted`, recommended: disk.freePct < 10 })
  if (trash && trash.bytes > 0) fixes.push({ id: 'empty_trash', kind: 'empty_trash', title: 'Empty the Trash', detail: `Frees ${size(trash.bytes)} · can’t be undone`, recommended: trash.bytes > 1024 ** 3 })
  if (caches > 50 * 1024 ** 2) fixes.push({ id: 'clear_caches', kind: 'clear_caches', title: 'Clear app caches', detail: `About ${size(caches)} from apps that aren’t running`, recommended: caches > 1024 ** 3 })
  if (upDays !== null && upDays > 7) fixes.push({ id: 'restart', kind: 'restart', title: 'Restart the Mac', detail: `Up for ${upDays} days · asks before it restarts`, recommended: true })

  last = { id: `h${Date.now().toString(36)}`, findings, fixes, at: Date.now(), heavy, cacheBytes: caches, trashBytes: trash?.bytes ?? null, trashItems, keep }
  console.log(`[watson] mac health: ${findings.length} findings, ${fixes.length} fixes offered`)
  return last
}

export const healthBlock = (d: Diagnosis): HealthData => ({ id: d.id, findings: d.findings, fixes: d.fixes, at: d.at, done: d.done })

/** One short line for the model. */
export function healthForModel(d: Diagnosis): string {
  const bad = d.findings.filter((f) => f.level !== 'ok').map((f) => f.title)
  return JSON.stringify({
    issues: bad.length ? bad : ['nothing serious'],
    fixes_offered: d.fixes.map((f) => `${f.id}: ${f.title} (${f.detail})`),
    ...(d.keep?.length ? { left_alone: `Never offered to quit: ${d.keep.join(', ')} (the user asked).` } : {}),
    widget: 'The user sees a Mac health card and can tick fixes. Say the main cause in one or two sentences and suggest the fixes; do not list everything. When the user then says yes / do it / apply them / both / all, call mac_tuneup fix with those fix ids at once (one OK card asks them first); never say you did something you did not.',
  })
}

export type FixDeps = {
  confirm: (title: string, body: string, actionLabel: string) => Promise<boolean>
  runningApps: () => Promise<{ name: string; bundleId: string }[]>
}

async function clearCaches(deps: FixDeps): Promise<number> {
  const running = await deps.runningApps().catch(() => [])
  const apps = groupByApp(parsePs(await run('/bin/ps', ['-axo', 'pid=,pcpu=,rss=,comm='])))
  let freed = 0
  for (const f of cacheFolders(running, apps)) {
    const dir = path.join(cachesDir(), f)
    const before = (await folderSize(dir, 1500)).bytes
    for (const n of await fs.promises.readdir(dir).catch(() => [] as string[])) await fs.promises.rm(path.join(dir, n), { recursive: true, force: true }).catch(() => {})
    freed += Math.max(0, before - (await folderSize(dir, 800)).bytes)
  }
  return freed
}

async function emptyTrash(): Promise<number> {
  const before = (await folderSize(trashDir(), 3000)).bytes
  try {
    for (const n of fs.readdirSync(trashDir())) await fs.promises.rm(path.join(trashDir(), n), { recursive: true, force: true })
  } catch {
    // ~/.Trash needs Full Disk Access to read; Finder can empty it without that.
    await osascript('tell application "Finder" to empty trash', 60_000)
  }
  return Math.max(0, before - (await folderSize(trashDir(), 1500)).bytes)
}

const stillRunning = async (name: string) => groupByApp(parsePs(await run('/bin/ps', ['-axo', 'pid=,pcpu=,rss=,comm=']))).find((a) => a.name === name && !a.system)

/** The picked fixes, after one confirmation listing exactly what will happen. Returns what was done. */
export async function applyFixes(ids: string[], deps: FixDeps, onChange?: (d: Diagnosis) => void): Promise<string> {
  const d = last
  if (!d) return 'Run the check-up first.'
  const picked = pickFixes(d.fixes, ids)
  if (!picked.length) return 'None of those fixes is on the card. Nothing was done.'
  const lines = picked.filter((f) => f.kind !== 'restart' && f.kind !== 'open_storage').map((f) =>
    f.kind === 'quit_app'
      ? `• Quit ${f.app} (it asks to save open work)`
      : f.kind === 'quit_idle'
        ? `• Quit ${(f.apps ?? []).join(', ')} (no windows open; each asks to save open work)`
        : f.kind === 'memory_saver'
          ? '• Open Chrome’s Memory Saver switch in a new tab (no tab closes)'
          : f.kind === 'empty_trash'
            ? `• Empty the Trash (${size(d.trashBytes ?? 0)}). This can’t be undone.`
            : `• Clear app caches (about ${size(d.cacheBytes)}) of apps that aren’t running`,
  )
  const restart = picked.some((f) => f.kind === 'restart')
  const done: string[] = []
  if (lines.length) {
    const ok = await deps.confirm(lines.length === 1 ? lines[0].slice(2).replace(/ \(.*$/, '?').replace(/\. This.*$/, '?') : `Do these ${lines.length} things?`, lines.join('\n') + (restart ? '\nThen restart the Mac (asks again).' : ''), lines.length === 1 && picked[0].kind === 'empty_trash' ? 'Empty Trash' : 'Do it')
    if (!ok) return 'The user said no; nothing was changed.'
    for (const f of picked) {
      try {
        if (f.kind === 'clear_caches') {
          const freed = await clearCaches(deps)
          done.push(`Cleared app caches: ${size(freed)} freed`)
        } else if (f.kind === 'empty_trash') {
          const freed = await emptyTrash()
          done.push(`Emptied the Trash${freed ? `: ${size(freed)} freed` : ''}`)
        } else if (f.kind === 'quit_idle') {
          const quit: string[] = []
          for (const a of f.apps ?? []) {
            await osascript(`tell application ${asString(a)} to quit`, 15_000).catch(() => {})
            quit.push(a)
          }
          await new Promise((r) => setTimeout(r, process.env.WATSON_FAKE_OS ? 300 : 4000))
          const left: string[] = []
          for (const a of quit) if (await stillRunning(a)) left.push(a)
          const gone = quit.filter((a) => !left.includes(a))
          if (gone.length) done.push(`Quit ${gone.join(', ')}`)
          if (left.length) done.push(`${left.join(', ')} ${left.length === 1 ? 'is' : 'are'} still open (asking to save?)`)
        } else if (f.kind === 'memory_saver') {
          // A new tab on Chrome's own Performance page: the user flips Memory Saver there (Chrome has no script for it).
          await osascript('tell application "Google Chrome"\nactivate\nif (count of windows) = 0 then make new window\ntell front window to make new tab with properties {URL:"chrome://settings/performance"}\nend tell', 8000)
          done.push('Opened Chrome’s Memory Saver: turn it on there and Chrome sleeps tabs you aren’t using (they stay open)')
        } else if (f.kind === 'quit_app' && f.app) {
          await osascript(`tell application ${asString(f.app)} to quit`, 15_000).catch(() => {})
          await new Promise((r) => setTimeout(r, process.env.WATSON_FAKE_OS ? 300 : 5000))
          const left = await stillRunning(f.app)
          if (!left) done.push(`Quit ${f.app}`)
          else if (left.mainPid && (await deps.confirm(`${f.app} didn’t quit. Force quit it?`, 'Anything unsaved in it will be lost.', 'Force Quit'))) {
            await runOs('/bin/kill', ['-KILL', String(left.mainPid)])
            done.push(`Force quit ${f.app}`)
          } else done.push(`${f.app} is still open`)
        }
      } catch (e) {
        done.push(`${f.title} didn’t work`)
        console.warn('[watson] tune-up fix failed:', f.kind, e instanceof Error ? e.message.slice(0, 120) : e)
      }
    }
  }
  if (picked.some((f) => f.kind === 'open_storage')) {
    await runOs('/usr/bin/open', ['x-apple.systempreferences:com.apple.settings.Storage']).catch(() => runOs('/usr/bin/open', ['-b', 'com.apple.systempreferences']))
    done.push('Opened the Storage page: it lists what takes the room, biggest first')
  }
  if (restart) {
    const ok = await deps.confirm('Restart your Mac now?', 'Save your work first. Open apps will be asked to quit.', 'Restart')
    if (ok) {
      done.push('Restarting')
      await osascript('tell application "System Events" to restart').catch(() => {})
    } else done.push('Not restarted')
  }
  d.done = [...(d.done ?? []), ...done]
  d.fixes = d.fixes.filter((f) => !picked.includes(f))
  onChange?.(d)
  console.log(`[watson] tune-up: ${done.length} things done`)
  return done.join('. ') + '.'
}
