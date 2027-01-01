import assert from 'node:assert/strict'
import test from 'node:test'
import { daysPastDue, sortUnpaidInvoices } from './overview.ts'
import { openPersonalTodoCount, sortPersonalTodos } from './personalTodos.ts'
import { selectOverviewTodos, type OverviewTodoRoleScope } from './overviewTodos.ts'

const patients = [
  { id: 'pat-1', first_name: 'Amina', last_name: 'Cole', preferred_name: 'Ami' },
  { id: 'pat-2', first_name: 'Ben', last_name: 'Hart', preferred_name: null },
  { id: 'pat-3', first_name: 'Cara', last_name: 'Nguyen', preferred_name: 'Cara' },
]

const bookings = [
  { id: 'book-1', patient_id: 'pat-1', therapist_profile_id: 'ther-1', booking_status: 'completed', start_at: '2026-12-20T08:00:00.000Z', end_at: '2026-12-20T09:00:00.000Z' },
  { id: 'book-2', patient_id: 'pat-2', therapist_profile_id: 'ther-2', booking_status: 'completed', start_at: '2026-12-21T08:00:00.000Z', end_at: '2026-12-21T09:00:00.000Z' },
  { id: 'book-3', patient_id: 'pat-3', therapist_profile_id: 'ther-1', booking_status: 'scheduled', start_at: '2026-12-30T08:00:00.000Z', end_at: '2026-12-30T09:00:00.000Z' },
  { id: 'book-4', patient_id: 'pat-1', therapist_profile_id: 'ther-1', booking_status: 'cancelled', start_at: '2026-12-18T08:00:00.000Z', end_at: '2026-12-18T09:00:00.000Z' },
]

const sessions = [
  { id: 'ses-1', booking_id: 'book-1', patient_id: 'pat-1', therapist_profile_id: 'ther-1', session_status: 'completed', scheduled_end_at: '2026-12-20T09:00:00.000Z', completed_at: '2026-12-20T09:05:00.000Z', scheduled_start_at: '2026-12-20T08:00:00.000Z' },
  { id: 'ses-2', booking_id: 'book-2', patient_id: 'pat-2', therapist_profile_id: 'ther-2', session_status: 'completed', scheduled_end_at: '2026-12-21T09:00:00.000Z', completed_at: '2026-12-21T09:02:00.000Z', scheduled_start_at: '2026-12-21T08:00:00.000Z' },
  { id: 'ses-3', booking_id: 'book-3', patient_id: 'pat-3', therapist_profile_id: 'ther-1', session_status: 'in_progress', scheduled_end_at: '2026-12-30T09:00:00.000Z', completed_at: null, scheduled_start_at: '2026-12-30T08:00:00.000Z' },
  { id: 'ses-4', booking_id: 'book-4', patient_id: 'pat-1', therapist_profile_id: 'ther-1', session_status: 'cancelled', scheduled_end_at: '2026-12-18T09:00:00.000Z', completed_at: null, scheduled_start_at: '2026-12-18T08:00:00.000Z' },
]

const adminScope: OverviewTodoRoleScope = {
  role: 'admin',
  therapistProfileId: null,
  canViewClinical: true,
  canManageFinance: true,
}

const therapistScope: OverviewTodoRoleScope = {
  role: 'therapist',
  therapistProfileId: 'ther-1',
  canViewClinical: true,
  canManageFinance: false,
}

const financeScope: OverviewTodoRoleScope = {
  role: 'finance',
  therapistProfileId: null,
  canViewClinical: false,
  canManageFinance: true,
}

const now = new Date('2026-12-28T12:00:00.000Z')

test('admin sees incomplete process notes and one wrap-up action per unfinished session', () => {
  const items = selectOverviewTodos({
    patients,
    bookings,
    sessions,
    clinicalNotes: [
      { booking_id: 'book-2', session_id: 'ses-2', note_type: 'process_note', note_status: 'draft' },
    ],
    skippedNotes: [],
    invoices: [
      { id: 'inv-draft', patient_id: 'pat-2', session_id: 'ses-2', invoice_status: 'draft', issued_at: null, invoice_date: '2026-12-21', draft_created_at: '2026-12-21T10:00:00.000Z', invoice_number: null, draft_reference: 'DR-2' },
      { id: 'inv-ready', patient_id: 'pat-3', session_id: null, invoice_status: 'confirmed', issued_at: null, invoice_date: '2026-12-22', draft_created_at: '2026-12-22T10:00:00.000Z', invoice_number: 'INV-3', draft_reference: 'DR-3' },
      { id: 'inv-issued', patient_id: 'pat-1', session_id: 'ses-1', invoice_status: 'issued', issued_at: '2026-12-20T12:00:00.000Z', invoice_date: '2026-12-20', draft_created_at: '2026-12-20T10:00:00.000Z', invoice_number: 'INV-1', draft_reference: 'DR-1' },
    ],
    scope: { ...adminScope, canWrapUp: true },
    now,
  })

  assert.deepEqual(items.map((item) => item.id), [
    'process-note:ses-1',
    'process-note:ses-2',
    'wrap-up:ses-2',
  ])
  assert.equal(items[0]?.patientName, 'Ami Cole')
  assert.equal(items[1]?.title, 'Finish process note')
  assert.equal(items[2]?.title, 'Wrap up session')
})

