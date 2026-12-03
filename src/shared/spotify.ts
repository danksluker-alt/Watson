// Spotify through its Web API (Watson's own public client ID, or the user's own from Settings → Advanced; sign-in with
// PKCE, so there is no client secret): exact search results and playback on the Mac's Spotify. Pure parts, unit-tested.

export const SPOTIFY_PORT = 43821
export const SPOTIFY_REDIRECT = `http://127.0.0.1:${SPOTIFY_PORT}/callback`
export const SPOTIFY_SCOPES = ['user-read-playback-state', 'user-modify-playback-state', 'user-read-currently-playing']

/**
 * Watson's own Spotify app (developer.spotify.com, Redirect URI = SPOTIFY_REDIRECT, Web API). A public PKCE client ID,
 * not a secret. Empty until that app exists: Connect Spotify then stays hidden and Watson uses the Spotify app.
 */
export const SPOTIFY_CLIENT_ID = ''

export const isClientId = (v: string) => /^[0-9a-f]{32}$/i.test(v.trim())

/** The client ID in use: the user's own (Settings → Advanced) when it's a real one, else Watson's built-in one, else ''. */
export function spotifyClientId(override: string | undefined, builtIn: string = SPOTIFY_CLIENT_ID): string {
  if (override && isClientId(override)) return override.trim()
  return isClientId(builtIn) ? builtIn.trim() : ''
}

export type SpotifyKind = 'track' | 'album' | 'playlist' | 'artist' | 'episode' | 'show'

export function authorizeUrl(clientId: string, challenge: string, state: string): string {
  const q = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: SPOTIFY_REDIRECT,
    code_challenge_method: 'S256',
    code_challenge: challenge,
    scope: SPOTIFY_SCOPES.join(' '),
    state,
  })
  return `https://accounts.spotify.com/authorize?${q}`
}

type Item = { uri: string; name: string; type: string; artists?: { name: string }[]; owner?: { display_name?: string }; show?: { name: string }; publisher?: string }

/** The search result to play: the first of the asked kind (tracks for a plain song); a short line for what it is. */
export function pickResult(json: unknown, kind: SpotifyKind, query = ''): { uri: string; context: boolean; label: string } | null {
  const j = json as Record<string, { items?: (Item | null)[] } | undefined>
  const order: SpotifyKind[] = kind === 'track' ? ['track', 'episode'] : kind === 'episode' ? ['episode', 'track'] : [kind]
  for (const k of order) {
    const items = (j[`${k}s`]?.items ?? []).filter((x): x is Item => Boolean(x?.uri))
    // A trailer or teaser is never what someone asked to hear unless they said so ("the Elder Corbridge series" once
    // started its trailer).
    const extra = (x: Item) => /\b(trailer|teaser|preview)\b/i.test(x.name) && !/\b(trailer|teaser|preview)\b/i.test(query)
    const item = items.find((x) => !extra(x)) ?? items[0]
    if (!item) continue
    const by = item.artists?.map((a) => a.name).join(', ') || item.show?.name || item.owner?.display_name || item.publisher
    return { uri: item.uri, context: k === 'album' || k === 'playlist' || k === 'artist' || k === 'show', label: by ? `${item.name} by ${by}` : item.name }
  }
  return null
}

export type Device = { id: string; name: string; type: string; is_active: boolean; is_restricted?: boolean }

/** Where to play: the active device, else this Mac (a Computer device), else any that takes commands. */
export function pickDevice(devices: Device[], computerName?: string): Device | null {
  const ok = devices.filter((d) => !d.is_restricted && d.id)
  return ok.find((d) => d.is_active) ?? ok.find((d) => d.type === 'Computer' && (!computerName || d.name === computerName)) ?? ok.find((d) => d.type === 'Computer') ?? ok[0] ?? null
}

/** Spotify's error, in plain words (Premium is needed to start playback through the API). */
export function playError(status: number, body: string): string {
  if (status === 403 && /PREMIUM_REQUIRED|premium/i.test(body)) return 'premium'
  if (status === 404) return 'no device'
  if (status === 401) return 'signed out'
  // An app still in Spotify's development mode answers 403 for anyone not on its user list.
  if (status === 403) return 'not allowed'
  return `Spotify said ${status}`
}

// ---- Picking a Play button from the Spotify app's own search page (no connection) ----
// Mirrored in the helper (AX.playMatch): change both together.

const FILLER = new Set(['the', 'a', 'an', 'song', 'track', 'album', 'playlist', 'by', 'on', 'spotify', 'some', 'music', 'play', 'please'])
const words = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .split(' ')
    .filter(Boolean)

/** How much of what was asked a Play button's label ("Play Clair de Lune by Claude Debussy") covers: 0…1. */
export function playMatch(label: string, query: string): number {
  const have = new Set(words(label.replace(/^play\s+/i, '')))
  const want = words(query).filter((w) => !FILLER.has(w))
  // Nothing to judge by (only filler words): any result will do.
  if (!want.length) return 1
  return want.filter((w) => have.has(w)).length / want.length
}

/** The Play button to press: the first that covers at least 3/4 of the asked words (best first), else none (-1). */
export function pickPlay(labels: string[], query: string): number {
  let best = -1
  let score = 0.75 - 1e-9
  labels.forEach((l, i) => {
    const s = playMatch(l, query)
    if (s > score) {
      best = i
      score = s
    }
  })
  return best
}
