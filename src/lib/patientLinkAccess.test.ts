import assert from 'node:assert/strict'
import test from 'node:test'
import { coarseUserAgent, currentPatientLinkUrl, formatPatientLinkUntil } from './patientLinkAccess.ts'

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
