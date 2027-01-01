import assert from 'node:assert/strict'
import test from 'node:test'
import {
  aggregatePracticeReport,
  emptyPracticeReport,
  fictionalPracticeReport,
  formatPercentChip,
  formatReportMoney,
  isPracticeReportEmpty,
  percentChange,
  resolveReportDateRange,
  type ReportBooking,
  type ReportInvoice,
  type ReportInvoiceLine,
  type ReportPayment,
} from './practiceReport.ts'

const lookups = {
  therapists: [
    { id: 'therapist-a', display_name: 'Amina Patel' },
    { id: 'therapist-b', display_name: 'Leo Martins' },
  ],
  locations: [{ id: 'loc-1', location_name: 'Gardens rooms' }],
}

const invoices: ReportInvoice[] = [
  {
    id: 'inv-1',
    invoice_status: 'paid',
    payment_status: 'paid',
    total_amount: 1200,
    balance_due: 0,
    due_date: '2027-01-10',
    invoice_date: '2027-01-03',
    issued_at: '2027-01-03T08:00:00Z',
    therapist_profile_id: 'therapist-a',
    practice_location_id: 'loc-1',
    currency_code: 'ZAR',
  },
  {
    id: 'inv-2',
    invoice_status: 'awaiting_payment',
    payment_status: 'unpaid',
    total_amount: 800,
    balance_due: 800,
    due_date: '2026-12-20',
    invoice_date: '2026-12-12',
    issued_at: '2026-12-12T08:00:00Z',
    therapist_profile_id: 'therapist-b',
    practice_location_id: 'loc-1',
    currency_code: 'ZAR',
  },
  {
    id: 'inv-3',
    invoice_status: 'draft',
    payment_status: 'unpaid',
    total_amount: 500,
    balance_due: 500,
    due_date: '2027-01-20',
    invoice_date: '2027-01-08',
    issued_at: null,
    therapist_profile_id: 'therapist-a',
    practice_location_id: 'loc-1',
    currency_code: 'ZAR',
  },
]

const invoiceLines: ReportInvoiceLine[] = [
  { invoice_id: 'inv-1', procedure_name: 'Follow-up session', quantity: 1, line_total: 1200 },
  { invoice_id: 'inv-2', procedure_name: 'Initial assessment', quantity: 1, line_total: 800 },
]

const payments: ReportPayment[] = [
  {
    amount: 1200,
    payment_date: '2027-01-06',
    payment_method: 'eft',
    payment_status: 'allocated',
    therapist_profile_id: 'therapist-a',
    practice_location_id: 'loc-1',
  },
  {
    amount: 400,
    payment_date: '2026-12-18',
    payment_method: 'card',
    payment_status: 'allocated',
    therapist_profile_id: 'therapist-b',
    practice_location_id: 'loc-1',
  },
  {
    amount: 200,
    payment_date: '2027-01-07',
    payment_method: 'cash',
    payment_status: 'reversed',
    therapist_profile_id: 'therapist-a',
    practice_location_id: 'loc-1',
  },
]

const bookings: ReportBooking[] = [
  {
    patient_id: 'patient-new',
    therapist_profile_id: 'therapist-a',
    practice_location_id: 'loc-1',
    booking_status: 'completed',
    start_at: '2027-01-05T07:00:00Z',
    duration_minutes: 50,
  },
  {
    patient_id: 'patient-return',
    therapist_profile_id: 'therapist-b',
    practice_location_id: 'loc-1',
    booking_status: 'completed',
    start_at: '2026-12-08T08:00:00Z',
    duration_minutes: 50,
  },
  {
    patient_id: 'patient-return',
    therapist_profile_id: 'therapist-b',
    practice_location_id: 'loc-1',
    booking_status: 'no_show',
    start_at: '2027-01-09T08:00:00Z',
    duration_minutes: 50,
  },
  {
    patient_id: 'patient-cancel',
    therapist_profile_id: 'therapist-a',
    practice_location_id: 'loc-1',
    booking_status: 'cancelled',
    start_at: '2027-01-12T09:00:00Z',
    duration_minutes: 50,
  },
]

