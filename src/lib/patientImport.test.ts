import assert from 'node:assert/strict'
import test from 'node:test'
import {
  autoMatchPatientHeaders,
  duplicateReasonsForRow,
  emptyPatientImportValues,
  importablePatientRows,
  parseCsv,
  parseImportDate,
  previewPatientImportRows,
  validatePatientImportValues,
} from './patientImport.ts'

test('spreadsheet headings for patient files are matched even when wording varies', () => {
  const mapping = autoMatchPatientHeaders(['Name', 'Surname', 'DOB', 'ID', 'Email', 'Cell', 'Medical aid', 'Guardian'])
  assert.equal(mapping.first_name, 0)
  assert.equal(mapping.last_name, 1)
  assert.equal(mapping.date_of_birth, 2)
  assert.equal(mapping.id_number, 3)
  assert.equal(mapping.email, 4)
  assert.equal(mapping.phone, 5)
  assert.equal(mapping.has_medical_aid, 6)
  assert.equal(mapping.responsible_full_name, 7)
})

test('South African and ISO dates are accepted', () => {
  assert.equal(parseImportDate('2016-04-12'), '2016-04-12')
  assert.equal(parseImportDate('12/04/2016'), '2016-04-12')
  assert.equal(parseImportDate('12-04-2016'), '2016-04-12')
  assert.equal(parseImportDate('32/01/2016'), null)
  assert.equal(parseImportDate('not a date'), null)
})

test('missing names, bad emails and incomplete emergency contacts are flagged', () => {
  const values = emptyPatientImportValues()
  values.email = 'not-an-email'
  values.emergency_full_name = 'Sam Cole'
  const problems = validatePatientImportValues(values)
  assert.ok(problems.includes('First name is required'))
  assert.ok(problems.includes('Surname is required'))
  assert.ok(problems.includes('Add a date of birth or ID number'))
  assert.ok(problems.includes('Email address is not valid'))
  assert.ok(problems.includes('Emergency contact needs both a name and a phone number'))
})

test('likely duplicates match existing patients by ID, email, or name and date of birth', () => {
  const values = emptyPatientImportValues()
  values.first_name = 'Amina'
  values.last_name = 'Cole'
  values.date_of_birth = '2016-04-12'
  values.email = 'ami.cole@example.test'
  values.id_number = '1604120000000'
  const existing = [{
    id: 'pat-ami',
    first_name: 'Amina',
    last_name: 'Cole',
    date_of_birth: '2016-04-12',
    id_number: '1604120000000',
    email: 'ami.cole@example.test',
    patient_number: 'HK-1001',
  }]
  const reasons = duplicateReasonsForRow(values, existing, [], 2)
  assert.ok(reasons.some((reason) => reason.includes('Same ID number')))
})

test('preview flags an error row and a duplicate row, and keeps a clean row ready', () => {
  const table = parseCsv([
    'first_name,last_name,date_of_birth,email',
    'Amina,Cole,2016-04-12,ami.cole@example.test',
    ',Mokoena,not-a-date,bad-email',
    'Lebo,Naidoo,12/04/1990,lebo.naidoo@example.test',
  ].join('\n'))
  const rows = previewPatientImportRows(table, autoMatchPatientHeaders(table[0]), [{
    id: 'pat-ami',
    first_name: 'Amina',
    last_name: 'Cole',
    date_of_birth: '2016-04-12',
    email: 'ami.cole@example.test',
    patient_number: 'HK-1001',
  }])
  assert.equal(rows[0].duplicateReasons.length > 0, true)
  assert.equal(rows[0].skip, true)
  assert.ok(rows[1].problems.length >= 2)
  assert.equal(rows[1].skip, true)
  assert.equal(rows[2].problems.length, 0)
  assert.equal(rows[2].duplicateReasons.length, 0)
  assert.equal(rows[2].skip, false)
  assert.equal(importablePatientRows(rows).length, 1)
  assert.equal(rows[2].date_of_birth, '1990-04-12')
})
