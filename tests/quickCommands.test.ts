import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findAppName, matchMusic, matchOpen, matchTimer } from '../src/shared/quick.ts'

test('plain music commands, with polite openers', () => {
  assert.equal(matchMusic('Pause'), 'pause')
  assert.equal(matchMusic('Can you pause the music, please?'), 'pause')
  assert.equal(matchMusic('stop the music'), 'pause')
  assert.equal(matchMusic('Hey Watson, resume'), 'resume')
  assert.equal(matchMusic('play music'), 'resume')
  assert.equal(matchMusic('next song'), 'next')
  assert.equal(matchMusic('skip this'), 'next')
  assert.equal(matchMusic('play the previous track'), 'previous')
  assert.equal(matchMusic('go back a song'), 'previous')
  // Not plain: a song by name, a bare stop/play, other things.
  assert.equal(matchMusic('stop'), null)
  assert.equal(matchMusic('play'), null)
  assert.equal(matchMusic('play Bohemian Rhapsody'), null)
  assert.equal(matchMusic('pause the recording'), null)
  assert.equal(matchMusic("what's the next meeting"), null)
})

test('timers', () => {
  assert.deepEqual(matchTimer('Set a timer for 10 minutes'), { action: 'start', seconds: 600 })
  assert.deepEqual(matchTimer('timer for five minutes please'), { action: 'start', seconds: 300 })
  assert.deepEqual(matchTimer('start a 3 minute timer'), { action: 'start', seconds: 180 })
  assert.deepEqual(matchTimer('set a pasta timer for 8 min'), { action: 'start', seconds: 480, label: 'pasta' })
  assert.deepEqual(matchTimer('a timer for 1 hour and a half'), { action: 'start', seconds: 5400 })
  assert.deepEqual(matchTimer('set a timer for 1 minute and 30 seconds'), { action: 'start', seconds: 90 })
  assert.deepEqual(matchTimer('90 second timer'), { action: 'start', seconds: 90 })
  assert.deepEqual(matchTimer('cancel the timer'), { action: 'cancel' })
  assert.equal(matchTimer('set a timer'), null)
  assert.equal(matchTimer('set a timer for tomorrow at 9'), null)
  assert.equal(matchTimer('how long is left on my timer'), null)
  assert.equal(matchTimer('cancel the pasta timer'), null)
})

test('opening an app by its exact name', () => {
  assert.equal(matchOpen('Open Safari'), 'safari')
  assert.equal(matchOpen('launch the calculator app'), 'calculator')
  assert.equal(matchOpen('could you open system settings'), 'system settings')
  assert.equal(matchOpen('open my notes about biology'), null)
  assert.equal(matchOpen('open the last email from Sam'), null)
  assert.equal(matchOpen('open a new tab'), null)
  const apps = ['Safari', 'Calculator', 'System Settings', 'Visual Studio Code']
  assert.equal(findAppName('system settings', apps), 'System Settings')
  assert.equal(findAppName('safari', apps), 'Safari')
  assert.equal(findAppName('recording', apps), null)
})
