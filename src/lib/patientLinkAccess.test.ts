import assert from 'node:assert/strict'
import test from 'node:test'
import { coarseUserAgent, currentPatientLinkUrl, formatPatientLinkUntil, patientLinkOnboardingOutstanding, patientLinkPatientDisplayName, patientLinkStaffLabel } from './patientLinkAccess.ts'

test('copied Patient Link urls use the current origin when a window exists', () => {
  assert.equal(
    currentPatientLinkUrl('bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'),
    'https://allidesk.co.za/p/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
  )
})

test('coarse user agent keeps browser and device family only', () => {
  assert.equal(coarseUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36'), 'Chrome on Windows')
  assert.equal(coarseUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1'), 'Safari on iPhone or iPad')
})

test('staff Patient Link status formats the expiry date', () => {
  assert.match(formatPatientLinkUntil('2027-01-31T00:00:00.000Z'), /2027/)
})

test('staff Patient Link bar labels stay active without a date', () => {
  assert.equal(patientLinkStaffLabel({ active: true, active_until: null }), 'Patient Link: active')
  assert.equal(patientLinkStaffLabel({ active: false, link_status: 'revoked' }), 'Patient Link: switched off')
})

test('Patient Link display names prefer the preferred name then first name', () => {
  assert.equal(patientLinkPatientDisplayName({ preferred_name: 'Ami', first_name: 'Amina', last_name: 'Cole' }), 'Ami Cole')
  assert.equal(patientLinkPatientDisplayName({ first_name: 'Charl', last_name: 'Spurgon' }), 'Charl Spurgon')
  assert.equal(patientLinkPatientDisplayName({ display_name: 'Amina Cole' }), 'Amina Cole')
  assert.equal(patientLinkPatientDisplayName({ preferred_name: 'chante', last_name: 'mokoena' }), 'Chante Mokoena')
})

test('Patient Link sections stay gated until intake and onboarding forms are complete', () => {
  assert.equal(patientLinkOnboardingOutstanding(null), true)
  assert.equal(patientLinkOnboardingOutstanding({ ok: true, requires_intake: true, details_submitted: false } as never), true)
  assert.equal(patientLinkOnboardingOutstanding({ ok: true, requires_intake: true, requires_forms: true, forms: [{ form_id: 'form-1' }] }), true)
  assert.equal(patientLinkOnboardingOutstanding({ ok: true, requires_intake: false, requires_forms: false, forms: [] }), false)
})
