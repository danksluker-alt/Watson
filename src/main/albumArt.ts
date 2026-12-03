// The cover of the song playing (or the last one played), for the toolbox's music card. Spotify gives an image
// address; Apple Music hands over the artwork's bytes, which are written to a file. Either way one small JPEG is kept
// in userData (album-art.jpg) with the song it belongs to (last-song.json), so the card shows the last cover even
// after Watson restarts or the music stops. Read by the renderer through `music:art` (a data URL), never put in the
// UI state (it would be sent with every change). Logs states only.
import { app, nativeImage, net } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import type { MusicApp } from '@shared/types'
import { asString, osascript } from './tools/os'

export type LastSong = { app: MusicApp; title: string; artist: string; art?: number }

const dir = () => app.getPath('userData')
const artFile = () => path.join(dir(), 'album-art.jpg')
const songFile = () => path.join(dir(), 'last-song.json')
const FAKE = Boolean(process.env.WATSON_FAKE_OS)

export function loadLastSong(): LastSong | null {
  try {
    const j = JSON.parse(fs.readFileSync(songFile(), 'utf8')) as LastSong
    return j && typeof j.title === 'string' && j.title ? { app: j.app === 'spotify' ? 'spotify' : 'music', title: j.title, artist: String(j.artist ?? ''), art: typeof j.art === 'number' ? j.art : undefined } : null
  } catch {
    return null
  }
}

function saveLastSong(s: LastSong) {
  try {
    fs.writeFileSync(songFile(), JSON.stringify(s), { mode: 0o600 })
  } catch {
    /* best effort */
  }
}

/** Under WATSON_FAKE_OS: a drawn cover (a gradient from the title), so tests and screenshots have one. */
const fakeCover = (title: string) => {
  const hue = [...title].reduce((h, c) => h + c.charCodeAt(0), 0) % 360
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><defs><linearGradient id="g" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},65%,55%)"/><stop offset="1" stop-color="hsl(${(hue + 70) % 360},60%,22%)"/></linearGradient></defs><rect width="300" height="300" fill="url(#g)"/><circle cx="210" cy="96" r="58" fill="rgba(255,255,255,.22)"/></svg>`
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
}
let fakeArt: string | null = null

async function spotifyCover(): Promise<Buffer | null> {
  const url = await osascript(`if application "Spotify" is not running then return ""
    tell application "Spotify" to return artwork url of current track`, 4000).catch(() => '')
  if (!/^https:\/\/[\w.-]+\.(scdn\.co|spotifycdn\.com)\//.test(url.trim())) return null
  const res = await net.fetch(url.trim()).catch(() => null)
  if (!res?.ok) return null
  return Buffer.from(await res.arrayBuffer())
}

async function musicCover(): Promise<Buffer | null> {
  const tmp = path.join(dir(), 'album-art.raw')
  const out = await osascript(`-- watson:albumart
    if application "Music" is not running then return "none"
    tell application "Music"
      if player state is stopped then return "none"
      set t to current track
      if (count of artworks of t) is 0 then return "none"
      set d to raw data of artwork 1 of t
    end tell
    set f to open for access (POSIX file ${asString(tmp)}) with write permission
    try
      set eof f to 0
      write d to f
      close access f
    on error
      close access f
      return "none"
    end try
    return "ok"`, 6000).catch(() => 'none')
  if (out.trim() !== 'ok') return null
  try {
    return fs.readFileSync(tmp)
  } catch {
    return null
  } finally {
    fs.rmSync(tmp, { force: true })
  }
}

/** Fetches the cover of what's playing now and keeps it as the last song's. Returns the stored song. */
export async function refreshCover(song: { app: MusicApp; title: string; artist: string }): Promise<LastSong> {
  const kept: LastSong = { ...song }
  if (FAKE) {
    fakeArt = fakeCover(song.title)
    kept.art = Date.now()
    return kept
  }
  try {
    const bytes = song.app === 'spotify' ? await spotifyCover() : await musicCover()
    const img = bytes ? nativeImage.createFromBuffer(bytes) : null
    if (img && !img.isEmpty()) {
      fs.writeFileSync(artFile(), img.resize({ width: 300, quality: 'good' }).toJPEG(82), { mode: 0o600 })
      kept.art = Date.now()
    } else {
      // No cover for this song: don't show the last song's picture under this one's name.
      fs.rmSync(artFile(), { force: true })
    }
  } catch {
    console.log('[watson] album art: not read')
  }
  saveLastSong(kept)
  return kept
}

/** The stored cover as a data URL (null when there is none). */
export function coverDataUrl(): string | null {
  if (FAKE) return fakeArt
  try {
    return `data:image/jpeg;base64,${fs.readFileSync(artFile()).toString('base64')}`
  } catch {
    return null
  }
}
