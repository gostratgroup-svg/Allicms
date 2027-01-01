import assert from 'node:assert/strict'
import test from 'node:test'
import { isSignaturePngDataUrl, signatureImageSrc } from './patientLinkSignature.ts'

const samplePng = `data:image/png;base64,${'A'.repeat(140)}`

test('a drawn signature must be a small PNG data URL', () => {
  assert.equal(isSignaturePngDataUrl(''), false)
  assert.equal(isSignaturePngDataUrl('Charl Spurgon'), false)
  assert.equal(isSignaturePngDataUrl('data:image/svg+xml;base64,AAAA'), false)
  assert.equal(isSignaturePngDataUrl(samplePng), true)
  assert.equal(signatureImageSrc(samplePng), samplePng)
  assert.equal(signatureImageSrc('https://example.test/signature.png'), '')
})
