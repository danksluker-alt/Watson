// Where the user is: the Mac's location (helper `location.get`, Location Services), kept for 30 min
// and refreshed after the Mac wakes. Settings → Home city overrides it; without either, a guess from
// the time zone. Only states are logged ("location ready"), never the place or coordinates.
import type { LocationInfo, WeatherData } from '@shared/types'
import { cityFromTimeZone, placeLabel, type Place } from '@shared/place'
import type { Helper } from './helper'
import { getSettings } from './settings'
import { getWeather } from './tools/weather'

const FRESH_MS = 30 * 60_000
/** After a failure, don't keep the user waiting on another 10 s attempt for a while. */
const RETRY_MS = 5 * 60_000

type Fix = { city?: string; region?: string; country?: string; countryCode?: string; lat?: number; lon?: number; timeZone?: string }

export class Locator {
  private helper: Helper | null = null
  private device: Place | null = null
  private at = 0
  private failedAt = 0
  private pending: Promise<Place | null> | null = null
  status: LocationInfo['status'] = 'unknown'
  /** The fallback was mentioned once already (in a weather answer). */
  private noted = false

  attach(helper: Helper) {
    this.helper = helper
  }

  /** The Mac woke, or the permission changed: the next request looks again. */
  invalidate() {
    this.at = 0
    this.failedAt = 0
  }

  /** Asks the Mac (at most one request at a time). */
  refresh(): Promise<Place | null> {
    if (this.pending) return this.pending
    const h = this.helper
    if (!h?.ready) return Promise.resolve(this.device)
    this.pending = h
      .request<Fix>('location.get', { timeout: 10 }, 16_000)
      .then((f) => {
        if (typeof f?.lat !== 'number' || typeof f?.lon !== 'number') throw new Error('unavailable')
        this.device = { city: f.city || '', region: f.region, country: f.country, countryCode: f.countryCode, lat: f.lat, lon: f.lon, timeZone: f.timeZone, source: 'device' }
        this.at = Date.now()
        if (this.status !== 'ready') console.log('[watson] location ready')
        this.status = 'ready'
        return this.device
      })
      .catch((e) => {
        const denied = /denied|not allowed/i.test(e instanceof Error ? e.message : String(e))
        const next = denied ? 'denied' : 'unavailable'
        if (this.status !== next) console.log(`[watson] location ${next}`)
        this.status = next
        this.failedAt = Date.now()
        // A permission taken away means the old fix shouldn't be used either.
        if (denied) this.device = null
        return this.device
      })
      .finally(() => {
        this.pending = null
      })
    return this.pending
  }

  private stale(): boolean {
    return Date.now() - this.at > FRESH_MS && Date.now() - this.failedAt > RETRY_MS
  }

  /** Right now, without waiting: override, else the last fix (refreshed in the background), else the time zone. */
  known(): Place {
    const override = getSettings().homeCity.trim()
    if (override) return { city: override, source: 'override' }
    if (this.stale()) void this.refresh()
    if (this.device && this.status === 'ready') return this.device
    return { city: cityFromTimeZone(), source: 'timezone' }
  }

  /** For weather and the like: waits for a fresh fix when the cached one is old. */
  async here(): Promise<Place> {
    const override = getSettings().homeCity.trim()
    if (override) return { city: override, source: 'override' }
    if (this.stale()) await this.refresh()
    if (this.device && this.status === 'ready') return this.device
    return { city: cityFromTimeZone(), source: 'timezone' }
  }

  /** The short line for the model's per-turn note, only when it is real (not the time-zone guess). */
  noteFor(p: Place): string {
    return p.source === 'timezone' || !p.city ? '' : `user is in ${placeLabel(p)}`
  }

  /** Once per run: the weather is for a guess, so the answer should say so briefly. */
  fallbackNote(p: Place): string | undefined {
    if (p.source !== 'timezone' || this.noted) return undefined
    this.noted = true
    const why = this.status === 'denied' ? "Location Services aren't allowed for Watson" : "the Mac's location isn't available"
    return `${why}, so this is for ${p.city} (a guess from the time zone). Say so in a few words; a city can be set in Settings.`
  }

  info(): LocationInfo {
    const p = this.known()
    return { label: p.city ? placeLabel(p) : '', source: p.source, status: this.status }
  }
}

export const locator = new Locator()

/** The weather where the user is (no city asked for): the Mac's coordinates when known, else the city. */
export async function weatherHere(unit: 'C' | 'F'): Promise<{ data: WeatherData; place: Place }> {
  const p = await locator.here()
  const w =
    typeof p.lat === 'number' && typeof p.lon === 'number'
      ? await getWeather({ name: p.city || 'Your location', latitude: p.lat, longitude: p.lon }, unit)
      : await getWeather(p.city, unit)
  return { data: { ...w, here: true }, place: p }
}
