// Where the user is, as words: "Provo, Utah". Pure helpers shared by the main process and tests.

/** What the Mac's location gave (helper `location.get`), or a fallback. */
export type Place = {
  city: string
  /** State or province as the Mac names it ("UT", "Ontario"). */
  region?: string
  country?: string
  /** ISO 3166-1 alpha-2, e.g. "US". */
  countryCode?: string
  lat?: number
  lon?: number
  timeZone?: string
  /** device: Location Services; override: Settings → Home city; timezone: a guess from the Mac's time zone. */
  source: 'device' | 'override' | 'timezone'
}

/** A guess from the time zone ("America/Denver" → "Denver"). Only a last resort: Denver is not Utah. */
export function cityFromTimeZone(tz = Intl.DateTimeFormat().resolvedOptions().timeZone ?? ''): string {
  const city = tz.includes('/') ? tz.split('/').pop()!.replace(/_/g, ' ') : ''
  return city && !/^(UTC|GMT)/i.test(city) ? city : 'New York'
}

/**
 * Settings → Home city used to be filled in with the time-zone guess. A saved value equal to that
 * guess was never the user's choice, so it means "automatic" (empty).
 */
export function migrateHomeCity(saved: string | undefined, tzGuess = cityFromTimeZone()): string {
  const v = (saved ?? '').trim()
  return v && v.toLowerCase() !== tzGuess.toLowerCase() ? v : ''
}

const US_STATES: Record<string, string> = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware',
  DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa',
  KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota',
  MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey',
  NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon',
  PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah',
  VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming', PR: 'Puerto Rico',
}

/** "UT" → "Utah" in the US; other regions as given. */
export function regionName(p: Pick<Place, 'region' | 'countryCode'>): string {
  const r = (p.region ?? '').trim()
  return p.countryCode?.toUpperCase() === 'US' ? (US_STATES[r.toUpperCase()] ?? r) : r
}

/** "Provo, Utah" (US), "Toronto, Ontario", "Lisbon, Portugal" when there is no region. */
export function placeLabel(p: Place): string {
  const region = regionName(p)
  const second = region && region.toLowerCase() !== p.city.toLowerCase() ? region : (p.country ?? '')
  return second ? `${p.city}, ${second}` : p.city
}
