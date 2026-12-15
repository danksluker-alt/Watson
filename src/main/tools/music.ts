// Music: Spotify and Apple Music, driven by AppleScript (no account linking, no keys).
// A specific song on Spotify: Spotify's own search opens in the background and the helper presses the top
// result's Play button (Accessibility). Spotify is never brought to the front.
import type { MusicApp, NowPlayingData } from '@shared/types'
import { asString, osascript } from './os'
import type { Helper } from '../helper'

export type MusicKind = 'track' | 'album' | 'playlist' | 'artist'
export type MusicAction = 'pause' | 'resume' | 'next' | 'previous' | 'playpause'

const APP_NAME: Record<MusicApp, string> = { spotify: 'Spotify', music: 'Music' }

export async function play(app: MusicApp, query: string, kind: MusicKind, helper?: Helper): Promise<string> {
  if (app === 'music') {
    const field = kind === 'artist' ? 'artist' : kind === 'album' ? 'album' : 'name'
    const script =
      kind === 'playlist'
        ? `tell application "Music" to play playlist ${asString(query)}`
        : `tell application "Music"
             set hits to (every track of library playlist 1 whose ${field} contains ${asString(query)})
             if hits is {} then return "none"
             play item 1 of hits
             return (name of current track) & " by " & (artist of current track)
           end tell`
    const out = await osascript(script).catch(() => 'none')
    if (out === 'none') return `I couldn't find "${query}" in your Music library.`
    return out ? `Playing ${out}.` : `Playing ${query}.`
  }
  // Spotify, no keys: its own search, opened in the background, then the top result's Play button (helper
  // `spotify.searchPlay`). Spotify never comes to the front. Only a song that is actually playing is announced.
  const before = await nowPlaying('spotify').catch(() => null)
  const pressed = await helper
    ?.request('spotify.searchPlay', { query, seconds: 9 }, 15000)
    .then(() => true, () => false)
  if (pressed) {
    for (let i = 0; i < 8; i++) {
      await new Promise((r) => setTimeout(r, 400))
      const now = await nowPlaying('spotify').catch(() => null)
      if (now?.state === 'playing' && (now.title !== before?.title || before?.state !== 'playing')) return `Playing ${now.title} by ${now.artist}.`
    }
  }
  return `I couldn't start "${query}" in Spotify.`
}

/**
 * The app "pause", "next" or "what's playing" means when none was named: the one playing now, else one with
 * a paused track, else the user's default. Apps that aren't open are never launched to find out.
 */
export async function activeMusicApp(preferred: MusicApp): Promise<MusicApp> {
  const other: MusicApp = preferred === 'spotify' ? 'music' : 'spotify'
  const [a, b] = await Promise.all([nowPlaying(preferred).catch(() => null), nowPlaying(other).catch(() => null)])
  if (a?.state === 'playing') return preferred
  if (b?.state === 'playing') return other
  if (a) return preferred
  if (b) return other
  return preferred
}

/** Called after every control (main reads the real state back so the pill and the dashboard show what happened). */
let afterControl: ((app: MusicApp) => void) | null = null
export const onControl = (f: (app: MusicApp) => void) => {
  afterControl = f
}

export async function control(app: MusicApp, action: MusicAction): Promise<void> {
  const cmd = { pause: 'pause', resume: 'play', next: 'next track', previous: 'previous track', playpause: 'playpause' }[action]
  // Only "play" may start the app: a "tell" to an app that isn't running launches it, so pause / next / previous /
  // play-pause go only to a running one.
  const name = APP_NAME[app]
  await osascript(action === 'resume' ? `tell application "${name}" to ${cmd}` : `if application "${name}" is running then tell application "${name}" to ${cmd}`)
  afterControl?.(app)
}

export async function nowPlaying(app: MusicApp): Promise<NowPlayingData | null> {
  const name = APP_NAME[app]
  const art = app === 'spotify' ? '(artwork url of current track)' : '""'
  const out = await osascript(`
    if application "${name}" is not running then return "none"
    tell application "${name}"
      if player state is stopped then return "none"
      set d to "|"
      return (name of current track) & d & (artist of current track) & d & (album of current track) & d & ${art} & d & ((duration of current track) as text) & d & ((player position) as text) & d & ((player state) as text)
    end tell`)
  if (out === 'none' || !out.includes('|')) return null
  const [title, artist, album, artworkUrl, duration, position, state] = out.split('|')
  // "missing value" (a podcast episode still loading) is not a number: 0 = unknown, never NaN on the card.
  const num = (v: string | undefined) => { const n = Number((v ?? '').replace(',', '.')); return Number.isFinite(n) && n > 0 ? n : 0 }
  const dur = num(duration)
  return {
    app,
    title,
    artist,
    album,
    artworkUrl: artworkUrl || undefined,
    // Spotify reports milliseconds, Music reports seconds.
    durationSec: app === 'spotify' ? dur / 1000 : dur,
    positionSec: num(position),
    state: (state ?? '').includes('playing') ? 'playing' : 'paused',
  }
}

/**
 * While the user talks to Watson live, music playing in Spotify or Music is turned down a little (to 60%) so the
 * mic hears them; `unduckMusic` puts it back unless the volume was changed meanwhile ("louder" as the
 * command). Apps that aren't running are never launched. (Coucou's voice engine does the same.)
 * Returns what to restore: "spotify:<volume>;music:<volume>;".
 */
export async function duckMusic(): Promise<string> {
  const part = (app: string, key: string) => `
    if application "${app}" is running then
      tell application "${app}"
        if player state is playing then
          set v to sound volume
          if v > 8 then
            -- A short fade (about a third of a second), never a jump.
            set low to (round (v * 0.6))
            repeat with i from 1 to 8
              set sound volume to (round (v - (v - low) * i / 8))
              delay 0.04
            end repeat
            set out to out & "${key}:" & v & ";"
          end if
        end if
      end tell
    end if`
  return osascript(`set out to ""${part('Spotify', 'spotify')}${part('Music', 'music')}
    return out`).catch(() => '')
}

export async function unduckMusic(ducked: string): Promise<void> {
  const lines = [...ducked.matchAll(/(spotify|music):(\d+);/g)].map(([, key, v]) => {
    const app = key === 'spotify' ? 'Spotify' : 'Music'
    const low = Math.round(Number(v) * 0.6)
    // Only if it's still where Watson put it (the user, or the command itself, may have changed it).
    return `if application "${app}" is running then
      tell application "${app}"
        if (sound volume) is ${low} or (sound volume) is ${low - 1} or (sound volume) is ${low + 1} then
          -- Back up gently (about two thirds of a second).
          repeat with i from 1 to 12
            set sound volume to (round (${low} + (${v} - ${low}) * i / 12))
            delay 0.05
          end repeat
        end if
      end tell
    end if`
  })
  if (lines.length) await osascript(lines.join('\n')).catch(() => '')
}
