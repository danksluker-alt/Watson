// Reading the Mac's own tools for "my computer is slow": ps, vm_stat, memory_pressure, df, sysctl.
// Pure parsers (tested with fixture outputs); the commands themselves run in src/main/tuneup.ts.

export type Proc = { pid: number; cpu: number; rssKb: number; path: string }
/** Processes grouped by the app they belong to (helpers and renderers counted with their app). */
export type AppUse = { name: string; appPath?: string; cpu: number; memMb: number; pids: number[]; mainPid?: number; system: boolean }

/** `ps -axo pid=,pcpu=,rss=,comm=` */
export function parsePs(out: string): Proc[] {
  const procs: Proc[] = []
  for (const line of out.split('\n')) {
    const m = /^\s*(\d+)\s+([\d.,]+)\s+(\d+)\s+(.+?)\s*$/.exec(line)
    if (!m) continue
    procs.push({ pid: Number(m[1]), cpu: Number(m[2].replace(',', '.')), rssKb: Number(m[3]), path: m[4] })
  }
  return procs
}

/** Processes summed per app: the outermost ".app" in the path names it; anything else stands alone. */
export function groupByApp(procs: Proc[]): AppUse[] {
  const map = new Map<string, AppUse>()
  for (const p of procs) {
    const app = /^(.*?\/([^/]+)\.app)(?:\/|$)/.exec(p.path)
    const key = app ? app[1] : p.path
    const name = app ? app[2] : (p.path.split('/').pop() ?? p.path)
    const system = !app || /^\/System\//.test(p.path) || /^\/(usr|sbin|bin|Library\/Apple)\//.test(p.path)
    let u = map.get(key)
    if (!u) {
      u = { name, ...(app ? { appPath: app[1] } : {}), cpu: 0, memMb: 0, pids: [], system }
      map.set(key, u)
    }
    u.cpu += p.cpu
    u.memMb += p.rssKb / 1024
    u.pids.push(p.pid)
    const main = `${app?.[1]}/Contents/MacOS/`
    if (app && p.path.startsWith(main) && !p.path.slice(main.length).includes('/')) u.mainPid ??= p.pid
  }
  return [...map.values()].map((u) => ({ ...u, cpu: Math.round(u.cpu * 10) / 10, memMb: Math.round(u.memMb) }))
}

export type Memory = { totalGb: number; usedGb: number; freePct: number; swapGb?: number }

/** `vm_stat` (+ total bytes from `sysctl -n hw.memsize`, + `memory_pressure -Q` when it says a free percentage). */
export function parseMemory(vmStat: string, totalBytes: number, pressure?: string): Memory {
  const page = Number(/page size of (\d+) bytes/.exec(vmStat)?.[1] ?? 16384)
  const pages = (label: string) => Number(new RegExp(`${label}:\\s+(\\d+)`).exec(vmStat)?.[1] ?? 0)
  const used = (pages('Pages active') + pages('Pages wired down') + pages('Pages occupied by compressor')) * page
  const total = totalBytes > 0 ? totalBytes : used + (pages('Pages free') + pages('Pages inactive') + pages('Pages speculative')) * page
  const free = /free percentage:\s*(\d+)%/i.exec(pressure ?? '')
  const freePct = free ? Number(free[1]) : Math.max(0, Math.round((1 - used / total) * 100))
  const gb = (b: number) => Math.round((b / 1024 ** 3) * 10) / 10
  return { totalGb: gb(total), usedGb: gb(Math.min(used, total)), freePct }
}

export type Disk = { totalGb: number; freeGb: number; freePct: number }

