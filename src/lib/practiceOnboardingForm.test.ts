import assert from 'node:assert/strict'
import test from 'node:test'
import {
  canonicalProvince,
  emptyPracticeOnboardingDetails,
  firstPracticeOnboardingErrorField,
  isSouthAfricanPostalCode,
  validatePracticeOnboardingForm,
} from './practiceOnboardingForm.ts'

const completeDetails = {
  ...emptyPracticeOnboardingDetails,
  legal_name: 'Harbour Kids Therapy Pty Ltd',
  trading_name: 'Harbour Kids Therapy',
  main_email: 'hello@harbourkids.example',
  main_phone: '011 555 0100',
  address_line_1: '12 Oak Avenue',
  suburb: 'Parkhurst',
  city: 'Johannesburg',
  province: 'Gauteng',
  postal_code: '2193',
}

test('accepts Gauteng when it is the stored province value', () => {
  const errors = validatePracticeOnboardingForm(completeDetails, 'HarbourKids1', 'HarbourKids1')
  assert.equal(errors.province, undefined)
  assert.deepEqual(errors, {})
})

test('accepts Gauteng even when the visible label uses different casing', () => {
  assert.equal(canonicalProvince(' gauteng '), 'Gauteng')
  const errors = validatePracticeOnboardingForm(
    { ...completeDetails, province: 'gauteng' },
    'HarbourKids1',
    'HarbourKids1',
  )
  assert.equal(errors.province, undefined)
})

test('asks for a province only when none is stored', () => {
  const errors = validatePracticeOnboardingForm(
    { ...completeDetails, province: '' },
    'HarbourKids1',
    'HarbourKids1',
  )
  assert.equal(errors.province, 'Please choose a province.')
})

test('rejects postal codes that are not 4 digits', () => {
  assert.equal(isSouthAfricanPostalCode('2193'), true)
  assert.equal(isSouthAfricanPostalCode('21§95'), false)
  const errors = validatePracticeOnboardingForm(
    { ...completeDetails, postal_code: '21§95' },
    'HarbourKids1',
    'HarbourKids1',
  )
  assert.equal(errors.postal_code, 'Please enter a 4-digit South African postal code.')
})

test('returns the first invalid field in form order', () => {
  const errors = validatePracticeOnboardingForm(
    { ...completeDetails, legal_name: '', postal_code: '21§95' },
    'short',
    'short',
  )
  assert.equal(firstPracticeOnboardingErrorField(errors), 'legal_name')
})