test('completed process notes and skipped notes drop out of the to-do list', () => {
  const items = selectOverviewTodos({
    patients,
    bookings,
    sessions,
    clinicalNotes: [
      { booking_id: 'book-1', session_id: 'ses-1', note_type: 'process_note', note_status: 'finalised' },
    ],
    skippedNotes: [
      { session_id: 'ses-2', metadata: { task_type: 'process_note', disposition: 'skipped' } },
    ],
    invoices: [
      { id: 'inv-1', patient_id: 'pat-1', session_id: 'ses-1', invoice_status: 'issued', issued_at: '2026-12-20T12:00:00.000Z', invoice_date: '2026-12-20', draft_created_at: '2026-12-20T10:00:00.000Z', invoice_number: 'INV-1', draft_reference: 'DR-1' },
      { id: 'inv-2', patient_id: 'pat-2', session_id: 'ses-2', invoice_status: 'issued', issued_at: '2026-12-21T12:00:00.000Z', invoice_date: '2026-12-21', draft_created_at: '2026-12-21T10:00:00.000Z', invoice_number: 'INV-2', draft_reference: 'DR-2' },
    ],
    scope: { ...adminScope, canWrapUp: true },
    now,
  })

  assert.deepEqual(items, [])
})

test('therapists only see their own outstanding process notes', () => {
  const items = selectOverviewTodos({
    patients,
    bookings,
    sessions,
    clinicalNotes: [],
    skippedNotes: [],
    invoices: [
      { id: 'inv-draft', patient_id: 'pat-2', session_id: 'ses-2', invoice_status: 'draft', issued_at: null, invoice_date: '2026-12-21', draft_created_at: '2026-12-21T10:00:00.000Z', invoice_number: null, draft_reference: 'DR-2' },
    ],
    scope: { ...therapistScope, canWrapUp: true },
    now,
  })

  assert.deepEqual(items.map((item) => item.id), ['process-note:ses-1', 'wrap-up:ses-1'])
})

test('finance users see wrap-up actions and not clinical notes', () => {
  const items = selectOverviewTodos({
    patients,
    bookings,
    sessions,
    clinicalNotes: [],
    skippedNotes: [],
    invoices: [
      { id: 'inv-review', patient_id: 'pat-1', session_id: 'ses-1', invoice_status: 'review_required', issued_at: null, invoice_date: '2026-12-20', draft_created_at: '2026-12-20T10:00:00.000Z', invoice_number: null, draft_reference: 'DR-1' },
    ],
    scope: { ...financeScope, canWrapUp: true },
    now,
  })

  assert.deepEqual(items.map((item) => item.id), ['wrap-up:ses-1', 'wrap-up:ses-2'])
  assert.equal(items[0]?.title, 'Wrap up session')
  assert.equal(items.some((item) => item.title === 'Review draft invoice'), false)
})

test('two unconfirmed invoices for one session still produce one wrap-up action', () => {
  const items = selectOverviewTodos({
    patients,
    bookings,
    sessions,
    clinicalNotes: [],
    skippedNotes: [],
    invoices: [
      { id: 'inv-old', patient_id: 'pat-1', session_id: 'ses-1', invoice_status: 'review_required', issued_at: null, invoice_date: '2026-12-20', draft_created_at: '2026-12-20T10:00:00.000Z', invoice_number: null, draft_reference: 'DR-1' },
      { id: 'inv-new', patient_id: 'pat-1', session_id: 'ses-1', invoice_status: 'draft', issued_at: null, invoice_date: '2026-12-20', draft_created_at: '2026-12-20T11:00:00.000Z', invoice_number: null, draft_reference: 'DR-1b' },
      { id: 'inv-issued', patient_id: 'pat-2', session_id: 'ses-2', invoice_status: 'awaiting_payment', issued_at: '2026-12-21T12:00:00.000Z', invoice_date: '2026-12-21', draft_created_at: '2026-12-21T10:00:00.000Z', invoice_number: 'INV-2', draft_reference: 'DR-2' },
    ],
    scope: { ...financeScope, canWrapUp: true },
    now,
  })

  assert.deepEqual(items.map((item) => item.id), ['wrap-up:ses-1'])
  assert.equal(items[0]?.invoiceId, 'inv-new')
})

