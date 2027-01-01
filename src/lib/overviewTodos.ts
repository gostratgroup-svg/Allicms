import type { Database, Json } from './database.types.ts'
import { formatPatientPreferredName } from './overview.ts'
import { confirmableInvoiceStatuses, editableInvoiceStatuses } from './invoiceConfirm.ts'
import { isCompletedProcessNoteStatus, isSkippedProcessNote } from './processNotes.ts'

type PatientRow = Pick<Database['public']['Tables']['patients']['Row'], 'id' | 'first_name' | 'last_name' | 'preferred_name'>
type BookingRow = Pick<Database['public']['Tables']['bookings']['Row'], 'id' | 'patient_id' | 'therapist_profile_id' | 'booking_status' | 'start_at' | 'end_at'>
type SessionRow = Pick<
  Database['public']['Tables']['sessions']['Row'],
  'id' | 'booking_id' | 'patient_id' | 'therapist_profile_id' | 'session_status' | 'scheduled_end_at' | 'completed_at' | 'scheduled_start_at'
>
type ClinicalNoteRow = Pick<Database['public']['Tables']['clinical_notes']['Row'], 'booking_id' | 'session_id' | 'note_type' | 'note_status'>
type SessionNoteRow = Pick<Database['public']['Tables']['session_notes']['Row'], 'session_id' | 'metadata'>
type InvoiceRow = Pick<
  Database['public']['Tables']['invoices']['Row'],
  'id' | 'patient_id' | 'session_id' | 'invoice_status' | 'issued_at' | 'invoice_date' | 'draft_created_at' | 'invoice_number' | 'draft_reference'
>

export type OverviewTodoKind = 'process_note' | 'session_bill' | 'invoice_confirm' | 'invoice_issue'

export type OverviewTodoItem = {
  id: string
  kind: OverviewTodoKind
  title: string
  patientName: string
  patientId: string
  occurredAt: string
  sessionId?: string
  bookingId?: string
  invoiceId?: string
  noteStatus?: string | null
}

export type OverviewTodoRoleScope = {
  role: string | null
  therapistProfileId: string | null
  canViewClinical: boolean
  canManageFinance: boolean
}

const hiddenSessionStatuses = ['cancelled', 'no_show']
const closedInvoiceStatuses = ['cancelled', 'voided']

export function isInvoiceWaitingToConfirm(status: string) {
  return editableInvoiceStatuses.includes(status)
}

export function isInvoiceWaitingToIssue(invoice: Pick<InvoiceRow, 'invoice_status' | 'issued_at'>) {
  return invoice.invoice_status === 'confirmed' && !invoice.issued_at
}

function sessionOccurredAt(session: SessionRow, booking?: BookingRow | null) {
  return session.completed_at ?? session.scheduled_end_at ?? booking?.end_at ?? session.scheduled_start_at ?? booking?.start_at ?? ''
}

function isPostSessionTime(session: SessionRow, booking: BookingRow | undefined, now: Date) {
  const endAt = booking?.end_at ?? session.scheduled_end_at
  return Boolean(endAt && new Date(endAt).getTime() < now.getTime())
}

function therapistOwnsRecord(scope: OverviewTodoRoleScope, therapistProfileId: string | null | undefined) {
  if (scope.role !== 'therapist') return true
  return Boolean(scope.therapistProfileId && therapistProfileId === scope.therapistProfileId)
}

