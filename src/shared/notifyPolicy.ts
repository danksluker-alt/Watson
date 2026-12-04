// Which notifications Watson puts on the pill/notch, and for how long. macOS still shows its own banners; Watson's note
// is an extra glance, so it must earn its place. Pure, tested in tests/notifyPolicy.test.ts.
//
// Kept simple on purpose: one switch (On/Off) and a mute per app. When on:
//   shown  people writing to you (chat apps and chat sites: Google Chat, Slack, Teams, Messages, WhatsApp…), mail from
//          a person, your calendar and reminders; work chats stay longer while you're at work
//   held   (kept on Today and for "what did I miss", never popped up) system banners, ads and newsletters, websites that
//          aren't a chat or mail, anything during Do Not Disturb/Sleep, work chats during another Focus, and anything
//          while Watson is talking, listening or waiting on you
//   bursts a second note from the same place within 90 s updates the first ("Slack · 3 new · Ravi") instead of popping again

export type AlertMode = 'on' | 'off'
export type SourceKind = 'chat' | 'mail' | 'calendar' | 'system' | 'site' | 'app'
export type Source = { id: string; label: string; kind: SourceKind; work: boolean; site?: string }
export type BannerNote = { app: string; title: string; body: string }

const BROWSERS = /^(google chrome|chrome|safari|arc|microsoft edge|brave browser|firefox|opera|vivaldi|orion|dia|chromium)$/i

/** Websites that send notifications people want (by domain), with their kind. */
const SITES: Record<string, { label: string; kind: SourceKind; work?: boolean }> = {
  'chat.google.com': { label: 'Google Chat', kind: 'chat', work: true },
  'mail.google.com': { label: 'Gmail', kind: 'mail' },
  'calendar.google.com': { label: 'Google Calendar', kind: 'calendar' },
  'app.slack.com': { label: 'Slack', kind: 'chat', work: true },
  'teams.microsoft.com': { label: 'Microsoft Teams', kind: 'chat', work: true },
  'teams.live.com': { label: 'Microsoft Teams', kind: 'chat', work: true },
  'outlook.office.com': { label: 'Outlook', kind: 'mail' },
  'outlook.live.com': { label: 'Outlook', kind: 'mail' },
  'web.whatsapp.com': { label: 'WhatsApp', kind: 'chat' },
  'discord.com': { label: 'Discord', kind: 'chat' },
  'www.messenger.com': { label: 'Messenger', kind: 'chat' },
  'messenger.com': { label: 'Messenger', kind: 'chat' },
  'web.telegram.org': { label: 'Telegram', kind: 'chat' },
  'app.asana.com': { label: 'Asana', kind: 'app', work: true },
  'linear.app': { label: 'Linear', kind: 'app', work: true },
}

const APPS: Record<string, { kind: SourceKind; work?: boolean; label?: string }> = {
  'google chat': { kind: 'chat', work: true },
  slack: { kind: 'chat', work: true },
  'microsoft teams': { kind: 'chat', work: true },
  messages: { kind: 'chat' },
  whatsapp: { kind: 'chat' },
  telegram: { kind: 'chat' },
  signal: { kind: 'chat' },
  discord: { kind: 'chat' },
  messenger: { kind: 'chat' },
  facetime: { kind: 'chat' },
  mail: { kind: 'mail' },
  'microsoft outlook': { kind: 'mail', label: 'Outlook' },
  outlook: { kind: 'mail' },
  spark: { kind: 'mail' },
  airmail: { kind: 'mail' },
  calendar: { kind: 'calendar' },
  reminders: { kind: 'calendar' },
  fantastical: { kind: 'calendar' },
  clock: { kind: 'calendar' },
  'system settings': { kind: 'system' },
  'software update': { kind: 'system' },
  'app store': { kind: 'system' },
  finder: { kind: 'system' },
  'screen time': { kind: 'system' },
  'time machine': { kind: 'system' },
  'background items added': { kind: 'system' },
  'login items': { kind: 'system' },
  'tips': { kind: 'system' },
  notification: { kind: 'system' },
  'family sharing': { kind: 'system' },
}

