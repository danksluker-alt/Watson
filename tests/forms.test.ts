import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fieldsForModel, formView, isPrivateField, planFill, submitButton, type FormField } from '../src/shared/forms.ts'

const fields: FormField[] = [
  { index: 0, kind: 'text', label: 'Full name', value: '' },
  { index: 1, kind: 'text', label: 'Email', value: '' },
  { index: 2, kind: 'secure', label: 'Password', value: '' },
  { index: 3, kind: 'text', label: 'Card number', value: '' },
  { index: 4, kind: 'checkbox', label: 'I agree to the terms', value: false },
  { index: 5, kind: 'text', label: 'Employee ID', value: 'E-118', enabled: false },
  { index: 6, kind: 'popup', label: 'Department', value: 'Choose…' },
]

test('passwords, card and bank numbers stay the user’s', () => {
  assert.ok(isPrivateField(fields[2]) && isPrivateField(fields[3]))
  assert.ok(isPrivateField({ kind: 'text', label: 'One-time code' }))
  assert.ok(!isPrivateField(fields[0]) && !isPrivateField({ kind: 'text', label: 'Company' }))
})

test('only safe, enabled fields are filled; checkboxes become true/false', () => {
  const p = planFill(fields, [
    { field: 0, value: 'Dana Smith' },
    { field: 2, value: 'hunter2' },
    { field: 3, value: '4111 1111' },
    { field: 4, value: 'yes' },
    { field: 5, value: 'E-200' },
    { field: 9, value: 'x' },
  ])
  assert.deepEqual(p.fill, [
    { index: 0, label: 'Full name', value: 'Dana Smith' },
    { index: 4, label: 'I agree to the terms', value: 'true' },
  ])
  assert.deepEqual(
    p.refused.map((r) => r.index),
    [2, 3, 5, 9],
  )
})

test('the submit button and the card', () => {
  assert.equal(submitButton(['Cancel', 'Back', 'Submit application']), 'Submit application')
  assert.equal(submitButton(['Back', 'Next']), 'Next')
  assert.equal(submitButton(['Cancel']), undefined)
  const v = formView('Safari', 'Job application', fields, 'review', new Set([0]), new Map([[1, 'the text didn’t show']]), ['Cancel', 'Submit'])
  assert.deepEqual(
    v.fields.map((f) => f.state),
    ['filled', 'failed', 'yours', 'yours', 'todo', 'kept', 'kept'],
  )
  assert.equal(v.submit, 'Submit')
  assert.ok(fieldsForModel(fields).includes('2. Password [secure, the user fills it]'))
  assert.ok(fieldsForModel(fields).includes('5. Employee ID [text, locked] = “E-118”'))
})