export function selectOverviewTodos(input: {
  patients: PatientRow[]
  bookings: BookingRow[]
  sessions: SessionRow[]
  clinicalNotes: ClinicalNoteRow[]
  skippedNotes: SessionNoteRow[]
  invoices: InvoiceRow[]
  scope: OverviewTodoRoleScope
  now?: Date
}): OverviewTodoItem[] {
  const now = input.now ?? new Date()
  const patientById = new Map(input.patients.map((patient) => [patient.id, patient]))
  const bookingById = new Map(input.bookings.map((booking) => [booking.id, booking]))
  const items: OverviewTodoItem[] = []

  if (input.scope.canViewClinical) {
    const completedNoteKeys = new Set<string>()
    const draftStatusByKey = new Map<string, string>()
    input.clinicalNotes.forEach((note) => {
      if (note.note_type !== 'process_note') return
      const keys = [
        note.session_id ? `session:${note.session_id}` : '',
        note.booking_id ? `booking:${note.booking_id}` : '',
      ].filter(Boolean)
      keys.forEach((key) => {
        if (isCompletedProcessNoteStatus(note.note_status)) completedNoteKeys.add(key)
        else draftStatusByKey.set(key, note.note_status)
      })
    })

    const skippedSessionIds = new Set(
      input.skippedNotes.filter((note) => isSkippedProcessNote(note.metadata as Json)).map((note) => note.session_id),
    )

    input.sessions.forEach((session) => {
      if (hiddenSessionStatuses.includes(session.session_status)) return
      const booking = bookingById.get(session.booking_id)
      if (booking && ['cancelled', 'no_show'].includes(booking.booking_status)) return
      if (!isPostSessionTime(session, booking, now) && session.session_status !== 'completed') return
      if (!therapistOwnsRecord(input.scope, session.therapist_profile_id ?? booking?.therapist_profile_id)) return

      const sessionKey = `session:${session.id}`
      const bookingKey = `booking:${session.booking_id}`
      if (completedNoteKeys.has(sessionKey) || completedNoteKeys.has(bookingKey) || skippedSessionIds.has(session.id)) return

      const patient = patientById.get(session.patient_id)
      const draftStatus = draftStatusByKey.get(sessionKey) ?? draftStatusByKey.get(bookingKey) ?? null
      items.push({
        id: `process-note:${session.id}`,
        kind: 'process_note',
        title: draftStatus ? 'Finish process note' : 'Complete process note',
        patientName: formatPatientPreferredName(patient),
        patientId: session.patient_id,
        occurredAt: sessionOccurredAt(session, booking),
        sessionId: session.id,
        bookingId: session.booking_id,
        noteStatus: draftStatus,
      })
    })
  }

  if (input.scope.canManageFinance) {
    const invoicedSessionIds = new Set<string>()
    input.invoices.forEach((invoice) => {
      if (invoice.session_id && !closedInvoiceStatuses.includes(invoice.invoice_status)) invoicedSessionIds.add(invoice.session_id)
    })

    input.sessions.forEach((session) => {
      if (session.session_status !== 'completed') return
      if (invoicedSessionIds.has(session.id)) return
      const booking = bookingById.get(session.booking_id)
      const patient = patientById.get(session.patient_id)
      items.push({
        id: `session-bill:${session.id}`,
        kind: 'session_bill',
        title: 'Bill completed session',
        patientName: formatPatientPreferredName(patient),
        patientId: session.patient_id,
        occurredAt: sessionOccurredAt(session, booking),
        sessionId: session.id,
        bookingId: session.booking_id,
      })
    })

    input.invoices.forEach((invoice) => {
      const patient = patientById.get(invoice.patient_id)
      if (isInvoiceWaitingToConfirm(invoice.invoice_status)) {
        items.push({
          id: `invoice-confirm:${invoice.id}`,
          kind: 'invoice_confirm',
          title: invoice.invoice_status === 'review_required' ? 'Review draft invoice' : 'Confirm invoice',
          patientName: formatPatientPreferredName(patient),
          patientId: invoice.patient_id,
          occurredAt: invoice.draft_created_at || invoice.invoice_date,
          invoiceId: invoice.id,
          sessionId: invoice.session_id ?? undefined,
        })
        return
      }
      if (isInvoiceWaitingToIssue(invoice)) {
        items.push({
          id: `invoice-issue:${invoice.id}`,
          kind: 'invoice_issue',
          title: 'Issue invoice',
          patientName: formatPatientPreferredName(patient),
          patientId: invoice.patient_id,
          occurredAt: invoice.invoice_date,
          invoiceId: invoice.id,
          sessionId: invoice.session_id ?? undefined,
        })
      }
    })
  }

  return items.sort((left, right) => {
    const dateCompare = (left.occurredAt || '9999').localeCompare(right.occurredAt || '9999')
    if (dateCompare !== 0) return dateCompare
    return left.id.localeCompare(right.id)
  })
}

export function todoKindLabel(kind: OverviewTodoKind) {
  if (kind === 'process_note') return 'Note'
  if (kind === 'session_bill') return 'Bill'
  if (kind === 'invoice_confirm') return 'Invoice'
  return 'Issue'
}

export { confirmableInvoiceStatuses }
