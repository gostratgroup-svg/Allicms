import assert from 'node:assert/strict'
import test from 'node:test'
import {
  appendResourcesToFeedbackBody,
  invoiceDestinationLabel,
  isInvoiceConfirmed,
  selectTodayWrapUpSessions,
  wrapUpStepNumber,
} from './sessionWrapUp.ts'

test('invoice destination follows the practice billing cycle', () => {
  assert.equal(
    invoiceDestinationLabel({ billingMetadata: { billing_cycle: 'per_statement' }, recipientEmail: 'ami.cole@example.test' }),
    'Added to the monthly statement',
  )
  assert.equal(
    invoiceDestinationLabel({ billingMetadata: { billing_cycle: 'per_invoice' }, recipientEmail: 'ami.cole@example.test' }),
    'Emailed to ami.cole@example.test',
  )
  assert.equal(
    invoiceDestinationLabel({ billingMetadata: { billing_cycle: 'per_invoice' }, recipientEmail: null }),
    'Emailed when a billing email is on file',
  )
})

test('confirmed invoice statuses include later issued states', () => {
  assert.equal(isInvoiceConfirmed('confirmed'), true)
  assert.equal(isInvoiceConfirmed('issued'), true)
  assert.equal(isInvoiceConfirmed('draft'), false)
  assert.equal(isInvoiceConfirmed(null), false)
})

test('wrap-up step numbers stay on the four working steps', () => {
  assert.equal(wrapUpStepNumber('invoice'), 1)
  assert.equal(wrapUpStepNumber('todos'), 4)
  assert.equal(wrapUpStepNumber('summary'), 4)
})

test('today wrap-up queue includes ended sessions and completed sessions still waiting on invoice or notes', () => {
  const items = selectTodayWrapUpSessions({
    todayKey: '2027-01-01',
    timeZone: 'Africa/Johannesburg',
    now: new Date('2027-01-01T12:30:00+02:00'),
    patientNameById: new Map([
      ['pat-1', 'Ami Cole'],
      ['pat-2', 'Ben Hart'],
      ['pat-3', 'Cara Nguyen'],
      ['pat-4', 'Drew Singh'],
    ]),
    bookings: [
      { id: 'book-1', patient_id: 'pat-1', booking_status: 'confirmed', start_at: '2027-01-01T08:00:00+02:00', end_at: '2027-01-01T09:00:00+02:00' },
      { id: 'book-2', patient_id: 'pat-2', booking_status: 'completed', start_at: '2027-01-01T09:00:00+02:00', end_at: '2027-01-01T10:00:00+02:00' },
      { id: 'book-3', patient_id: 'pat-3', booking_status: 'confirmed', start_at: '2027-01-01T14:00:00+02:00', end_at: '2027-01-01T15:00:00+02:00' },
      { id: 'book-4', patient_id: 'pat-4', booking_status: 'completed', start_at: '2027-01-01T10:00:00+02:00', end_at: '2027-01-01T11:00:00+02:00' },
    ],
    sessions: [
      { id: 'ses-1', booking_id: 'book-1', patient_id: 'pat-1', session_status: 'in_progress' },
      { id: 'ses-2', booking_id: 'book-2', patient_id: 'pat-2', session_status: 'completed' },
      { id: 'ses-3', booking_id: 'book-3', patient_id: 'pat-3', session_status: 'not_started' },
      { id: 'ses-4', booking_id: 'book-4', patient_id: 'pat-4', session_status: 'completed' },
    ],
    invoices: [
      { session_id: 'ses-2', invoice_status: 'draft' },
      { session_id: 'ses-4', invoice_status: 'confirmed' },
    ],
    processNoteOutstandingBySessionId: new Map([
      ['ses-2', false],
      ['ses-4', false],
    ]),
  })

  assert.deepEqual(items.map((item) => item.sessionId), ['ses-1', 'ses-2'])
})

test('resource links are appended to the feedback body', () => {
  assert.equal(
    appendResourcesToFeedbackBody('Please try this at home.', 'Resources from your practice\n- Home programme: https://example.test/r/abc'),
    'Please try this at home.\n\nResources from your practice\n- Home programme: https://example.test/r/abc',
  )
})
