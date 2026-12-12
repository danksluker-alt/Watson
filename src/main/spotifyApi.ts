// Spotify Web API: sign-in (PKCE in the user's browser, a one-off local callback on 127.0.0.1), the refresh token in
// the Keychain (setSecret 'spotify'), the access token in memory only. Search and play on the Mac's Spotify; never
// logs tokens or what was searched.
import { createHash, randomBytes } from 'node:crypto'
import http from 'node:http'
import fs from 'node:fs'
import { execFile } from 'node:child_process'
import { shell } from 'electron'
import { authorizeUrl, spotifyClientId, pickDevice, pickResult, playError, SPOTIFY_PORT, SPOTIFY_REDIRECT, type Device, type SpotifyKind } from '@shared/spotify'
import { getSecret, getSettings, setSecret } from './settings'
import { osascript } from './tools/os'

let access: { token: string; until: number } | null = null

// The refresh token lives in the Keychain-encrypted secrets; tests (WATSON_FAKE_OS, no encryption on Linux) keep it in memory.
let testToken: string | null = null
const fakeStore = () => Boolean(process.env.WATSON_FAKE_OS)
const readRefresh = () => (fakeStore() ? testToken : getSecret('spotify'))
const saveRefresh = (v: string) => (fakeStore() ? void (testToken = v || null) : void setSecret('spotify', v))

/** The base URLs (tests point them at the mock server). */
const ACCOUNTS = () => process.env.WATSON_SPOTIFY_ACCOUNTS ?? 'https://accounts.spotify.com'
const API = () => process.env.WATSON_SPOTIFY_API ?? 'https://api.spotify.com/v1'

/** The client ID in use (the Advanced override, else the built-in one; tests set it with WATSON_SPOTIFY_CLIENT_ID). */
export const clientIdNow = () =>
  spotifyClientId(getSettings().spotifyClientId, process.env.WATSON_FAKE_OS ? process.env.WATSON_SPOTIFY_CLIENT_ID : undefined)
/** Connect Spotify can be offered: a client ID exists. */
export const spotifyReady = () => Boolean(clientIdNow())
export const spotifyConnected = () => Boolean(clientIdNow() && readRefresh())

export function disconnectSpotify() {
  saveRefresh('')
  access = null
}

const b64url = (b: Buffer) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

/** One sign-in at a time: a second Connect while the browser is open reuses the one waiting. */
let connecting: Promise<void> | null = null
export function connectSpotify(clientId: string, open?: (url: string) => void): Promise<void> {
  connecting ??= signIn(clientId, open).finally(() => (connecting = null))
  return connecting
}

