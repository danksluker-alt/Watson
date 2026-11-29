// Update checks: the latest GitHub release of Watson (public API, no token), at most once a day, at launch
// and on wake. A newer version shows a quiet card (Download opens the release's DMG or page in the browser;
// Skip hides that version). Nothing is downloaded or installed by Watson: the app isn't notarized, so the
// user installs it as they did the first time. Seam: WATSON_UPDATES_URL replaces https://api.github.com.
import { app } from 'electron'
import { newerVersion, type UpdateInfo } from '@shared/connect'
import { connectData, saveConnect } from './connectStore'
import { fetchRetry } from './tools/net'

const REPO = 'danksluker-alt/Watson'
const DAY = 86_400_000

type Release = { tag_name?: string; html_url?: string; draft?: boolean; prerelease?: boolean; body?: string; assets?: { name?: string; browser_download_url?: string }[] }

const api = () => process.env.WATSON_UPDATES_URL || 'https://api.github.com'

/** The latest release if it's newer than this Watson and not skipped; null otherwise. Throws only when forced. */
export async function checkForUpdate(force = false): Promise<UpdateInfo | null> {
  const d = connectData()
  if (!force && Date.now() - d.lastCheck < DAY) return d.latest && newerVersion(d.latest.version, app.getVersion()) && d.latest.version !== d.skipped ? d.latest : null
  try {
    const res = await fetchRetry(`${api()}/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Watson-update-check' } }, { timeoutMs: 7000, tries: 2 })
    if (res.status === 404) {
      saveConnect({ lastCheck: Date.now(), latest: null })
      console.log('[watson] update check: no releases yet')
      return null
    }
    if (!res.ok) throw new Error(`GitHub answered ${res.status}.`)
    const r = (await res.json()) as Release
    const version = String(r.tag_name ?? '').replace(/^v/i, '')
    if (!version || r.draft || r.prerelease) {
      saveConnect({ lastCheck: Date.now(), latest: null })
      return null
    }
    const dmg = r.assets?.find((a) => /\.dmg$/i.test(a.name ?? '') && /^https:\/\//.test(a.browser_download_url ?? ''))
    const page = /^https:\/\//.test(r.html_url ?? '') ? r.html_url! : `https://github.com/${REPO}/releases/latest`
    const latest: UpdateInfo = { version, url: dmg?.browser_download_url ?? page, notes: (r.body ?? '').split('\n').find((l) => l.trim())?.replace(/^[#*\-\s]+/, '').slice(0, 140) }
    saveConnect({ lastCheck: Date.now(), latest })
    const newer = newerVersion(version, app.getVersion())
    console.log(`[watson] update check: ${newer ? `${version} is available` : 'up to date'}`)
    return newer && version !== d.skipped ? latest : null
  } catch (e) {
    console.warn('[watson] update check failed')
    if (force) throw e
    return null
  }
}

export function skipUpdate() {
  const v = connectData().latest?.version
  if (v) saveConnect({ skipped: v })
}
