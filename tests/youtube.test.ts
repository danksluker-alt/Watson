import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { parseResults, pickVideo, thumbUrl } from '../src/shared/youtube.ts'

const html = fs.readFileSync(new URL('./fixtures/youtube-results.html', import.meta.url), 'utf8')

test('videos from the results page, in order, without live streams, repeats or other renderers', () => {
  const v = parseResults(html)
  assert.deepEqual(
    v.map((x) => x.id),
    ['dQw4w9WgXcQ', 'aaaaaaaaaaa', 'ccccccccccc', 'ddddddddddd'],
  )
  assert.equal(v[0].title, 'How to Pray: A Simple Guide')
  assert.equal(v[0].channel, 'Faith Daily')
  assert.equal(v[0].duration, '8:12')
  assert.equal(v[2].views, '3.4M views')
  assert.equal(v[3].title, 'Why we pray "together" {braces}')
  assert.equal(v[0].thumb, thumbUrl('dQw4w9WgXcQ'))
  assert.equal(parseResults(html, 2).length, 2)
  assert.deepEqual(parseResults('<html>no data</html>'), [])
})

test('picking a video by position or words', () => {
  const v = parseResults(html)
  assert.equal(pickVideo(v)?.id, 'dQw4w9WgXcQ')
  assert.equal(pickVideo(v, 'the second one')?.id, 'aaaaaaaaaaa')
  assert.equal(pickVideo(v, 3)?.id, 'ccccccccccc')
  assert.equal(pickVideo(v, 'number 4')?.id, 'ddddddddddd')
  assert.equal(pickVideo(v, 'the last one')?.id, 'ddddddddddd')
  assert.equal(pickVideo(v, 'the TED one')?.id, 'ccccccccccc')
  assert.equal(pickVideo([], 'first'), undefined)
})