test('practice actions keep earlier wrap-up items and leave today’s wrap-up to the button', () => {
  const items = selectOverviewTodos({
    patients,
    bookings: [
      ...bookings,
      { id: 'book-today', patient_id: 'pat-3', therapist_profile_id: 'ther-1', booking_status: 'completed', start_at: '2026-12-28T08:00:00.000Z', end_at: '2026-12-28T09:00:00.000Z' },
    ],
    sessions: [
      ...sessions,
      { id: 'ses-today', booking_id: 'book-today', patient_id: 'pat-3', therapist_profile_id: 'ther-1', session_status: 'completed', scheduled_end_at: '2026-12-28T09:00:00.000Z', completed_at: '2026-12-28T09:05:00.000Z', scheduled_start_at: '2026-12-28T08:00:00.000Z' },
    ],
    clinicalNotes: [],
    skippedNotes: [],
    invoices: [
      { id: 'inv-today', patient_id: 'pat-3', session_id: 'ses-today', invoice_status: 'draft', issued_at: null, invoice_date: '2026-12-28', draft_created_at: '2026-12-28T10:00:00.000Z', invoice_number: null, draft_reference: 'DR-TODAY' },
    ],
    scope: { ...financeScope, canWrapUp: true },
    now,
    todayKey: '2026-12-28',
    timeZone: 'UTC',
  })

  assert.equal(items.some((item) => item.id === 'wrap-up:ses-today'), false)
  assert.equal(items.some((item) => item.id === 'wrap-up:ses-1'), true)
  assert.equal(items.some((item) => item.id === 'wrap-up:ses-2'), true)
})

test('future appointments and cancelled sessions are not process-note todos', () => {
  const items = selectOverviewTodos({
    patients,
    bookings,
    sessions,
    clinicalNotes: [],
    skippedNotes: [],
    invoices: [],
    scope: { ...adminScope, canManageFinance: false },
    now,
  })

  assert.deepEqual(items.map((item) => item.sessionId), ['ses-1', 'ses-2'])
})

test('todos are sorted oldest first', () => {
  const items = selectOverviewTodos({
    patients,
    bookings,
    sessions,
    clinicalNotes: [],
    skippedNotes: [],
    invoices: [],
    scope: { ...adminScope, canWrapUp: true },
    now,
  })

  const dates = items.map((item) => item.occurredAt)
  assert.deepEqual(dates, [...dates].sort((left, right) => left.localeCompare(right)))
})

test('unpaid invoices sort overdue first with the most days overdue at the top', () => {
  const todayKey = '2026-12-28'
  const sorted = sortUnpaidInvoices([
    { id: 'current', due_date: '2026-12-30' },
    { id: 'late-3', due_date: '2026-12-25' },
    { id: 'late-20', due_date: '2026-12-08' },
    { id: 'no-due', due_date: null },
  ], todayKey)

  assert.deepEqual(sorted.map((invoice) => invoice.id), ['late-20', 'late-3', 'current', 'no-due'])
  assert.equal(daysPastDue('2026-12-08', todayKey), 20)
  assert.equal(daysPastDue('2026-12-30', todayKey), 0)
})

test('personal todos sort overdue first, then due date, then newest', () => {
  const sorted = sortPersonalTodos([
    { id: 'later', title: 'Send report', due_date: '2026-12-30', completed_at: null, created_at: '2026-12-20T10:00:00.000Z' },
    { id: 'overdue-old', title: 'Call father', due_date: '2026-12-20', completed_at: null, created_at: '2026-12-18T10:00:00.000Z' },
    { id: 'overdue-new', title: 'Phone school', due_date: '2026-12-20', completed_at: null, created_at: '2026-12-21T10:00:00.000Z' },
    { id: 'no-due', title: 'File notes', due_date: null, completed_at: null, created_at: '2026-12-22T10:00:00.000Z' },
  ], '2026-12-28')

  assert.deepEqual(sorted.map((todo) => todo.id), ['overdue-new', 'overdue-old', 'later', 'no-due'])
  assert.equal(openPersonalTodoCount(sorted), 4)
})
