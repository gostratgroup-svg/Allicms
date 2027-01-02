import assert from 'node:assert/strict'
import test from 'node:test'
import { buildFinancialPdfBytes } from './financePdf.ts'
import {
  buildPlatformInvoicePdfDefinition,
  canonicalPlanCode,
  displayInvoiceStatus,
  formatPlanCostSummary,
  formatPlatformMoney,
  invoiceDateForUsageMonth,
  monthlyPlatformCost,
  previousUsageMonth,
  usageMonthLabel,
  type PlatformInvoice,
} from './platformBilling.ts'

test('paid practices pay the base fee plus extra users, and free practices pay nothing', () => {
  assert.equal(monthlyPlatformCost({ planCode: 'paid', activeUserCount: 1 }), 499)
  assert.equal(monthlyPlatformCost({ planCode: 'paid', activeUserCount: 3 }), 897)
  assert.equal(monthlyPlatformCost({ planCode: 'starter', activeUserCount: 2 }), 698)
  assert.equal(monthlyPlatformCost({ planCode: 'free', activeUserCount: 4 }), 0)
  assert.equal(canonicalPlanCode('professional'), 'paid')
  assert.equal(canonicalPlanCode('free'), 'free')
})

test('plan cost summary stays readable for Super Admin and practice admins', () => {
  assert.equal(formatPlanCostSummary({
    plan_code: 'paid',
    active_user_count: 3,
    monthly_cost: 897,
    base_price_monthly: 499,
    additional_user_price: 199,
  }), `1 user + 2 extra · ${formatPlatformMoney(897)} / month`)
  assert.match(formatPlanCostSummary({
    plan_code: 'free',
    active_user_count: 1,
    monthly_cost: 0,
    base_price_monthly: 499,
    additional_user_price: 199,
  }), /Free/)
})

test('invoices are dated the first of the following month and name the month of use', () => {
  assert.deepEqual(previousUsageMonth(new Date('2027-01-02T08:00:00.000Z')), { year: 2026, month: 12 })
  assert.equal(invoiceDateForUsageMonth(2026, 12), '2027-01-01')
  assert.equal(usageMonthLabel(2027, 1), 'January 2027')
})

test('sent invoices become overdue after the due date', () => {
  assert.equal(displayInvoiceStatus({ invoice_status: 'sent', due_date: '2027-01-08' }, new Date('2027-01-09T10:00:00.000Z')), 'overdue')
  assert.equal(displayInvoiceStatus({ invoice_status: 'sent', due_date: '2027-01-08' }, new Date('2027-01-07T10:00:00.000Z')), 'sent')
  assert.equal(displayInvoiceStatus({ invoice_status: 'paid', due_date: '2027-01-01' }, new Date('2027-01-09T10:00:00.000Z')), 'paid')
})

test('AlliDesk invoice PDFs name the month of use and keep EFT details', () => {
  const invoice: PlatformInvoice = {
    id: 'inv-1',
    tenant_id: 'tenant-oak',
    practice_name: 'Oak & Ivy Therapy',
    invoice_number: 'AD-0001',
    invoice_status: 'sent',
    usage_year: 2026,
    usage_month: 12,
    usage_month_label: 'December 2026',
    invoice_date: '2027-01-01',
    due_date: '2027-01-08',
    billable_user_count: 3,
    additional_user_count: 2,
    base_price: 499,
    additional_user_price: 199,
    subtotal_amount: 897,
    vat_enabled: false,
    vat_rate: 0,
    vat_amount: 0,
    total_amount: 897,
    currency_code: 'ZAR',
    payment_reference: 'AD-0001',
    payment_provider: null,
    provider_reference: null,
    provider_status: null,
    paid_at: null,
    paid_method: null,
    sent_at: '2027-01-01T08:00:00.000Z',
    recipient_email: 'admin@oakivy.example',
    recipient_name: 'Lebo Mokoena',
    line_items: [
      { description: 'AlliDesk subscription, December 2026', detail: 'Platform fee for 1 user', quantity: 1, unit_price: 499, line_total: 499 },
      { description: 'Additional users x 2 at R199', detail: 'Highest active user count in December 2026', quantity: 2, unit_price: 199, line_total: 398 },
    ],
    issuer_snapshot: {
      company_name: 'Example AlliDesk Billing',
      bank_account_holder: 'Example Holder',
      bank_name: 'Example Bank',
      bank_account_number: '000111222',
      bank_branch_code: '000000',
      payment_terms_days: 7,
      paystack_enabled: false,
    },
  }

  const definition = buildPlatformInvoicePdfDefinition(invoice)
  const pdf = new TextDecoder().decode(buildFinancialPdfBytes(definition))
  assert.equal(pdf.startsWith('%PDF-1.4'), true)
  assert.match(pdf, /AD-0001/)
  assert.match(pdf, /December 2026/)
  assert.match(pdf, /Oak & Ivy Therapy/)
  assert.match(pdf, /Example Bank/)
  assert.doesNotMatch(pdf, /This practice is supported by/)
  assert.equal(definition.invoiceLayout?.documentLabel, 'AlliDesk invoice')
})
