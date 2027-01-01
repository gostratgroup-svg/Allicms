import assert from 'node:assert/strict'
import test from 'node:test'
import { coarseUserAgent, currentPatientLinkUrl, formatPatientLinkUntil, patientLinkIntakeReady, patientLinkOnboardingOutstanding, patientLinkPatientDisplayName, patientLinkSessionExpiryDelayMs, patientLinkShouldRedirectToOnboarding } from './patientLinkAccess.ts'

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

test('Patient Link does not treat a missing intake as a reason to leave the current tab', () => {
  assert.equal(patientLinkIntakeReady(null), false)
  assert.equal(patientLinkShouldRedirectToOnboarding({ portalActive: true, intake: null }), false)
  assert.equal(patientLinkShouldRedirectToOnboarding({
    portalActive: true,
    intake: { ok: true, requires_intake: false, requires_forms: false, forms: [] },
  }), false)
  assert.equal(patientLinkShouldRedirectToOnboarding({
    portalActive: true,
    intake: { ok: true, requires_intake: true, requires_forms: false, forms: [] },
  }), true)
})

test('Patient Link session expiry ignores a bad expiry time and caps a long wait', () => {
  assert.equal(patientLinkSessionExpiryDelayMs(undefined), null)
  assert.equal(patientLinkSessionExpiryDelayMs('not-a-date'), null)
  assert.equal(patientLinkSessionExpiryDelayMs('2027-01-01T00:00:00.000Z', Date.parse('2027-01-01T00:00:01.000Z')), 0)
  assert.equal(patientLinkSessionExpiryDelayMs('2027-01-01T00:01:00.000Z', Date.parse('2027-01-01T00:00:00.000Z')), 60_000)
  assert.equal(patientLinkSessionExpiryDelayMs('2099-01-01T00:00:00.000Z', Date.parse('2027-01-01T00:00:00.000Z')), 2_147_483_647)
})
