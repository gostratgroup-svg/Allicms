import assert from 'node:assert/strict'
import test from 'node:test'
import {
  formatPaymentTermsLabel,
  formatRelationshipLabel,
  invoiceLineDescription,
  isSelfRelationship,
} from './invoiceReview.ts'

test('self relationships stay hidden on the invoice summary', () => {
  assert.equal(isSelfRelationship('self', 'Cara Nguyen', 'Cara Nguyen'), true)
  assert.equal(isSelfRelationship('Self', 'Linh Nguyen', 'Cara Nguyen'), true)
  assert.equal(isSelfRelationship('', 'Cara Nguyen', 'Cara Nguyen'), true)
  assert.equal(isSelfRelationship('parent', 'Linh Nguyen', 'Cara Nguyen'), false)
})

test('payment terms and line descriptions stay readable', () => {
  assert.equal(formatPaymentTermsLabel(7), 'Payment terms: 7 days')
  assert.equal(formatPaymentTermsLabel('1'), 'Payment terms: 1 day')
  assert.equal(formatRelationshipLabel('parent_guardian'), 'parent guardian')
  assert.equal(invoiceLineDescription('', 'Occupational therapy session'), 'Occupational therapy session')
  assert.equal(invoiceLineDescription('Follow-up session', 'Occupational therapy session'), 'Follow-up session')
})
