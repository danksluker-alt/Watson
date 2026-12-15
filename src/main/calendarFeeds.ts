// Linked calendars for Today: a Google Calendar (or Outlook, iCloud…) added by its private iCal address. The address
// works like a password (anyone with it can read that calendar), so it's kept encrypted with safeStorage in
// calendar-feeds.json and never shown, logged or sent anywhere but its own server; tests keep it in memory. Fetched
// at most every 10 minutes; a failed fetch keeps the last good copy for a day.
import { app, safeStorage } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import type { CalEvent } from '@shared/types'
import { eventsBetween, feedSource, feedUrl, icsName } from '@shared/ics'
import { fetchRetry } from './tools/net'

export type FeedInfo = { id: string; name: string; color: string; source: 'google' | 'outlook' | 'icloud' | 'other' }
type Stored = FeedInfo & { enc: string }

const FRESH_MS = 10 * 60_000
const STALE_MS = 24 * 3600_000
const COLORS = ['#4285F4', '#0B8043', '#8E24AA', '#F4511E', '#039BE5', '#E67C73', '#33B679', '#F6BF26']

const testMode = () => Boolean(process.env.WATSON_FAKE_OS)
const memory: Stored[] = []

function file() {
  return path.join(app.getPath('userData'), 'calendar-feeds.json')
}

function load(): Stored[] {
  if (testMode()) return memory
  try {
    const raw = JSON.parse(fs.readFileSync(file(), 'utf8')) as Stored[]
    return Array.isArray(raw) ? raw.filter((x) => x && typeof x.id === 'string' && typeof x.enc === 'string') : []
  } catch {
    return []
  }
}

function save(list: Stored[]) {
  if (testMode()) {
    memory.splice(0, memory.length, ...list)
    return
  }
  fs.mkdirSync(app.getPath('userData'), { recursive: true })
  fs.writeFileSync(file(), JSON.stringify(list, null, 2), { mode: 0o600 })
}

const seal = (url: string) => (testMode() ? Buffer.from(url).toString('base64') : safeStorage.encryptString(url).toString('base64'))
function open(enc: string): string | null {
  try {
    return testMode() ? Buffer.from(enc, 'base64').toString('utf8') : safeStorage.decryptString(Buffer.from(enc, 'base64'))
  } catch {
    return null
  }
}

const info = (s: Stored): FeedInfo => ({ id: s.id, name: s.name, color: s.color, source: s.source })

export class CalendarFeeds {
  private cache = new Map<string, { text: string; at: number; tried: number }>()

  list(): FeedInfo[] {
    return load().map(info)
  }

  /** Checks the address really is a calendar (fetches it once), then keeps it. Errors are plain sentences. */
  async add(input: string, name?: string): Promise<FeedInfo> {
    const url = feedUrl(input)
    if (!url) throw new Error('That isn’t a calendar address. It starts with https:// (or webcal://) and usually ends in .ics.')
    if (!testMode() && !safeStorage.isEncryptionAvailable()) throw new Error('macOS encryption isn’t available yet, so Watson can’t keep the address safe. Try again in a moment.')
    const list = load()
    let text: string
    try {
      const res = await fetchRetry(url, { headers: { Accept: 'text/calendar' } }, { timeoutMs: 45_000, tries: 1 })
      if (!res.ok) throw new Error(res.status === 404 || res.status === 403 ? 'gone' : `HTTP ${res.status}`)
      text = await res.text()
    } catch (e) {
      const m = e instanceof Error ? e.message : ''
      throw new Error(
        m === 'gone' ? 'That address doesn’t open a calendar anymore. Copy it again from the calendar’s settings.' : 'Couldn’t reach that calendar. Check the address and your internet connection.',
      )
    }
    if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error('That address opens a page, not a calendar. Use the “Secret address in iCal format”.')
    const source = feedSource(url)
    const label = (name?.trim() || icsName(text) || (source === 'google' ? 'Google Calendar' : source === 'outlook' ? 'Outlook' : source === 'icloud' ? 'iCloud' : 'Calendar')).slice(0, 60)
    const sealed = seal(url)
    const same = list.find((x) => open(x.enc) === url)
    if (same) return info(same)
    const s: Stored = { id: `f${Date.now().toString(36)}`, name: label, color: COLORS[list.length % COLORS.length], source, enc: sealed }
    save([...list, s])
    this.cache.set(s.id, { text, at: Date.now(), tried: Date.now() })
    console.log(`[watson] calendar linked (${source})`)
    return info(s)
  }

