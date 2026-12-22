// Web pages Watson keeps (your agents' sites, desks, website widgets) fill their own caches: the Claude Duet page alone
// once held 600 MB (402 MB HTTP cache + 205 MB code cache). Sign-ins, cookies and saved site data are never touched:
// only the rebuildable caches of a partition past LIMIT are emptied, after start and twice a day.
import { app, session } from 'electron'
import fs from 'node:fs'
import path from 'node:path'

const LIMIT = 60 * 1024 * 1024

/** Bytes under a folder (0 when it isn't there). */
function sizeOf(dir: string): number {
  let total = 0
  const walk = (d: string) => {
    let list: fs.Dirent[]
    try {
      list = fs.readdirSync(d, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of list) {
      const p = path.join(d, e.name)
      if (e.isDirectory()) walk(p)
      else
        try {
          total += fs.statSync(p).size
        } catch {}
    }
  }
  walk(dir)
  return total
}

const cacheBytes = (root: string) => sizeOf(path.join(root, 'Cache')) + sizeOf(path.join(root, 'Code Cache'))

export async function trimCaches(): Promise<void> {
  const base = app.getPath('userData')
  const parts: { ses: Electron.Session; root: string; name: string }[] = [{ ses: session.defaultSession, root: base, name: 'default' }]
  try {
    for (const name of fs.readdirSync(path.join(base, 'Partitions')))
      parts.push({ ses: session.fromPartition(`persist:${name}`), root: path.join(base, 'Partitions', name), name })
  } catch {}
  let freed = 0
  for (const p of parts) {
    const before = cacheBytes(p.root)
    if (before < LIMIT) continue
    await p.ses.clearCache().catch(() => {})
    await p.ses.clearCodeCaches({}).catch(() => {})
    freed += Math.max(0, before - cacheBytes(p.root))
  }
  if (freed) console.log(`[watson] web caches trimmed: ${Math.round(freed / 1048576)} MB freed`)
}

/** After start (once things are quiet) and every 12 h. */
export function keepCachesSmall(): void {
  if (process.env.WATSON_FAKE_OS) return
  setTimeout(() => void trimCaches(), 90_000).unref?.()
  setInterval(() => void trimCaches(), 12 * 3600_000).unref?.()
}