/** `df -k /` */
export function parseDf(out: string): Disk | null {
  const line = out.split('\n').find((l) => /^\/dev\//.test(l) || /\s\/$/.test(l))
  if (!line) return null
  const cols = line.trim().split(/\s+/)
  const total = Number(cols[1])
  const avail = Number(cols[3])
  if (!Number.isFinite(total) || !total) return null
  const gb = (kb: number) => Math.round((kb / 1024 ** 2) * 10) / 10
  return { totalGb: gb(total), freeGb: gb(avail), freePct: Math.round((avail / total) * 100) }
}

/** `sysctl -n kern.boottime` → days since boot. */
export function parseUptimeDays(boottime: string, now = Date.now()): number | null {
  const sec = Number(/sec\s*=\s*(\d+)/.exec(boottime)?.[1])
  if (!sec) return null
  return Math.max(0, Math.floor((now - sec * 1000) / 86_400_000))
}

/** "1.2 GB", "340 MB". */
export function size(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`
  return `${Math.max(0, Math.round(bytes / 1024))} KB`
}

/** Apps that are never offered for quitting (the Mac's own, and Watson). */
const KEEP_RUNNING = /^(Finder|Dock|SystemUIServer|Watson|Electron|loginwindow|WindowServer|ControlCenter|NotificationCenter|Spotlight|Siri)$/i

/** The heavy apps worth suggesting to quit: regular apps using a lot of CPU or memory. */
export function heavyApps(apps: AppUse[], limit = 3): AppUse[] {
  return apps
    .filter((a) => !a.system && a.appPath && !KEEP_RUNNING.test(a.name) && (a.cpu >= 20 || a.memMb >= 1500))
    .sort((a, b) => b.cpu * 40 + b.memMb - (a.cpu * 40 + a.memMb))
    .slice(0, limit)
}

/** Apps the user asked to leave alone ("without closing Chrome" → Google Chrome). Loose: "chrome" matches "Google Chrome". */
export function isKept(name: string, keep: string[]): boolean {
  const n = name.toLowerCase()
  return keep.some((k) => {
    const w = k.toLowerCase().replace(/\b(tabs?|windows?|app|the|my)\b/g, '').trim()
    return !!w && (n === w || n.includes(w) || w.includes(n))
  })
}

/** Never offered as "no windows open": they work without one (music, calls, the Mac's own). */
const WINDOWLESS_OK = /^(Finder|Watson|Electron|Google Chrome|Safari|Arc|Firefox|Microsoft Edge|Brave Browser|Opera|Claude|ChatGPT|Spotify|Music|Podcasts|zoom\.us|FaceTime|Microsoft Teams|Discord|Webex|Amphetamine|1Password.*|Dropbox|Google Drive|OneDrive)$/i

/**
 * Apps open with no window, worth quitting to free memory: from System Events' "name<TAB>window count" lines and the
 * apps' memory (≥100 MB), minus kept apps and those that work without a window. Biggest first, at most 6.
 */
export function idleApps(windowLines: string, apps: AppUse[], keep: string[] = [], cgLines = ''): AppUse[] {
  const noWindows = new Set<string>()
  for (const line of windowLines.split(/\r?\n/)) {
    const [name, count] = line.split('\t')
    if (name?.trim() && Number(count) === 0) noWindows.add(name.trim().toLowerCase())
  }
  // An app CoreGraphics sees a window of (on another desktop, full screen, minimized) is never window-less.
  for (const line of cgLines.split(/\r?\n/)) {
    const [name, count] = line.split('\t')
    if (name?.trim() && Number(count) > 0) noWindows.delete(name.trim().toLowerCase())
  }
  return apps
    .filter((a) => !a.system && a.appPath && noWindows.has(a.name.toLowerCase()) && !WINDOWLESS_OK.test(a.name) && !KEEP_RUNNING.test(a.name) && !isKept(a.name, keep) && a.memMb >= 100)
    .sort((a, b) => b.memMb - a.memMb)
    .slice(0, 6)
}

/**
 * The fixes a request means: exact ids or kinds, "all"/"both"/"everything"/"recommended", or a fix's title words
 * ("clear the caches", "quit Slack"). The model sometimes says what it read on the card rather than the id.
 */
export function pickFixes<F extends { id: string; kind: string; title: string; recommended: boolean; app?: string }>(fixes: F[], ids: string[]): F[] {
  const asked = ids.map((x) => x.trim().toLowerCase()).filter(Boolean)
  if (asked.some((x) => /^(all|both|everything|all of (them|it)|do (it|them|all))$/.test(x))) return fixes.filter((f) => f.kind !== 'restart')
  if (asked.some((x) => /^(recommended|the recommended( ones)?|suggested)$/.test(x))) return fixes.filter((f) => f.recommended)
  const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !/^(the|and|with|app|apps|open)$/.test(w))
  return fixes.filter((f) => asked.some((x) => {
    if (x === f.id.toLowerCase() || x === f.kind) return true
    if (f.app && x.includes(f.app.toLowerCase())) return true
    const want = words(x)
    const have = new Set(words(f.title).map((w) => w.replace(/s$/, '')))
    return want.length > 0 && want.filter((w) => have.has(w.replace(/s$/, ''))).length >= Math.min(2, want.length)
  }))
}

/**
 * What to apply when the user answers a Mac health card in words: "yes" / "do it" / "go ahead" / "apply them" /
 * "both" = the recommended fixes (all of them when none is marked); "all of them" = all but a restart; "clear the
 * caches" / "quit Slack" = that fix. Anything else (a new request) = null.
 */
export function applyFixWords(text: string, fixes: { id: string; kind: string; title: string; recommended: boolean; app?: string }[]): string[] | null {
  const t = text.toLowerCase().replace(/[.!?,]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (!t || t.split(' ').length > 12 || /\b(don'?t|do not|no|not now|never ?mind|cancel|wait|later)\b/.test(t)) return null
  if (/\b(all of them|everything|all (the )?fixes|do (them )?all)\b/.test(t)) return ['all']
  const yes = /^(yes|yeah|yep|yup|sure|ok(ay)?|please|go ahead|do it|do that|do those|do both|both|apply (them|it|those|that|the fixes|both)|run (them|both|it|those)|fix (it|them|that)|make it faster|go for it)\b/.test(t)
  const named = pickFixes(fixes as never[], [t]) as { id: string }[]
  if (named.length && named.length < fixes.length) return named.map((f) => f.id)
  if (!yes) return null
  // More than a plain yes ("yes, clear the caches" when no cache fix is on the card): not ours to guess.
  const rest = t.replace(/^(yes|yeah|yep|yup|sure|ok(ay)?|please|go ahead|do it|do that|do those|do both|both|apply (them|it|those|that|the fixes|both)|run (them|both|it|those)|fix (it|them|that)|make it faster|go for it)\b/, '')
    .split(' ').filter((w) => w && !/^(please|now|them|it|that|those|both|thanks|thank|you|and|then|go|ahead|do|sure|yes|ok|okay|watson|sir)$/.test(w))
  if (rest.length) return null
  const rec = fixes.filter((f) => f.recommended && f.kind !== 'restart')
  return (rec.length ? rec : fixes.filter((f) => f.kind !== 'restart')).map((f) => f.id)
}
