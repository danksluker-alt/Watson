// Spotify through its Web API (the user's own client ID, made once at developer.spotify.com; sign-in with PKCE, so
// there is no client secret): exact search results and playback on the Mac's Spotify. Pure parts, unit-tested.

export const SPOTIFY_PORT = 43821
export const SPOTIFY_REDIRECT = `http://127.0.0.1:${SPOTIFY_PORT}/callback`
export const SPOTIFY_SCOPES = ['user-read-playback-state', 'user-modify-playback-state', 'user-read-currently-playing']

/** What the user does once to get a client ID (shown on the card and in Settings). */
export const SPOTIFY_STEPS = [
  'Open developer.spotify.com/dashboard and sign in with your Spotify account.',
  'Create app: any name, and add the Redirect URI ' + SPOTIFY_REDIRECT + ', then tick Web API and save.',
  'Open the app’s Settings, copy its Client ID and paste it here.',
]

export const isClientId = (v: string) => /^[0-9a-f]{32}$/i.test(v.trim())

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
  return `Spotify said ${status}`
}
