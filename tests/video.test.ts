import { test } from 'node:test'
import assert from 'node:assert/strict'
import { matchVideo, videoKeys, videoSaid, videoScript } from '../src/shared/video.ts'

test('spoken video commands', () => {
  assert.deepEqual(matchVideo('Skip 20 seconds'), { kind: 'seek', seconds: 20 })
  assert.deepEqual(matchVideo('go back 10 seconds'), { kind: 'seek', seconds: -10 })
  assert.deepEqual(matchVideo('Rewind 30'), { kind: 'seek', seconds: -30 })
  assert.deepEqual(matchVideo('fast forward a minute'), { kind: 'seek', seconds: 60 })
  assert.deepEqual(matchVideo('jump ahead two minutes in the video'), { kind: 'seek', seconds: 120 })
  assert.deepEqual(matchVideo('go back a little'), { kind: 'seek', seconds: -10 })
  assert.deepEqual(matchVideo('return ten seconds'), { kind: 'seek', seconds: -10 })
  assert.deepEqual(matchVideo('Can you pause the video'), { kind: 'pause' })
  assert.deepEqual(matchVideo('resume the video'), { kind: 'play' })
  assert.deepEqual(matchVideo('next video'), { kind: 'next' })
  assert.deepEqual(matchVideo('play the video at 1.5 speed'), { kind: 'speed', rate: 1.5 })
  assert.deepEqual(matchVideo('speed up the video'), { kind: 'speed', step: 0.25 })
  assert.deepEqual(matchVideo('restart the video'), { kind: 'restart' })
  for (const t of ['skip this song', 'pause', 'play the next song', 'skip one', 'go back to the menu', 'what time is it'])
    assert.equal(matchVideo(t), null, t)
})

test('the page script, the keys and the words', () => {
  assert.ok(!videoScript({ kind: 'seek', seconds: 20 }).includes('"'), 'double quotes would break AppleScript')
  assert.equal(videoKeys({ kind: 'seek', seconds: 25 }).length, 3)
  assert.equal(videoKeys({ kind: 'seek', seconds: -10 })[0].code, 38)
  assert.equal(videoSaid({ kind: 'seek', seconds: 20 }, { paused: false, at: 204, rate: 1 }), 'Skipped ahead 20 seconds, now at 3:24.')
  assert.equal(videoSaid({ kind: 'seek', seconds: -60 }), 'Went back 1 minute.')
})

test('matchVideo: questions about full screen or normal speed are not commands', () => {
  assert.equal(matchVideo('how do I make a youtube video full screen?'), null)
  assert.equal(matchVideo('why is my video not full screen'), null)
  assert.equal(matchVideo('what is normal speed for a youtube video'), null)
  assert.deepEqual(matchVideo('make the video full screen'), { kind: 'fullscreen' })
  assert.deepEqual(matchVideo('full screen the video'), { kind: 'fullscreen' })
  assert.deepEqual(matchVideo('back to normal speed for the video'), { kind: 'speed', rate: 1 })
})
