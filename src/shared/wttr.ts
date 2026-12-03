// A second weather source (wttr.in, free, no key) for when Open-Meteo can't be reached (some networks block it): its
// JSON ("format=j1") turned into the same WeatherData Watson's card shows. Pure, unit-tested.
import type { WeatherData } from './types'

type Hour = { time: string; tempC: string; tempF: string; weatherCode: string; chanceofrain: string }
type Day = { date: string; maxtempC: string; maxtempF: string; mintempC: string; mintempF: string; hourly: Hour[]; astronomy: { sunrise: string; sunset: string }[] }
export type Wttr = {
  current_condition: { localObsDateTime?: string; temp_C: string; temp_F: string; FeelsLikeC: string; FeelsLikeF: string; weatherCode: string; humidity: string; windspeedKmph: string; windspeedMiles: string }[]
  weather: Day[]
}

/** wttr.in's (WorldWeatherOnline) condition codes as the WMO codes the rest of Watson uses. */
export function wmoOf(code: number): number {
  if (code === 113) return 0
  if (code === 116) return 2
  if (code === 119 || code === 122) return 3
  if ([143, 248, 260].includes(code)) return 45
  if ([200, 386, 389, 392, 395].includes(code)) return 95
  if ([179, 182, 185, 281, 284, 311, 314, 317, 320, 350, 362, 365, 374, 377].includes(code)) return 66
  if ([227, 230, 335, 338, 371].includes(code)) return 75
  if ([323, 326, 329, 332, 368].includes(code)) return 71
  if ([299, 302, 305, 308, 356, 359].includes(code)) return 63
  if ([176, 263, 266, 293, 296, 353].includes(code)) return 61
  return 3
}

/** "07:32 AM" → minutes after midnight. */
const minutes = (s: string) => {
  const m = /(\d{1,2}):(\d{2})\s*(AM|PM)/i.exec(s)
  if (!m) return NaN
  return ((Number(m[1]) % 12) + (m[3].toUpperCase() === 'PM' ? 12 : 0)) * 60 + Number(m[2])
}

const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? 'AM' : 'PM'}`

export function fromWttr(j: Wttr, unit: 'C' | 'F', place: string, now = new Date()): WeatherData {
  const f = unit === 'F'
  const c = j.current_condition[0]
  const days = j.weather
  const sun = days[0]?.astronomy?.[0]
  // The place's own clock (wttr's hours and sunrise are in its time), from its last observation ("2026-12-03 08:41 PM");
  // the Mac's clock only when that's missing.
  const obs = c.localObsDateTime ? minutes(c.localObsDateTime) : NaN
  const mins = Number.isNaN(obs) ? now.getHours() * 60 + now.getMinutes() : obs
  const dayAt = (m: number) => (sun ? m >= minutes(sun.sunrise) && m < minutes(sun.sunset) : m >= 360 && m < 1140)
  // Its hours come every 3 hours ("0", "300" … "2100"): the next 12 points from now, over today and tomorrow.
  const points = days.slice(0, 2).flatMap((d, di) => d.hourly.map((h) => ({ at: di * 1440 + Number(h.time) / 100 * 60, h })))
  const ahead = points.filter((p) => p.at > mins).slice(0, 11)
  const hourly = [
    { time: 'Now', temp: Math.round(Number(f ? c.temp_F : c.temp_C)), code: wmoOf(Number(c.weatherCode)), isDay: dayAt(mins) },
    ...ahead.map((p) => ({ time: hourLabel(Math.floor((p.at % 1440) / 60)), temp: Math.round(Number(f ? p.h.tempF : p.h.tempC)), code: wmoOf(Number(p.h.weatherCode)), isDay: dayAt(p.at % 1440) })),
  ]
  const daily = days.map((d, i) => ({
    day: i === 0 ? 'Today' : new Date(`${d.date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short' }),
    high: Math.round(Number(f ? d.maxtempF : d.maxtempC)),
    low: Math.round(Number(f ? d.mintempF : d.mintempC)),
    // The day's look: its midday hour; its rain: the highest chance of any hour.
    code: wmoOf(Number((d.hourly.find((h) => h.time === '1200') ?? d.hourly[0])?.weatherCode ?? 119)),
    rainChance: Math.max(0, ...d.hourly.map((h) => Number(h.chanceofrain) || 0)),
  }))
  return {
    place,
    unit,
    now: {
      temp: Math.round(Number(f ? c.temp_F : c.temp_C)),
      feelsLike: Math.round(Number(f ? c.FeelsLikeF : c.FeelsLikeC)),
      code: wmoOf(Number(c.weatherCode)),
      isDay: dayAt(mins),
      humidity: Number(c.humidity),
      wind: Math.round(Number(f ? c.windspeedMiles : c.windspeedKmph)),
    },
    today: { high: daily[0]?.high ?? 0, low: daily[0]?.low ?? 0, rainChance: daily[0]?.rainChance ?? 0 },
    hourly,
    daily,
  }
}
