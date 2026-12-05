// An AI's real website inside its computer on the AI agents page (the agents room). Pure rules: which site a desk
// shows, which private partition holds its sign-in (a personal agent's own, so you sign in once for the notch and the
// desk), which links stay inside it, and which desk a personal agent sits at.
import { PARTNER_HOME, PARTNERS, partitionOf, type PartnerId } from './partner.ts'

/** Sign-in pages any of these sites may send you through (they stay inside the computer). */
export const AUTH_HOSTS = ['accounts.google.com', 'appleid.apple.com', 'login.microsoftonline.com', 'login.live.com', 'auth.openai.com', 'x.com', 'accounts.x.ai', 'facebook.com', 'meta.com', 'auth.meta.com']

/** The desk a personal agent sits at: Claude Duet at its own desk when the room has one, else Claude's. */
export function partnerDesk(pid: PartnerId, deskIds: string[]): string {
  if (pid === 'duet' && deskIds.includes('claude-duet')) return 'claude-duet'
  return PARTNER_HOME[pid]
}

/** The personal agent sitting at a desk, if any (the first one when two would share it). */
export function partnerAtDesk(deskId: string, partners: string[], deskIds: string[]): PartnerId | null {
  for (const p of partners) if (p in PARTNERS && partnerDesk(p as PartnerId, deskIds) === deskId) return p as PartnerId
  return null
}

const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '')
  } catch {
    return ''
  }
}
/** "claude.ai" for "claude.ai", "gemini.google.com" → "google.com", "chat.mistral.ai" → "mistral.ai". */
const family = (host: string): string => host.split('.').slice(-2).join('.')

export type DeskSite = { url: string; partition: string; host: string; partner: PartnerId | null }

/**
 * What a desk's computer shows: the personal agent's page when one sits there, else the AI's own website. The sign-in
 * lives in a personal agent's partition when its site is the same (claude.ai for Claude and Claude Duet), else in the
 * desk's own (`persist:desk-<site>`).
 */
export function deskSite(desk: { id: string; url?: string }, partners: string[], deskIds: string[]): DeskSite | null {
  const pid = partnerAtDesk(desk.id, partners, deskIds)
  const url = pid ? PARTNERS[pid].url : desk.id === 'claude-duet' ? PARTNERS.duet.url : desk.url
  if (!url || !/^https:\/\//.test(url)) return null
  const host = hostOf(url)
  const owner = pid ?? (partners.find((p) => p in PARTNERS && family(hostOf(PARTNERS[p as PartnerId].url)) === family(host)) as PartnerId | undefined) ?? null
  return { url, host, partner: pid, partition: owner ? partitionOf(owner) : `persist:desk-${family(host).replace(/[^a-z0-9.-]/g, '')}` }
}

/** A link stays inside the computer only on the site's own domain and sign-in pages (https only). */
export function staysOnDesk(site: Pick<DeskSite, 'host'>, url: string): boolean {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return false
  }
  if (u.protocol !== 'https:') return false
  const host = u.hostname.toLowerCase()
  const fam = family(site.host)
  return host === fam || host.endsWith(`.${fam}`) || AUTH_HOSTS.some((d) => host === d || host.endsWith(`.${d}`))
}

/** The address bar's words: "claude.ai", "grok.com". */
export const siteLabel = (site: Pick<DeskSite, 'host'>): string => site.host

/** Sites lay themselves out for a desktop at about this width: a smaller screen draws them a little smaller instead
 * of squeezing them into their tablet layout, so they look like the site you know. */
const DESKTOP_W = 1100
export const zoomFor = (width: number): number => Math.min(1, Math.max(0.78, Math.round((width / DESKTOP_W) * 100) / 100))