/** Opens Spotify's sign-in in the browser and waits (2 min) for its answer on the local callback. */
async function signIn(clientId: string, open: (url: string) => void = (u) => void shell.openExternal(u)): Promise<void> {
  const verifier = b64url(randomBytes(48))
  const challenge = b64url(createHash('sha256').update(verifier).digest())
  const state = b64url(randomBytes(12))
  const code = await new Promise<string>((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const u = new URL(req.url ?? '/', SPOTIFY_REDIRECT)
      if (u.pathname !== '/callback') return void res.writeHead(404).end()
      // Not this sign-in's answer (a prefetch, an old tab reloaded): ignore it and keep waiting for the real one.
      if (u.searchParams.get('state') !== state) return void res.writeHead(400).end()
      const ok = u.searchParams.get('code')
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      res.end(
        `<!doctype html><meta charset="utf-8"><title>Watson</title><body style="font:16px -apple-system;background:#111;color:#eee;display:grid;place-items:center;height:90vh">${ok ? 'Spotify is connected to Watson. You can close this tab.' : 'Spotify didn’t connect. Go back to Watson and try again.'}</body>`,
      )
      finish(ok ? null : new Error(u.searchParams.get('error') === 'access_denied' ? 'You didn’t allow it in Spotify.' : 'Spotify didn’t send Watson the sign-in.'), ok || '')
    })
    const timer = setTimeout(() => finish(new Error('Spotify sign-in timed out. Try again.'), ''), 120_000)
    const finish = (err: Error | null, value: string) => {
      clearTimeout(timer)
      server.close()
      if (err) reject(err)
      else resolve(value)
    }
    server.on('error', () => finish(new Error(`Port ${SPOTIFY_PORT} is busy on this Mac. Close what uses it and try again.`), ''))
    server.listen(SPOTIFY_PORT, '127.0.0.1', () => open(authorizeUrl(clientId, challenge, state)))
  })
  const r = await fetch(`${ACCOUNTS()}/api/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: SPOTIFY_REDIRECT, client_id: clientId, code_verifier: verifier }),
    signal: AbortSignal.timeout(8000),
  })
  if (!r.ok) throw new Error(r.status === 400 ? 'Spotify refused the sign-in: try again in a minute.' : `Spotify sign-in failed (${r.status}).`)
  const j = (await r.json()) as { access_token: string; refresh_token: string; expires_in: number }
  saveRefresh(j.refresh_token)
  access = { token: j.access_token, until: Date.now() + (j.expires_in - 60) * 1000 }
  console.log('[watson] Spotify connected')
}

/** One refresh at a time: two calls at once would spend the same refresh token, and the loser would sign the user out. */
let refreshing: Promise<string> | null = null
function token(): Promise<string> {
  if (access && access.until > Date.now()) return Promise.resolve(access.token)
  refreshing ??= refreshToken().finally(() => (refreshing = null))
  return refreshing
}

async function refreshToken(): Promise<string> {
  const clientId = clientIdNow()
  const refresh = readRefresh()
  if (!clientId || !refresh) throw new Error('signed out')
  const r = await fetch(`${ACCOUNTS()}/api/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refresh, client_id: clientId }),
    signal: AbortSignal.timeout(8000),
  })
  if (!r.ok) {
    // Revoked: sign out, but only if nothing newer was saved meanwhile.
    if (r.status === 400 && readRefresh() === refresh) disconnectSpotify()
    throw new Error('signed out')
  }
  const j = (await r.json()) as { access_token: string; refresh_token?: string; expires_in: number }
  if (j.refresh_token) saveRefresh(j.refresh_token)
  access = { token: j.access_token, until: Date.now() + (j.expires_in - 60) * 1000 }
  return access.token
}

async function api(path: string, init: RequestInit = {}): Promise<Response> {
  const t = await token()
  return fetch(`${API()}${path}`, { ...init, headers: { ...(init.headers ?? {}), authorization: `Bearer ${t}`, 'content-type': 'application/json' }, signal: AbortSignal.timeout(8000) })
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * "Play it on Daniel's Echo Dot": moves what's playing to another Spotify Connect device by its name (the speaker, a
 * phone, a TV), the same as Spotify's device button. Needs the connection (and Premium, as Spotify's own Connect does).
 */
