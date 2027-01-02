import assert from 'node:assert/strict'
import test from 'node:test'
import { buildFinancialPdfBytes } from './financePdf.ts'
import { buildInvoicePdfDefinition, safePdfFilename } from './invoicePdf.ts'
import { formatClockDateTime } from './formatTime.ts'

test('invoice PDF bytes use the shared invoice layout and stay a PDF', () => {
  const definition = buildInvoicePdfDefinition({
    invoice: {
      invoice_number: 'INV-1001',
      invoice_date: '2026-07-01',
      due_date: '2026-07-08',
      invoice_status: 'awaiting_payment',
      payment_status: 'unpaid',
      currency_code: 'ZAR',
      subtotal_amount: 850,
      tax_total: 0,
      total_amount: 850,
      amount_paid: 0,
      balance_due: 850,
    },
    issuer: {
      practice_trading_name: 'Example Practice',
      practice_legal_name: 'Example Practice Pty Ltd',
      practice_email: 'accounts@example.com',
      practice_phone: '0100000000',
      practice_website: 'https://example.com',
      practice_registration_number: 'PR-1',
      practice_vat_number: null,
      practice_address: { display: '1 Main Road' },
      location_name: 'Main rooms',
      location_address: {},
      therapist_name: 'Therapist A',
      therapist_profession: 'Occupational Therapist',
      therapist_practice_number: 'TP-1',
      practice_number: '0123456',
      bank_account_holder: 'Example Practice',
      bank_name: 'Example Bank',
      bank_account_number: '123456789',
      bank_branch_code: '000000',
      bank_account_type: 'cheque',
      invoice_footer: 'Payment is due by the date shown above.',
      payment_instructions: null,
      payment_reference_instruction: 'Use your SURNAME as reference',
      branding: { primary_colour: '#23176F' },
      snapshot: {},
    },
    party: {
      responsible_party_name: 'Alex Example',
      patient_full_name: 'Alex Example',
      billing_email: 'alex@example.com',
      billing_phone: '0100000001',
      billing_address: { display: '2 Side Street' },
      patient_number: 'P-100',
      patient_date_of_birth: '2014-01-01',
      patient_icd10_code: null,
      medical_aid_context: {
        has_medical_aid: true,
        scheme: 'Bankmed',
        plan: 'Plus',
        membership_number: '998877',
        main_member_name: 'Alex Example',
        main_member_id_number: '8001010000000',
      },
    },
    lines: [{
      procedure_name: 'Follow-up session',
      procedure_code: '66108',
      description: 'Fictional session',
      service_date: '2026-07-01',
      quantity: 1,
      unit_price: 850,
      tax_amount: 0,
      line_total: 850,
      currency_code: 'ZAR',
      icd10_code: 'Z50.1',
    }],
    generatedAt: '1 Jul 2026, 09:00',
  })

  const bytes = buildFinancialPdfBytes(definition)
  const pdf = new TextDecoder().decode(bytes)
  assert.equal(pdf.startsWith('%PDF-1.4'), true)
  assert.match(pdf, / c\n/)
  assert.match(pdf, /INV-1001/)
  assert.match(pdf, /Example Practice/)
  assert.match(pdf, /Follow-up session/)
  assert.match(pdf, /Z50\.1 \\\(66108\\\)/)
  assert.doesNotMatch(pdf, /\| Z50\.1/)
  assert.match(pdf, /0123456/)
  assert.match(pdf, /Bankmed/)
  assert.match(pdf, /\(BALANCE\)/)
  assert.doesNotMatch(pdf, /OUTSTANDING BALANCE/)
  assert.equal((pdf.match(/Use your SURNAME as reference/g) ?? []).length, 1)
  assert.equal(definition.invoiceLayout?.terms?.includes('SURNAME'), false)
  assert.equal(definition.table?.rows[0]?.notes?.includes('Z50.1 (66108)'), true)
  assert.match(pdf, /\(TAX\)/)
  assert.doesNotMatch(pdf, /\(VAT\)/)
  assert.equal(definition.totals.some((row) => row[0] === 'Tax'), true)
  assert.equal(safePdfFilename('invoice-INV-1001'), 'invoice-inv-1001.pdf')

  const timedDefinition = buildInvoicePdfDefinition({
    invoice: {
      invoice_number: 'INV-1001',
      invoice_date: '2026-07-01',
      due_date: '2026-07-08',
      invoice_status: 'awaiting_payment',
      payment_status: 'unpaid',
      currency_code: 'ZAR',
      subtotal_amount: 850,
      tax_total: 0,
      total_amount: 850,
      amount_paid: 0,
      balance_due: 850,
    },
    issuer: null,
    party: null,
    lines: [],
  })
  assert.match(timedDefinition.generatedAt || '', /\d{2}:\d{2}/)
  assert.doesNotMatch(timedDefinition.generatedAt || '', /am|pm/i)
  assert.equal(
    buildInvoicePdfDefinition({
      invoice: {
        invoice_number: 'INV-1001',
        invoice_date: '2026-07-01',
        due_date: '2026-07-08',
        invoice_status: 'awaiting_payment',
        payment_status: 'unpaid',
        currency_code: 'ZAR',
        subtotal_amount: 850,
        tax_total: 0,
        total_amount: 850,
        amount_paid: 0,
        balance_due: 850,
      },
      issuer: null,
      party: null,
      lines: [],
      generatedAt: formatClockDateTime('2027-01-02T12:30:00.000Z'),
    }).generatedAt,
    '02 Jan 2027, 14:30',
  )

  const vatDefinition = buildInvoicePdfDefinition({
    invoice: {
      invoice_number: 'INV-1001',
      invoice_date: '2026-07-01',
      due_date: '2026-07-08',
      invoice_status: 'awaiting_payment',
      payment_status: 'unpaid',
      currency_code: 'ZAR',
      subtotal_amount: 850,
      tax_total: 127.5,
      total_amount: 977.5,
      amount_paid: 0,
      balance_due: 977.5,
      vat_registered: true,
    },
    issuer: null,
    party: null,
    lines: [],
  })
  assert.equal(vatDefinition.totals.some((row) => row[0] === 'VAT'), true)
})