  remove(id: string): void {
    save(load().filter((x) => x.id !== id))
    this.cache.delete(id)
  }

  rename(id: string, name: string, color?: string): void {
    save(load().map((x) => (x.id === id ? { ...x, ...(name.trim() ? { name: name.trim().slice(0, 60) } : {}), ...(color && /^#[0-9a-f]{6}$/i.test(color) ? { color } : {}) } : x)))
  }

  /** Fetches running now, one per calendar (a slow feed is never asked twice at once). */
  private loading = new Map<string, Promise<string | null>>()

  // A big private feed (years of a work calendar) can take Google 10–30 s to make. It used to get 10 s, twice, and
  // failed every time. Now: the last good copy answers at once while a fresh one loads in the background (45 s); with no
  // copy yet, a read waits at most 12 s and the download carries on for the next one.
  private async text(s: Stored): Promise<string | null> {
    const c = this.cache.get(s.id)
    const now = Date.now()
    if (c && c.text && now - c.at < FRESH_MS) return c.text
    const have = c && c.text && now - c.at < STALE_MS ? c.text : null
    // After a failure, wait a few minutes before trying again (the last good copy stands in).
    if (c && now - c.tried < 3 * 60_000) return have
    const job = this.loading.get(s.id) ?? this.fetchFeed(s)
    if (have) return have
    return Promise.race([job, new Promise<null>((r) => setTimeout(() => r(null), 12_000))])
  }

  private fetchFeed(s: Stored): Promise<string | null> {
    const job = (async () => {
      const url = open(s.enc)
      if (!url) return null
      const started = Date.now()
      let why = 'network'
      for (let i = 0; i < 2; i++) {
        try {
          const res = await fetch(url, { headers: { Accept: 'text/calendar' }, signal: AbortSignal.timeout(45_000) })
          if (!res.ok) {
            why = `HTTP ${res.status}`
            if (res.status < 500) break
          } else {
            const text = await res.text()
            this.cache.set(s.id, { text, at: Date.now(), tried: Date.now() })
            return text
          }
        } catch (e) {
          const m = `${e instanceof Error ? e.message : ''} ${(e as { cause?: Error })?.cause?.message ?? ''}`
          why = /timeout|aborted/i.test(m) ? 'timed out' : /ENOTFOUND|EAI_AGAIN|ENETUNREACH|ECONNREFUSED/.test(m) ? 'offline' : 'network'
        }
        if (i === 0) await new Promise((r) => setTimeout(r, 2000))
      }
      // The reason only (an HTTP status, "timed out", "offline"), never the address: it holds the calendar's private key.
      console.warn(`[watson] a linked calendar could not be read (${why}, ${Math.round((Date.now() - started) / 1000)} s)`)
      const c = this.cache.get(s.id)
      if (c) c.tried = Date.now()
      else this.cache.set(s.id, { text: '', at: 0, tried: Date.now() })
      return null
    })().finally(() => this.loading.delete(s.id))
    this.loading.set(s.id, job)
    return job
  }

  /** Events in [from, to) from every linked calendar (or the ones named), with their name and colour. */
  async events(from: number, to: number, ids?: string[]): Promise<CalEvent[]> {
    const feeds = load().filter((s) => !ids || ids.includes(s.id))
    const all = await Promise.all(
      feeds.map(async (s) => {
        const text = await this.text(s)
        if (!text) return []
        try {
          return eventsBetween(text, from, to).map((e) => ({
            title: e.title,
            start: e.start,
            end: e.end,
            allDay: e.allDay,
            calendar: s.name,
            color: s.color,
            feed: s.id,
            ...(e.location ? { location: e.location } : {}),
            ...(e.join ? { join: e.join } : {}),
          }))
        } catch {
          return []
        }
      }),
    )
    return all.flat().sort((a, b) => a.start - b.start)
  }
}
