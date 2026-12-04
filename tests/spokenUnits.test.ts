import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spokenUnits } from '../src/shared/spokenUnits.ts'

test('temperatures are said without the unit letter', () => {
  assert.equal(spokenUnits('Today is 45°F and sunny.'), 'Today is 45 degrees and sunny.')
  assert.equal(spokenUnits('High 73° F, low 59 °F.'), 'High 73 degrees, low 59 degrees.')
  assert.equal(spokenUnits('It is 45 degrees F outside'), 'It is 45 degrees outside')
  assert.equal(spokenUnits('About 20 degrees Celsius.'), 'About 20 degrees.')
  assert.equal(spokenUnits('It feels like -3°C.'), 'It feels like minus 3 degrees.')
  assert.equal(spokenUnits('Just 1° warmer'), 'Just 1 degree warmer')
  assert.equal(spokenUnits('71°, partly cloudy'), '71 degrees, partly cloudy')
})

test('other text is left alone', () => {
  assert.equal(spokenUnits('Turn 90 degrees Fast'), 'Turn 90 degrees Fast')
  assert.equal(spokenUnits('Room 4F at 3pm'), 'Room 4F at 3pm')
  assert.equal(spokenUnits('a 45 degree angle'), 'a 45 degree angle')
})

test('file names are said without their extension; code names and paths are not read out', () => {
  assert.equal(spokenUnits('I read Green Card.pdf for you.'), 'I read Green Card for you.')
  assert.equal(spokenUnits('Saved Passport scan.JPG and W-2 2025.pdf.'), 'Saved Passport scan and W-2 2025.')
  assert.equal(spokenUnits("I couldn't read it: pdf.text timed out"), "I couldn't read it: it timed out")
  assert.equal(spokenUnits('It is in /Users/daniel/Documents/report.pdf now'), 'It is in that file now')
  assert.equal(spokenUnits('Visit chatgpt.com later'), 'Visit chatgpt.com later')
})
