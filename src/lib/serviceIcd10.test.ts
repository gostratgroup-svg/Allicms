import assert from 'node:assert/strict'
import test from 'node:test'
import { prefillWrapUpIcd10, serviceDefaultIcd10 } from './serviceIcd10.ts'

test('service ICD-10 prefers the dedicated column and falls back to saved metadata', () => {
  assert.equal(serviceDefaultIcd10({ icd10_code: 'Z50.1', metadata: { icd10_code: 'F84.0' } }), 'Z50.1')
  assert.equal(serviceDefaultIcd10({ icd10_code: null, metadata: { icd10_code: 'F84.0' } }), 'F84.0')
  assert.equal(serviceDefaultIcd10({ procedure_code: '66108' } as never), '')
})

test('wrap-up keeps an existing ICD-10 and otherwise uses the service default', () => {
  assert.equal(prefillWrapUpIcd10('F84.0', 'Z50.1'), 'F84.0')
  assert.equal(prefillWrapUpIcd10('', 'Z50.1'), 'Z50.1')
  assert.equal(prefillWrapUpIcd10(null, ''), '')
})
