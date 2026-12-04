import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findIds, fromLines, ID_DOC, masked, toLines, vaultKeyFor } from '../src/shared/vault.ts'

const now = new Date(2026, 11, 4)

test('a passport is read from its machine-readable lines', () => {
  const text = 'PASSPORT\nUNITED STATES OF AMERICA\nP<USAARAUJO<<DANIEL<<<<<<<<<<<<<<<<<<<<<<<<<\nX123456781USA9504123M3107159<<<<<<<<<<<<<<04'
  const f = findIds(text, now)
  assert.deepEqual(f.find((x) => x.key === 'passport_number')?.value, 'X12345678')
  assert.equal(f.find((x) => x.key === 'dob')?.value, '04/12/1995')
  assert.equal(f.find((x) => x.key === 'passport_expiry')?.value, '07/15/2031')
})

test('Social Security, license, birth date and EIN from labelled text; masked numbers are skipped', () => {
  assert.deepEqual(findIds('SOCIAL SECURITY\n123-45-6789\nDANIEL ARAUJO'), [{ key: 'ssn', value: '123-45-6789' }])
  assert.deepEqual(findIds('Social Security number XXX-XX-6789'), [])
  assert.deepEqual(findIds('Employee SSN 000-12-3456'), [])
  const dl = findIds('UTAH DRIVER LICENSE\nDL 123456789\nDOB 04/12/1995\nEXP 04/12/2030')
  assert.deepEqual(dl.map((x) => x.key).sort(), ['dob', 'drivers_license', 'license_expiry'])
  assert.equal(dl.find((x) => x.key === 'drivers_license')?.value, '123456789')
  assert.equal(findIds("b Employer identification number (EIN)\n12-3456789\na Employee's social security number 123-45-6789").find((x) => x.key === 'ein')?.value, '12-3456789')
})

test('form fields map to vault values', () => {
  assert.equal(vaultKeyFor('Social Security Number'), 'ssn')
  assert.equal(vaultKeyFor('SSN'), 'ssn')
  assert.equal(vaultKeyFor('Passport number'), 'passport_number')
  assert.equal(vaultKeyFor('Passport expiration date'), 'passport_expiry')
  assert.equal(vaultKeyFor("Driver's license number"), 'drivers_license')
  assert.equal(vaultKeyFor('Date of birth'), 'dob')
  assert.equal(vaultKeyFor('First name'), null)
})

test('document names, masking and the editable card', () => {
  assert.ok(ID_DOC.test('Passport scan.pdf') && ID_DOC.test('W-2 2025.pdf') && ID_DOC.test('drivers license.jpg'))
  assert.ok(!ID_DOC.test('Essay draft.pdf'))
  assert.equal(masked('123-45-6789'), '•••• 6789')
  const lines = toLines([{ key: 'ssn', value: '123-45-6789' }, { key: 'dob', value: '04/12/1995' }])
  assert.equal(lines, 'Social Security number: 123-45-6789\nDate of birth: 04/12/1995')
  assert.deepEqual(fromLines(lines.replace('6789', '6780') + '\nNonsense: 1'), [{ key: 'ssn', value: '123-45-6780' }, { key: 'dob', value: '04/12/1995' }])
})
