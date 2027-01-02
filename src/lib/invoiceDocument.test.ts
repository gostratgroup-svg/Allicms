import assert from 'node:assert/strict'
import test from 'node:test'
import { buildCompactInvoiceModel, medicalAidFromContext } from './invoiceDocument.ts'

test('compact invoice model includes practice number, ICD-10 tariff codes and medical aid', () => {
  const model = buildCompactInvoiceModel({
    invoice: {
      invoice_number: '0003202',
      invoice_date: '2026-10-19',
      due_date: '2026-10-26',
      currency_code: 'ZAR',
      subtotal_amount: 395,
      tax_total: 0,
      total_amount: 395,
      balance_due: 395,
      vat_registered: true,
    },
    issuer: {
      practice_trading_name: 'Example OT Practice',
      practice_legal_name: 'Example OT Practice',
      practice_email: 'accounts@example.test',
      practice_phone: '021 555 0100',
      practice_website: 'example.test',
      practice_vat_number: null,
      practice_address: { display: '12 Sample Street, Gardens, Cape Town, 8001, South Africa' },
      location_name: 'Gardens rooms',
      location_address: {},
      therapist_name: 'Jane Smith',
      therapist_profession: 'Occupational Therapist',
      therapist_practice_number: '0123456',
      practice_number: '0123456',
      bank_account_holder: 'Example OT Practice',
      bank_name: 'Example Bank',
      bank_account_number: '123456789',
      bank_branch_code: '250655',
      bank_account_type: 'cheque',
      invoice_footer: 'The practice does not claim directly from your medical aid.',
      payment_instructions: null,
      payment_reference_instruction: 'Use your SURNAME as reference',
      branding: { primary_colour: '#221672' },
      snapshot: {},
    },
    party: {
      responsible_party_name: 'Mrs Anna Example',
      patient_full_name: 'Ms Tom Example',
      billing_email: 'anna@example.test',
      billing_phone: '021 555 0101',
      billing_address: {},
      patient_date_of_birth: '2022-06-23',
      medical_aid_context: {
        has_medical_aid: true,
        scheme: 'Bankmed',
        plan: 'Plus',
        membership_number: '123456',
        main_member_name: 'Anna Example',
        main_member_id_number: '8001010000000',
      },
    },
    lines: [{
      procedure_name: '30 min Parent Feedback',
      procedure_code: '66108',
      description: null,
      quantity: 1,
      unit_price: 395,
      tax_amount: 0,
      line_total: 395,
      currency_code: 'ZAR',
      icd10_code: 'Z50.1',
      line_type: 'session_procedure',
    }],
  })

  assert.equal(model.invoiceTitle, 'Tax Invoice')
  assert.equal(model.practiceNumber, '0123456')
  assert.equal(model.practitionerName, 'Jane Smith')
  assert.equal(model.lines[0]?.code, 'Z50.1 (66108)')
  assert.equal(model.medicalAid?.schemeAndPlan, 'Bankmed Plus')
  assert.equal(model.paymentReference, 'Use your SURNAME as reference')
  assert.equal(medicalAidFromContext({ has_medical_aid: false }), null)
})