/** The domain a browser banner names (Chrome puts the site in the subtitle, parseBanner puts it before the body). */
export function siteOf(n: BannerNote): string | null {
  const m = /\b((?:[a-z0-9-]+\.)+[a-z]{2,})(?:\/[^\s·]*)?/i.exec(`${n.body} ${n.title}`)
  return m ? m[1].toLowerCase().replace(/^www\.(?!messenger)/, '') : null
}

/** Where a banner came from: an app, or a website through a browser. */
export function sourceOf(n: BannerNote): Source {
  const app = n.app.trim()
  if (BROWSERS.test(app)) {
    const site = siteOf(n)
    const known = site ? (SITES[site] ?? SITES[`www.${site}`]) : undefined
    if (site && known) return { id: `site:${site}`, label: known.label, kind: known.kind, work: Boolean(known.work), site }
    if (site) return { id: `site:${site}`, label: site, kind: 'site', work: false, site }
    return { id: `app:${app.toLowerCase()}`, label: app, kind: 'site', work: false }
  }
  const k = APPS[app.toLowerCase()]
  return { id: `app:${app.toLowerCase()}`, label: k?.label ?? app, kind: k?.kind ?? 'app', work: Boolean(k?.work) }
}

const PROMO = /\b(sale|% ?off|deal of|deals?\b|offer|discount|coupon|promo|subscribe|limited time|free trial|upgrade (now|to)|don'?t miss|last chance|new arrivals|shop now|earn \d+ points)\b/i
const BULK_SENDER = /\b(no-?reply|newsletter|notifications?|marketing|news|digest|updates?|team)\b|@/i
const QUIET_FOCUS = /^(do not disturb|sleep|sleep mode|reduce interruptions|driving)$/i
/** A Focus that means "nothing pops up" (Do Not Disturb, Sleep, Driving…). */
export const quietFocus = (focus: string | null | undefined) => Boolean(focus && QUIET_FOCUS.test(focus))

export type Context = {
  mode: AlertMode
  muted: string[]
  /** The Focus on now (null = none). */
  focus: string | null
  /** At work: a work Focus, Today's Work view, a work event on now. */
  work: boolean
  /** Watson is talking, listening, thinking or waiting on a card. */
  busy: boolean
}

export type Decision = { show: boolean; ms: number; why: string }

/** Whether this banner pops up on the pill now, and for how long. */
export function decide(n: BannerNote, src: Source, c: Context): Decision {
  const no = (why: string): Decision => ({ show: false, ms: 0, why })
  if (c.muted.includes(src.id)) return no('muted')
  if (c.mode === 'off') return no('off')
  if (c.busy) return no('busy')
  const ms = src.kind === 'chat' ? (src.work && c.work ? 9000 : 6000) : src.kind === 'app' ? 4500 : 5500
  if (c.focus && QUIET_FOCUS.test(c.focus)) return no('quiet focus')
  if (src.kind === 'system') return no('system')
  if (src.kind === 'site') return no('website')
  const text = `${n.title} ${n.body}`
  if (PROMO.test(text)) return no('promotion')
  if (src.kind === 'mail' && BULK_SENDER.test(n.title)) return no('bulk mail')
  // Work chats during another Focus (Personal, Fitness…): held until you look.
  if (src.work && c.focus && !c.work) return no('off work')
  return { show: true, ms, why: src.kind }
}

/** A burst from one place: the note shown already is updated ("Slack · 3 new · Ravi") instead of popping again. */
export const BURST_MS = 90_000
export function burstLine(count: number, latestFrom: string): string {
  const who = latestFrom.trim().split(/\s+/)[0]
  return who ? `${count} new · ${who}` : `${count} new`
}

/** The Today card's one-line summary. */
export const MODE_LINE: Record<AlertMode, string> = {
  on: 'Messages from people and your calendar pop up for a moment. Ads, system and website noise stay here.',
  off: 'Nothing pops up. Notifications still wait here.',
}
