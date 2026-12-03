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