export async function spotifyTransfer(name: string): Promise<string> {
  if (!spotifyConnected()) return 'Moving music to another speaker needs the Spotify connection: Settings → Music → Connect Spotify. Then ask me again.'
  const list = await devices()
  if (!list.length) return "Spotify doesn't see any other speakers right now. Make sure the speaker is on and has Spotify open or set up, then ask again."
  const want = name.toLowerCase().replace(/[’']s\b/g, '').replace(/[^a-z0-9 ]+/g, ' ').trim()
  const words = want.split(/\s+/).filter((w) => w.length > 1 && !['the', 'my', 'speaker', 'device'].includes(w))
  const score = (d: Device) => {
    const n = d.name.toLowerCase().replace(/[’']s\b/g, '').replace(/[^a-z0-9 ]+/g, ' ')
    return words.filter((w) => n.includes(w)).length / Math.max(1, words.length)
  }
  const best = [...list].sort((a, b) => score(b) - score(a))[0]
  if (!best || score(best) < 0.5) return `I couldn't find "${name}" among your Spotify speakers. Spotify sees: ${list.map((d) => d.name).join(', ')}. Which one?`
  const r = await api('/me/player', { method: 'PUT', body: JSON.stringify({ device_ids: [best.id], play: true }) })
  if (r.status === 403) return `Spotify only lets apps move music between speakers with Premium. You can switch to ${best.name} from the speaker icon in Spotify's playback bar.`
  if (!r.ok && r.status !== 204 && r.status !== 202) return `Spotify didn't switch to ${best.name} (it answered ${r.status}).`
  return `Playing on ${best.name} now.`
}

async function devices(): Promise<Device[]> {
  const r = await api('/me/player/devices')
  return r.ok ? (((await r.json()) as { devices: Device[] }).devices ?? []) : []
}

/**
 * Plays exactly what was asked: search, then the Mac's Spotify (opened in the background when it isn't running),
 * then checked against what's playing. Throws 'premium' / 'no device' / 'signed out' for the caller to fall back.
 */
const sleepMs = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** The Mac's Spotify: running? (Never launches it.) */
const macSpotifyRunning = () => osascript('application id "com.spotify.client" is running', 3000).then((r) => r.trim() === 'true', () => false)
/** State, the playing item's URI and title, read from the Mac app (only when it's running). */
const macNow = () =>
  osascript('tell application "Spotify" to (player state as string) & "|" & (spotify url of current track) & "|" & (name of current track)', 4000)
    .then((r) => {
      const [state, uri, name] = r.trim().split('|')
      return { state, uri, name }
    })
    .catch(() => null)

/**
 * Plays a Spotify URI in the Mac app without showing it: started hidden (`open -j -g`) when it wasn't running, then
 * `play track` (it takes songs, albums and playlists). Read back: a song must be the one asked for; an album or playlist
 * just has to be playing something new. Null = it didn't take (the caller falls back to the Web API).
 */
async function playOnMac(uri: string, label: string, context: boolean): Promise<string | null> {
  if (!(await macSpotifyRunning())) {
    // Not on this Mac at all (connected for the phone only): straight to the Web API, no waiting.
    const home = process.env.HOME ?? ''
    if (!['/Applications/Spotify.app', `${home}/Applications/Spotify.app`].some((p) => fs.existsSync(p))) return null
    execFile('/usr/bin/open', ['-j', '-g', '-b', 'com.spotify.client'], () => undefined)
    let up = false
    for (let i = 0; i < 20 && !up; i++) {
      await sleepMs(400)
      // Ready once it answers at all (a fresh start has no current track yet, so only the player state is asked).
      up = await osascript('tell application "Spotify" to player state as string', 3000).then(() => true, () => false)
    }
    if (!up) return null
    await sleepMs(600)
  }
  const before = await macNow()
  await osascript(`tell application "Spotify" to play track "${uri.replace(/[^\w:.-]/g, '')}"`, 6000)
  for (let i = 0; i < 10; i++) {
    await sleepMs(i < 3 ? 300 : 500)
    const now = await macNow()
    if (now?.state !== 'playing') continue
    if (now.uri === uri || (context && (now.uri !== before?.uri || before?.state !== 'playing'))) return `Playing ${label}.`
  }
  return null
}

/** The Web API's best match for a request (null = nothing). Needs the connection. */
export async function spotifyFind(query: string, kind: SpotifyKind): Promise<{ uri: string; context: boolean; label: string } | null> {
  const types = kind === 'track' ? 'track,episode' : kind === 'episode' ? 'episode,track' : kind
  const s = await api(`/search?${new URLSearchParams({ q: query, type: types, limit: '5' })}`)
  if (!s.ok) throw new Error(playError(s.status, await s.text()))
  return pickResult(await s.json(), kind, query)
}

/** Adds one song or episode to Spotify's own queue (after the current song). Spotify allows it only with Premium. */
export async function spotifyQueueUri(uri: string): Promise<boolean> {
  const r = await api(`/me/player/queue?${new URLSearchParams({ uri })}`, { method: 'POST' }).catch(() => null)
  return Boolean(r && (r.ok || r.status === 204 || r.status === 202))
}

export async function spotifyPlay(query: string, kind: SpotifyKind): Promise<string> {
  const types = kind === 'track' ? 'track,episode' : kind === 'episode' ? 'episode,track' : kind
  const s = await api(`/search?${new URLSearchParams({ q: query, type: types, limit: '5' })}`)
  if (!s.ok) throw new Error(playError(s.status, await s.text()))
  const hit = pickResult(await s.json(), kind, query)
  if (!hit) return `Spotify has nothing called “${query}”.`
  let list = await devices()
  // Playing on this Mac (nothing else is playing elsewhere): the Spotify app plays the found song itself, launched hidden
  // if it wasn't open. No window, no search page, and no Premium needed (the Web API's play command needs Premium).
  const elsewhere = list.find((d) => d.is_active && d.type !== 'Computer')
  if (!elsewhere && !process.env.WATSON_FAKE_OS) {
    const said = await playOnMac(hit.uri, hit.label, Boolean(hit.context)).catch(() => null)
    if (said) return said
  }
  if (!pickDevice(list)) {
    // Spotify isn't open anywhere: start it on this Mac, quietly, and wait for it to show up (a cold start can take ~10 s).
    if (!process.env.WATSON_FAKE_OS) execFile('/usr/bin/open', ['-j', '-g', '-b', 'com.spotify.client'], () => undefined)
    for (let i = 0; i < 30 && !pickDevice(list); i++) {
      await sleep(500)
      list = await devices()
    }
  }
  const device = pickDevice(list)
  if (!device) throw new Error('no device')
  // A device that isn't the active one often takes the play command and then sits paused until it's touched: make it
  // the active one first.
  if (!device.is_active) {
    await api('/me/player', { method: 'PUT', body: JSON.stringify({ device_ids: [device.id], play: false }) }).catch(() => null)
    await sleep(700)
  }
  const body = hit.context ? { context_uri: hit.uri } : { uris: [hit.uri] }
  const play = () => api(`/me/player/play?device_id=${encodeURIComponent(device.id)}`, { method: 'PUT', body: JSON.stringify(body) })
  const p = await play()
  if (!p.ok && p.status !== 202) throw new Error(playError(p.status, await p.text()))
  // Read back: only something that is really playing is announced. Loaded but paused = press play (the Mac app
  // directly, which never brings it forward; then the API once more).
  let nudged = 0
  for (let i = 0; i < 12; i++) {
    await sleep(i < 3 ? 400 : 600)
    const c = await api('/me/player/currently-playing').catch(() => null)
    if (c?.status !== 200) continue
    const j = (await c.json()) as { is_playing?: boolean; item?: { uri?: string }; context?: { uri?: string } }
    const ours = j.item?.uri === hit.uri || j.context?.uri === hit.uri
    if (ours && j.is_playing) return `Playing ${hit.label}.`
    if (i >= 2 && nudged < 2) {
      nudged++
      if (nudged === 1 && device.type === 'Computer' && !process.env.WATSON_FAKE_OS) {
        execFile('/usr/bin/osascript', ['-e', ours ? 'tell application "Spotify" to play' : `tell application "Spotify" to play track "${hit.uri.replace(/[^\w:.-]/g, '')}"`], () => undefined)
      } else if (ours) await api(`/me/player/play?device_id=${encodeURIComponent(device.id)}`, { method: 'PUT' }).catch(() => null)
      else await play().catch(() => null)
    }
  }
  return `Asked Spotify to play ${hit.label}; it hasn't started yet.`
}
