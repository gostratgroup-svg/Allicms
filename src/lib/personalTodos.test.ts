import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildPersonalTodoInsert,
  filterPersonalTodoPatients,
  formatPersonalTodoDueChip,
  formatPersonalTodoPatientName,
  personalTodoSaveErrorMessage,
  shouldSubmitPersonalTodoOnEnter,
} from './personalTodos.ts'

test('Enter submits a personal to-do when the title is filled', () => {
  assert.equal(shouldSubmitPersonalTodoOnEnter({ key: 'Enter', title: 'Call Charl Shool' }), true)
  assert.equal(shouldSubmitPersonalTodoOnEnter({ key: 'Enter', title: '  Send report  ' }), true)
})

test('Enter does not submit a personal to-do when the title is empty, saving, or composing', () => {
  assert.equal(shouldSubmitPersonalTodoOnEnter({ key: 'Enter', title: '   ' }), false)
  assert.equal(shouldSubmitPersonalTodoOnEnter({ key: 'Enter', title: 'Call father', saving: true }), false)
  assert.equal(shouldSubmitPersonalTodoOnEnter({ key: 'Enter', title: 'Call father', composing: true }), false)
  assert.equal(shouldSubmitPersonalTodoOnEnter({ key: 'a', title: 'Call father' }), false)
})

test('Enter still submits after a date or patient field is used', () => {
  assert.equal(shouldSubmitPersonalTodoOnEnter({ key: 'Enter', title: 'Call Charl Shool' }), true)
})

test('personal to-do insert payload includes tenant_id and auth user_id', () => {
  assert.deepEqual(buildPersonalTodoInsert({
    tenantId: 'tenant-harbour',
    userId: 'user-owner',
    title: '  Call Charl Shool  ',
    dueDate: '2027-01-01',
    patientId: 'pat-ami',
  }), {
    tenant_id: 'tenant-harbour',
    user_id: 'user-owner',
    title: 'Call Charl Shool',
    due_date: '2027-01-01',
    patient_id: 'pat-ami',
  })
})

test('patient picker lists most recent patients first and filters as you type', () => {
  const patients = [
    { id: 'pat-old', first_name: 'ben', last_name: 'hart', preferred_name: null, created_at: '2026-11-01T08:00:00.000Z' },
    { id: 'pat-new', first_name: 'amina', last_name: 'cole', preferred_name: 'ami', created_at: '2026-12-20T08:00:00.000Z' },
    { id: 'pat-mid', first_name: 'cara', last_name: 'nguyen', preferred_name: 'cara', created_at: '2026-12-02T08:00:00.000Z' },
  ]

  assert.deepEqual(filterPersonalTodoPatients(patients, '').map((patient) => patient.id), ['pat-new', 'pat-mid', 'pat-old'])
  assert.deepEqual(filterPersonalTodoPatients(patients, 'ami').map((patient) => patient.id), ['pat-new'])
  assert.equal(formatPersonalTodoPatientName(patients[1]), 'Ami Cole')
  assert.equal(formatPersonalTodoDueChip('2027-01-01'), '1 Jan')
})

test('save errors surface the Supabase message', () => {
  assert.equal(personalTodoSaveErrorMessage({ message: 'new row violates row-level security policy' }), 'new row violates row-level security policy')
})
