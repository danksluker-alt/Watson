// Weather from Open-Meteo (free, no API key), and wttr.in when Open-Meteo can't be reached (some networks block it).
import type { WeatherData } from '@shared/types'
import { skyLabel } from '@shared/weather'
import { fetchRetry } from './net'
import { fromWttr, type Wttr } from '@shared/wttr'

// WATSON_MOCK_DATA points every data source at a local mock server (tests only).
const GEO = process.env.WATSON_MOCK_DATA ?? 'https://geocoding-api.open-meteo.com'
const METEO = process.env.WATSON_MOCK_DATA ?? 'https://api.open-meteo.com'
// Tests never reach out to the second source.
const WTTR = process.env.WATSON_MOCK_DATA ? null : 'https://wttr.in'

/** The second source: a place name or "lat,lon". */
async function wttr(query: string, place: string, unit: 'C' | 'F'): Promise<WeatherData> {
  if (!WTTR) throw new Error('The weather service is not answering right now.')
  const res = await fetchRetry(`${WTTR}/${encodeURIComponent(query)}?format=j1`, {}, { timeoutMs: 6000, tries: 2 })
  if (!res.ok) throw new Error('The weather service is not answering right now.')
  console.log('[watson] weather from the second source (Open-Meteo unreachable)')
  return fromWttr((await res.json()) as Wttr, unit, place)
}

/** Open-Meteo gets one quick try (about 4 s) before the second source is asked: no 18 s of retries on a blocked network. */
const QUICK = { timeoutMs: 4000, tries: 1 }

type Geo = { name: string; admin1?: string; country_code?: string; latitude: number; longitude: number; timezone?: string }

export async function geocode(place: string): Promise<Geo> {
  const url = `${GEO}/v1/search?count=1&language=en&format=json&name=${encodeURIComponent(place)}`
  const res = await fetchRetry(url, {}, WTTR ? QUICK : undefined)
  if (!res.ok) throw new Error(`Couldn't look up "${place}".`)
  const json = (await res.json()) as { results?: Geo[] }
  const hit = json.results?.[0]
  if (!hit) throw new Error(`I couldn't find a place called "${place}".`)
  return hit
}

/** Where the Mac is: no geocoding needed, and the city name comes with it. */
export type Spot = { name: string; latitude: number; longitude: number }

export async function getWeather(place: string | Spot, unit: 'C' | 'F'): Promise<WeatherData> {
  let geo: Pick<Geo, 'name' | 'latitude' | 'longitude'>
  if (typeof place !== 'string') geo = place
  else {
    // "Lisbon, Portugal" geocodes badly; the first part is usually enough.
    try {
      geo = await geocode(place)
    } catch (e) {
      // Open-Meteo unreachable (not "no such place"): the second source looks the place up itself.
      // Anything but "no such place" (a blocked network gives 403 pages, resets or certificate errors too).
      if (WTTR && !/couldn't find a place/i.test(e instanceof Error ? e.message : '')) return wttr(place, place.split(',')[0].trim(), unit)
      const head = place.split(',')[0].trim()
      if (head === place) throw e
      geo = await geocode(head)
    }
  }
  const params = new URLSearchParams({
    latitude: String(geo.latitude),
    longitude: String(geo.longitude),
    current: 'temperature_2m,apparent_temperature,weather_code,wind_speed_10m,relative_humidity_2m,is_day',
    hourly: 'temperature_2m,weather_code,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    timezone: 'auto',
    forecast_days: '7',
    temperature_unit: unit === 'F' ? 'fahrenheit' : 'celsius',
    wind_speed_unit: unit === 'F' ? 'mph' : 'kmh',
  })
  const res = await fetchRetry(`${METEO}/v1/forecast?${params}`, {}, WTTR ? QUICK : undefined).catch((e: unknown) => {
    if (WTTR) return null
    throw e
  })
  if (!res || !res.ok) {
    if (WTTR) return wttr(`${geo.latitude},${geo.longitude}`, geo.name, unit)
    throw new Error('The weather service is not answering right now.')
  }
  const j = (await res.json()) as {
    current: { time: string; temperature_2m: number; apparent_temperature: number; weather_code: number; wind_speed_10m: number; relative_humidity_2m: number; is_day: number }
    hourly: { time: string[]; temperature_2m: number[]; weather_code: number[]; is_day: number[] }
    daily: { time: string[]; weather_code: number[]; temperature_2m_max: number[]; temperature_2m_min: number[]; precipitation_probability_max: (number | null)[] }
  }
  const nowIdx = Math.max(0, j.hourly.time.findIndex((t) => t >= j.current.time.slice(0, 13)))
  const hourly = j.hourly.time.slice(nowIdx, nowIdx + 12).map((t, i) => ({
    time: i === 0 ? 'Now' : formatHour(t),
    temp: Math.round(j.hourly.temperature_2m[nowIdx + i]),
    code: j.hourly.weather_code[nowIdx + i],
    isDay: j.hourly.is_day[nowIdx + i] === 1,
  }))
  const daily = j.daily.time.map((d, i) => ({
    day: i === 0 ? 'Today' : new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short' }),
    high: Math.round(j.daily.temperature_2m_max[i]),
    low: Math.round(j.daily.temperature_2m_min[i]),
    code: j.daily.weather_code[i],
    rainChance: j.daily.precipitation_probability_max[i] ?? 0,
  }))
  return {
    place: geo.name,
    unit,
    now: {
      temp: Math.round(j.current.temperature_2m),
      feelsLike: Math.round(j.current.apparent_temperature),
      code: j.current.weather_code,
      isDay: j.current.is_day === 1,
      humidity: j.current.relative_humidity_2m,
      wind: Math.round(j.current.wind_speed_10m),
    },
    today: { high: daily[0].high, low: daily[0].low, rainChance: daily[0].rainChance },
    hourly,
    daily,
  }
}

function formatHour(iso: string): string {
  const h = Number(iso.slice(11, 13))
  const suffix = h < 12 ? 'AM' : 'PM'
  return `${h % 12 === 0 ? 12 : h % 12}${suffix}`
}

/** Compact version for the model, so it can speak one sentence about it. */
export function weatherForModel(w: WeatherData) {
  return {
    place: w.place,
    now: `${w.now.temp}°${w.unit}, ${skyLabel(w.now.code, w.now.isDay)}, feels like ${w.now.feelsLike}°`,
    today: `high ${w.today.high}°, low ${w.today.low}°, ${w.today.rainChance}% chance of rain`,
    next_days: w.daily.slice(1, 4).map((d) => `${d.day} ${d.high}/${d.low} ${skyLabel(d.code)} ${d.rainChance}% rain`),
    widget: 'shown to the user already',
  }
}
