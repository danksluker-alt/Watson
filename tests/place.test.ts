import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cityFromTimeZone, migrateHomeCity, placeLabel, regionName } from '../src/shared/place.ts'

test('the time-zone guess is a city, never UTC', () => {
  assert.equal(cityFromTimeZone('America/Denver'), 'Denver')
  assert.equal(cityFromTimeZone('America/Los_Angeles'), 'Los Angeles')
  assert.equal(cityFromTimeZone('UTC'), 'New York')
})

test('a saved home city equal to the time-zone guess means automatic', () => {
  assert.equal(migrateHomeCity('Denver', 'Denver'), '')
  assert.equal(migrateHomeCity('denver ', 'Denver'), '')
  assert.equal(migrateHomeCity('Provo', 'Denver'), 'Provo')
  assert.equal(migrateHomeCity(undefined, 'Denver'), '')
  assert.equal(migrateHomeCity('', 'Denver'), '')
})

test('places read naturally: US states spelled out', () => {
  assert.equal(regionName({ region: 'UT', countryCode: 'US' }), 'Utah')
  assert.equal(placeLabel({ city: 'Provo', region: 'UT', countryCode: 'US', country: 'United States', source: 'device' }), 'Provo, Utah')
  assert.equal(placeLabel({ city: 'Toronto', region: 'Ontario', countryCode: 'CA', country: 'Canada', source: 'device' }), 'Toronto, Ontario')
  assert.equal(placeLabel({ city: 'Lisbon', region: 'Lisbon', countryCode: 'PT', country: 'Portugal', source: 'device' }), 'Lisbon, Portugal')
  assert.equal(placeLabel({ city: 'Paris', source: 'override' }), 'Paris')
})
