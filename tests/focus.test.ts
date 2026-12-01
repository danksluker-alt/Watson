import assert from 'node:assert/strict'
import { test } from 'node:test'
import { focusFromUrl, parseFocus } from '../src/shared/focus.ts'

const configs = { data: [{ modeConfigurations: { 'com.apple.focus.work': { mode: { name: 'Work', modeIdentifier: 'com.apple.focus.work' } }, 'A1B2-custom': { mode: { name: 'School', modeIdentifier: 'A1B2-custom' } } } }] }
const on = (id: string, at = 700000000) => ({ data: [{ storeAssertionRecords: [{ assertionDetails: { assertionDetailsModeIdentifier: id }, assertionStartDateTimestamp: at }] }] })

test('the Focus that is on, by its own name', () => {
  assert.equal(parseFocus(on('com.apple.focus.work'), configs), 'Work')
  assert.equal(parseFocus(on('A1B2-custom'), configs), 'School')
  assert.equal(parseFocus(on('com.apple.focus.personal-time'), {}), 'Personal')
  assert.equal(parseFocus({ data: [{ storeAssertionRecords: [] }] }, configs), null)
  assert.equal(parseFocus(null, null), null)
  // Two records: the newest wins.
  const two = { data: [{ storeAssertionRecords: [{ assertionDetails: { assertionDetailsModeIdentifier: 'com.apple.focus.work' }, assertionStartDateTimestamp: 10 }, { assertionDetails: { assertionDetailsModeIdentifier: 'A1B2-custom' }, assertionStartDateTimestamp: 20 }] }] }
  assert.equal(parseFocus(two, configs), 'School')
})

test('a Shortcuts automation tells Watson the Focus by link', () => {
  assert.equal(focusFromUrl('watson://focus?name=Work'), 'Work')
  assert.equal(focusFromUrl('watson://focus?name=School%20time'), 'School time')
  assert.equal(focusFromUrl('watson://focus?off'), null)
  assert.equal(focusFromUrl('watson://focus'), null)
  assert.equal(focusFromUrl('watson://ask?q=hi'), undefined)
  assert.equal(focusFromUrl('https://focus?name=x'), undefined)
})
