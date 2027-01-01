import type { Json } from './database.types'
import { formatDateInTimeZone, formatPatientPreferredName, getPracticeTimeZone } from './overview'
import { isCompletedProcessNoteStatus, isSkippedProcessNote } from './processNotes'
import { selectTodayWrapUpSessions, type WrapUpQueueItem } from './sessionWrapUp'
import { isSupabaseConfigured, supabase } from './supabase'

export { wrapUpTodayButtonLabel } from './sessionWrapUp'

export async function loadTodayWrapUpQueue(tenantId: string, timeZone?: string | null): Promise<WrapUpQueueItem[]> {
  if (!supabase || !isSupabaseConfigured) {
    throw new Error('Today’s wrap-up list is unavailable until a practice workspace is selected.')
  }

  const zone = getPracticeTimeZone(timeZone)
  const todayKey = formatDateInTimeZone(new Date(), zone)
  const [bookingsResult, sessionsResult, patientsResult, invoicesResult, notesResult, skippedResult] = await Promise.all([
    supabase.from('bookings').select('id, patient_id, booking_status, start_at, end_at').eq('tenant_id', tenantId).is('deleted_at', null),
    supabase.from('sessions').select('id, booking_id, patient_id, session_status, scheduled_start_at, scheduled_end_at').eq('tenant_id', tenantId).is('deleted_at', null),
    supabase.from('patients').select('id, first_name, last_name, preferred_name').eq('tenant_id', tenantId).is('deleted_at', null),
    supabase.from('invoices').select('session_id, invoice_status, deleted_at').eq('tenant_id', tenantId).is('deleted_at', null),
    supabase.from('clinical_notes').select('session_id, note_type, note_status').eq('tenant_id', tenantId).eq('note_type', 'process_note').is('deleted_at', null),
    supabase.from('session_notes').select('session_id, metadata').eq('tenant_id', tenantId).eq('note_type', 'other').is('deleted_at', null),
  ])
  const firstError = bookingsResult.error || sessionsResult.error || patientsResult.error || invoicesResult.error || notesResult.error || skippedResult.error
  if (firstError) throw new Error(firstError.message)

  const completedNotes = new Set(
    (notesResult.data ?? [])
      .filter((note) => note.session_id && isCompletedProcessNoteStatus(note.note_status))
      .map((note) => note.session_id as string),
  )
  const skippedNotes = new Set(
    (skippedResult.data ?? [])
      .filter((note) => isSkippedProcessNote(note.metadata as Json))
      .map((note) => note.session_id),
  )
  const processNoteOutstandingBySessionId = new Map<string, boolean>()
  for (const session of sessionsResult.data ?? []) {
    processNoteOutstandingBySessionId.set(session.id, !completedNotes.has(session.id) && !skippedNotes.has(session.id))
  }
  const patientNameById = new Map(
    (patientsResult.data ?? []).map((patient) => [patient.id, formatPatientPreferredName(patient)]),
  )

  return selectTodayWrapUpSessions({
    bookings: bookingsResult.data ?? [],
    sessions: sessionsResult.data ?? [],
    invoices: invoicesResult.data ?? [],
    patientNameById,
    processNoteOutstandingBySessionId,
    todayKey,
    timeZone: zone,
  })
}
