import type { Database, Json } from './database.types.ts'

export const BOOKING_INTAKE_NOTE_EVENT_TYPE = 'internal_patient_note'
export const BOOKING_INTAKE_NOTE_KIND = 'initial_patient_note'
export const BOOKING_INTAKE_NOTE_PLACEHOLDER = 'Reason for visit, diagnosis, referral or what the session/assessment is about'
export const BOOKING_INTAKE_NOTE_HINT = 'Internal, never shared with the patient'

export type BookingIntakeNoteEvent = Pick<
  Database['public']['Tables']['patient_history_events']['Row'],
  'id' | 'patient_id' | 'event_type' | 'event_body' | 'source_table' | 'source_id' | 'is_patient_visible' | 'metadata' | 'deleted_at' | 'updated_at'
>

export type BookingIntakeNoteInsert = Database['public']['Tables']['patient_history_events']['Insert']

function getJsonText(metadata: Json | null | undefined, key: string) {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return ''
  const value = metadata[key]
  return typeof value === 'string' ? value : ''
}

export function isBookingIntakeNote(event: Pick<BookingIntakeNoteEvent, 'event_type' | 'is_patient_visible' | 'source_table' | 'metadata' | 'deleted_at'>) {
  return event.event_type === BOOKING_INTAKE_NOTE_EVENT_TYPE
    && event.is_patient_visible === false
    && event.deleted_at == null
    && (getJsonText(event.metadata, 'note_kind') === BOOKING_INTAKE_NOTE_KIND || event.source_table === 'patients')
}

export function findBookingIntakeNote<T extends BookingIntakeNoteEvent>(events: T[], patientId: string | null | undefined) {
  if (!patientId) return null
  return events
    .filter((event) => event.patient_id === patientId && isBookingIntakeNote(event))
    .sort((left, right) => right.updated_at.localeCompare(left.updated_at))[0] ?? null
}

export function shouldInsertBookingIntakeNote(existingNote: { id: string } | null | undefined, draft: string) {
  return !existingNote && Boolean(draft.trim())
}

export function buildBookingIntakeNoteInsert(input: {
  tenantId: string
  patientId: string
  noteText: string
  createdByProfileId: string | null
  source?: string
}): BookingIntakeNoteInsert {
  return {
    tenant_id: input.tenantId,
    patient_id: input.patientId,
    event_type: BOOKING_INTAKE_NOTE_EVENT_TYPE,
    event_title: 'Internal patient note',
    event_body: input.noteText.trim(),
    source_table: 'patients',
    source_id: input.patientId,
    is_patient_visible: false,
    metadata: {
      source: input.source ?? 'booking_panel',
      note_kind: BOOKING_INTAKE_NOTE_KIND,
      visibility: 'internal',
    },
    created_by_profile_id: input.createdByProfileId,
  }
}
