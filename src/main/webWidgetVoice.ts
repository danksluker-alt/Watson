// "Add my Canvas widget", "a widget for GitHub notifications", "add tesla.com to my widgets": a
// website widget added by voice. Watson puts it on the dashboard and opens its own sign-in window
// (webclips.ts) in voice mode: once the page is signed in it picks the area itself, shows "Added",
// closes and says so. Watson never types, submits or stores anything on the site.
import type { DashWidget, HomeFocus, TileSize } from '@shared/types'
import { addWidget } from '@shared/tiles'
import { CANVAS_FINDER, hostName, resolveSite } from '@shared/webclips'
import type { Dashboard } from './dashboard'
import type { WebClips } from './webclips'

type Deps = {
  dashboard: Dashboard
  webclips: WebClips
  changed: () => void
  openWindow: (opts: { quiet?: boolean; focus?: HomeFocus }) => void
  /** A new website widget also gets its card on Today. */
  onClip?: (w: DashWidget) => void
}

const same = (w: DashWidget, preset: string, url: string) => w.kind === 'web' && (preset !== 'any' ? w.params.preset === preset : hostName(w.params.url ?? '') === hostName(url))

export async function websiteWidget(d: Deps, site: string, address: string | undefined, size: TileSize | undefined, changeArea: boolean): Promise<string> {
  const r = resolveSite(site, address)
  if (!r) return `"${site}" isn't a website address Watson can open. Ask the user for the site's address.`
  const layout = d.dashboard.layout()
  const have = layout.find((w) => (r.url ? same(w, r.preset.id, r.url) : w.kind === 'web' && w.params.preset === r.preset.id))
  if (changeArea) {
    if (!have) return `There is no ${r.name} widget on the dashboard yet. Offer to add one.`
    d.webclips.open(have.id, true)
    return `Opened the ${r.name} site in Watson's window with the area picker on. Tell the user in one sentence to drag over the part they want.`
  }
  if (!r.url) {
    if (r.preset.ask?.kind === 'canvas')
      return 'Canvas needs the school\'s Canvas address. Ask in one short question which school it is (e.g. "byu" or "canvas.school.edu"). If they don\'t know, call pin_widget website again with address "find" to open Canvas\'s school finder.'
    return `${r.name} needs ${r.preset.ask?.placeholder.toLowerCase() ?? 'an address'}. Ask the user for it in one short question.`
  }
  if (have?.params.rect && have.params.url) {
    d.openWindow({ quiet: true, focus: { tab: 'today' } })
    return `The ${r.name} widget is already on Today. Say so in a few words.`
  }
  let id = have?.id
  if (!id) {
    const next = d.dashboard.save(addWidget(layout, { kind: 'web', params: { url: r.url, preset: r.preset.id, name: r.preset.id === 'any' ? r.name : '' }, size: size ?? 'medium' }))
    id = next[next.length - 1].id
    d.onClip?.(next[next.length - 1])
    d.changed()
  }
  // The dashboard comes up behind (on Today); the sign-in window opens in front of it.
  d.openWindow({ quiet: true, focus: { tab: 'today' } })
  d.webclips.open(id, false, { auto: true })
  console.log(`[watson] web widget by voice: ${r.preset.id} added, window open`)
  const finder = r.url === CANVAS_FINDER ? ' It opened on Canvas\'s school finder: they search for their school there, then sign in.' : ''
  return `Added ${r.name} to Today and opened Watson's sign-in window on ${hostName(r.url)}.${finder} Say one short sentence: they sign in there (Watson never sees the password) and you'll take it from there. If they're already signed in, it finishes by itself.`
}
