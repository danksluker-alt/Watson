import assert from 'node:assert/strict'
import { test } from 'node:test'
import { authorizeUrl, isClientId, pickDevice, pickResult, playError, SPOTIFY_REDIRECT } from '../src/shared/spotify.ts'

test('client IDs and the sign-in address', () => {
  assert.ok(isClientId('0123456789abcdef0123456789ABCDEF'))
  assert.ok(!isClientId('my-client-id'))
  const u = new URL(authorizeUrl('abc', 'chal', 'st'))
  assert.equal(u.searchParams.get('redirect_uri'), SPOTIFY_REDIRECT)
  assert.equal(u.searchParams.get('code_challenge_method'), 'S256')
  assert.match(u.searchParams.get('scope')!, /user-modify-playback-state/)
})

test('the result to play: the asked kind first, a podcast episode when no song matches', () => {
  const json = { tracks: { items: [] }, episodes: { items: [null, { uri: 'spotify:episode:1', name: 'The clip', type: 'episode', show: { name: 'Huberman Lab' } }] } }
  assert.deepEqual(pickResult(json, 'track'), { uri: 'spotify:episode:1', context: false, label: 'The clip by Huberman Lab' })
  assert.deepEqual(pickResult({ playlists: { items: [{ uri: 'spotify:playlist:9', name: 'Focus', type: 'playlist', owner: { display_name: 'Spotify' } }] } }, 'playlist'), {
    uri: 'spotify:playlist:9',
    context: true,
    label: 'Focus by Spotify',
  })
  assert.equal(pickResult({ tracks: { items: [] } }, 'track'), null)
})

test('which device, and what Spotify errors mean', () => {
  const d = [
    { id: 'p', name: 'iPhone', type: 'Smartphone', is_active: false },
    { id: 'm', name: 'MacBook', type: 'Computer', is_active: false },
  ]
  assert.equal(pickDevice(d)?.id, 'm')
  assert.equal(pickDevice([...d, { id: 'tv', name: 'TV', type: 'TV', is_active: true }])?.id, 'tv')
  assert.equal(pickDevice([{ id: 'x', name: 'Car', type: 'Automobile', is_active: false, is_restricted: true }]), null)
  assert.equal(playError(403, '{"error":{"reason":"PREMIUM_REQUIRED"}}'), 'premium')
  assert.equal(playError(404, ''), 'no device')
})

test('a trailer is skipped unless asked for', () => {
  const json = { episodes: { items: [{ uri: 'spotify:episode:t', name: 'Stand Forever (Trailer)', type: 'episode' }, { uri: 'spotify:episode:1', name: 'Stand Forever, Part 1', type: 'episode' }] } }
  assert.equal(pickResult(json, 'episode', 'Elder Corbridge series')?.uri, 'spotify:episode:1')
  assert.equal(pickResult(json, 'episode', 'the stand forever trailer')?.uri, 'spotify:episode:t')
})

test('client ID: the user override wins only when real, else the built-in one, else none', async () => {
  const { spotifyClientId } = await import('../src/shared/spotify.ts')
  const a = '0123456789abcdef0123456789abcdef'
  const b = 'ffffffffffffffffffffffffffffffff'
  assert.equal(spotifyClientId(a, b), a)
  assert.equal(spotifyClientId('nope', b), b)
  assert.equal(spotifyClientId('', b), b)
  assert.equal(spotifyClientId('', ''), '')
  assert.equal(spotifyClientId(` ${a} `, ''), a)
})

test('playError: a development-mode app refusing this account is "not allowed"', () => {
  assert.equal(playError(403, '{"error":{"status":403,"message":"Check settings on developer.spotify.com/dashboard, the user may not be registered."}}'), 'not allowed')
  assert.equal(playError(403, '{"error":{"reason":"PREMIUM_REQUIRED"}}'), 'premium')
})

test('pickPlay: the Spotify app result whose title matches what was asked, else none', async () => {
  const { pickPlay, playMatch } = await import('../src/shared/spotify.ts')
  const labels = ['Play Moonlight Sonata by Beethoven', 'Play Clair de Lune by Claude Debussy', 'Play Clair de Lune (Lo-fi) by Chill Beats']
  assert.equal(pickPlay(labels, 'Clair de Lune'), 1)
  assert.equal(pickPlay(labels, 'clair de lune by debussy'), 1)
  assert.equal(pickPlay(labels, 'the song Moonlight Sonata'), 0)
  assert.equal(pickPlay(labels, 'Für Elise'), -1)
  assert.equal(pickPlay(['Play Für Elise by Beethoven'], 'fur elise'), 0)
  assert.equal(playMatch('Play x', 'on spotify'), 1)
  assert.equal(pickPlay(['Play 夜に駆ける by YOASOBI'], '夜に駆ける'), 0)
})
