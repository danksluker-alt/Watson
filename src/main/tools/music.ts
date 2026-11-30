// Music: Spotify and Apple Music, driven by AppleScript (no account linking, no keys).
// A specific song on Spotify: Spotify's own search opens and the helper presses the top result's Play
// button (Accessibility), like a person would; if that doesn't start it, the search stays open.
import { shell } from 'electron'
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
  // Spotify, no keys: its own search, then the top result's Play button (helper `spotify.playTop`).
  // Checked afterwards: only a song that is actually playing is announced.
  const before = await nowPlaying('spotify').catch(() => null)
  // Tests never open the real Spotify.
  if (!process.env.WATSON_FAKE_OS) await shell.openExternal(`spotify:search:${encodeURIComponent(query)}`)
  const pressed = await helper?.request('spotify.playTop', { seconds: 9 }).then(() => true, () => false)
  if (pressed) {
    for (let i = 0; i < 6; i++) {
      await new Promise((r) => setTimeout(r, 500))
      const now = await nowPlaying('spotify').catch(() => null)
      if (now?.state === 'playing' && (now.title !== before?.title || before?.state !== 'playing')) return `Playing ${now.title} by ${now.artist}.`
    }
  }
  return `I opened Spotify's search for "${query}". Press play on the top result.`
}

export async function control(app: MusicApp, action: MusicAction): Promise<void> {
  const cmd = { pause: 'pause', resume: 'play', next: 'next track', previous: 'previous track', playpause: 'playpause' }[action]
  await osascript(`tell application "${APP_NAME[app]}" to ${cmd}`)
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
  const dur = Number(duration.replace(',', '.'))
  return {
    app,
    title,
    artist,
    album,
    artworkUrl: artworkUrl || undefined,
    // Spotify reports milliseconds, Music reports seconds.
    durationSec: app === 'spotify' ? dur / 1000 : dur,
    positionSec: Number(position.replace(',', '.')),
    state: state.includes('playing') ? 'playing' : 'paused',
  }
}
