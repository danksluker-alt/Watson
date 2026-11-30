// A website widget's icon: the site's own (apple-touch-icon, then its largest <link rel=icon>, then
// /favicon.ico), fetched once per site and kept as a small data URL in userData/site-icons. Nothing but the
// site itself is asked (no favicon services). Off in tests unless WATSON_SITE_ICONS is set.
import { app } from 'electron'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { iconCandidates } from '@shared/webclips'

const MAX_BYTES = 400_000
const memo = new Map<string, Promise<string | null>>()

const folder = () => join(app.getPath('userData'), 'site-icons')
const fileFor = (origin: string) => join(folder(), `${createHash('sha1').update(origin).digest('hex').slice(0, 16)}.txt`)

async function get(url: string, ms = 5000): Promise<Response | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(ms), redirect: 'follow', headers: { Accept: 'text/html,image/*;q=0.9,*/*;q=0.5' } })
    return res.ok ? res : null
  } catch {
    return null
  }
}

/** icon: the data URL or null; reached: the site answered at all (offline misses aren't remembered). */
async function fetchIcon(origin: string): Promise<{ icon: string | null; reached: boolean }> {
  const page = await get(origin + '/')
  let reached = Boolean(page)
  const html = page && /html/i.test(page.headers.get('content-type') ?? '') ? (await page.text()).slice(0, 200_000) : ''
  for (const candidate of iconCandidates(html, page?.url || origin + '/').slice(0, 5)) {
    const res = await get(candidate)
    if (!res) continue
    reached = true
    const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
    const ok = /^image\/(png|jpeg|gif|webp|svg\+xml|x-icon|vnd\.microsoft\.icon)$/.test(type) || /\.(png|ico|svg)(\?|$)/i.test(candidate)
    if (!ok) continue
    const buf = Buffer.from(await res.arrayBuffer())
    if (!buf.length || buf.length > MAX_BYTES) continue
    const mime = type.startsWith('image/') ? type : candidate.match(/\.svg/i) ? 'image/svg+xml' : candidate.match(/\.ico/i) ? 'image/x-icon' : 'image/png'
    return { icon: `data:${mime};base64,${buf.toString('base64')}`, reached }
  }
  return { icon: null, reached }
}

/** The site's icon as a data URL, or null (none found, offline, tests). */
export function siteIcon(url: string): Promise<string | null> {
  if (process.env.WATSON_FAKE_OS && !process.env.WATSON_SITE_ICONS) return Promise.resolve(null)
  let origin: string
  try {
    const u = new URL(url)
    if (!/^https?:$/.test(u.protocol)) return Promise.resolve(null)
    origin = u.origin
  } catch {
    return Promise.resolve(null)
  }
  const known = memo.get(origin)
  if (known) return known
  const job = (async () => {
    try {
      const saved = readFileSync(fileFor(origin), 'utf8')
      if (saved) return saved === 'none' ? null : saved
    } catch {
      /* not fetched yet */
    }
    const { icon, reached } = await fetchIcon(origin)
    // A miss is remembered too (so a site without an icon isn't asked on every dashboard open), but
    // only when the site answered: offline, the next run tries again.
    if (!icon && !reached) memo.delete(origin)
    else
      try {
        mkdirSync(folder(), { recursive: true })
        writeFileSync(fileFor(origin), icon ?? 'none')
      } catch {
        /* the icon still shows this run */
      }
    return icon
  })()
  memo.set(origin, job)
  return job
}
