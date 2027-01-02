import assert from 'node:assert/strict'
import test from 'node:test'
import {
  formatIcd10Codes,
  formatInvoiceLineCode,
  isValidIcd10Code,
  parseIcd10Codes,
  validateIcd10Codes,
} from './icd10.ts'

test('ICD-10 codes accept a letter, digits, and an optional dotted extension', () => {
  assert.equal(isValidIcd10Code('Z50.1'), true)
  assert.equal(isValidIcd10Code('f84.0'), true)
  assert.equal(isValidIcd10Code('A00'), true)
  assert.equal(isValidIcd10Code('Z50'), true)
  assert.equal(isValidIcd10Code('501'), false)
  assert.equal(isValidIcd10Code('ZZ1'), false)
})

test('multiple ICD-10 codes stay unique and readable', () => {
  assert.deepEqual(parseIcd10Codes('z50.1, F84.0; z50.1'), ['Z50.1', 'F84.0'])
  assert.equal(formatIcd10Codes(['z50.1', 'F84.0']), 'Z50.1, F84.0')
  assert.equal(validateIcd10Codes('Z50.1, BAD'), 'BAD is not a valid ICD-10 code. Use a letter, two digits, and an optional dot with an extension, such as Z50.1.')
  assert.equal(validateIcd10Codes('Z50.1'), '')
})

test('invoice line codes show ICD-10 with the tariff code in brackets', () => {
  assert.equal(formatInvoiceLineCode('Z50.1', '66108'), 'Z50.1 (66108)')
  assert.equal(formatInvoiceLineCode('Z50.1, F84.0', '66108'), 'Z50.1, F84.0 (66108)')
  assert.equal(formatInvoiceLineCode('', '66108'), '66108')
  assert.equal(formatInvoiceLineCode('Z50.1', ''), 'Z50.1')
})