test('this month uses the calendar month and compares with last month', () => {
  const range = resolveReportDateRange('this_month', 'Africa/Johannesburg', undefined, undefined, new Date('2027-01-15T10:00:00Z'))
  assert.equal(range.start, '2027-01-01')
  assert.equal(range.end, '2027-01-31')
  assert.equal(range.prevStart, '2026-12-01')
  assert.equal(range.prevEnd, '2026-12-31')
})

test('custom ranges compare with the previous period of equal length', () => {
  const range = resolveReportDateRange('custom', 'Africa/Johannesburg', '2027-01-10', '2027-01-16')
  assert.equal(range.prevStart, '2027-01-03')
  assert.equal(range.prevEnd, '2027-01-09')
})

test('percent chips stay honest when the previous period is empty', () => {
  assert.equal(percentChange(120, 100), 20)
  assert.equal(percentChange(0, 0), 0)
  assert.equal(percentChange(50, 0), null)
  assert.deepEqual(formatPercentChip(12.4), { label: '+12%', tone: 'success' })
  assert.deepEqual(formatPercentChip(-8.2), { label: '-8%', tone: 'danger' })
})

test('aggregation ignores drafts and reversed payments, and buckets overdue balances', () => {
  const range = resolveReportDateRange('this_month', 'Africa/Johannesburg', undefined, undefined, new Date('2027-01-15T10:00:00Z'))
  const report = aggregatePracticeReport({
    invoices,
    invoiceLines,
    payments,
    bookings,
    lookups,
    range,
    timeZone: 'Africa/Johannesburg',
    today: '2027-01-15',
  })

  assert.equal(report.kpis.revenue_invoiced, 1200)
  assert.equal(report.kpis.revenue_invoiced_prev, 800)
  assert.equal(report.kpis.payments_received, 1200)
  assert.equal(report.kpis.payments_received_prev, 400)
  assert.equal(report.kpis.outstanding, 800)
  assert.equal(report.ageing.days_0_30, 800)
  assert.equal(report.kpis.bookings, 3)
  assert.equal(report.bookings_by_status.completed, 1)
  assert.equal(report.bookings_by_status.cancelled, 1)
  assert.equal(report.bookings_by_status.no_show, 1)
  assert.equal(report.kpis.attendance_rate, 50)
  assert.equal(report.kpis.new_patients, 1)
  assert.equal(report.patient_mix.returning_patients, 1)
  assert.equal(report.revenue_by_service[0]?.name, 'Follow-up session')
  assert.equal(report.payment_methods[0]?.method, 'eft')
  assert.equal(report.utilisation_by_therapist[0]?.name, 'Amina Patel')
})

test('therapist filter keeps only that therapist’s invoices and bookings', () => {
  const range = resolveReportDateRange('this_month', 'Africa/Johannesburg', undefined, undefined, new Date('2027-01-15T10:00:00Z'))
  const report = aggregatePracticeReport({
    invoices,
    invoiceLines,
    payments,
    bookings,
    lookups,
    range,
    timeZone: 'Africa/Johannesburg',
    therapistId: 'therapist-a',
    today: '2027-01-15',
  })

  assert.equal(report.kpis.revenue_invoiced, 1200)
  assert.equal(report.kpis.outstanding, 0)
  assert.equal(report.kpis.bookings, 2)
  assert.equal(report.revenue_by_therapist.length, 1)
})

test('report money uses the requested rand format', () => {
  assert.equal(formatReportMoney(1234.56), 'R 1 234,56')
})

test('empty reports are detected and fictional fixtures stay aggregate-only', () => {
  assert.equal(isPracticeReportEmpty(emptyPracticeReport()), true)
  const fixture = fictionalPracticeReport()
  assert.equal(isPracticeReportEmpty(fixture), false)
  assert.equal(JSON.stringify(fixture).includes('patient-'), false)
})
