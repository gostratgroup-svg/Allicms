import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from './database.types'
import { buildProcessNoteHistoryTitle, formatHistoryActorName, recordPatientHistoryEvent } from './patientHistory.ts'

type ClinicalNoteRow = Database['public']['Tables']['clinical_notes']['Row']
type ClinicalNoteVersionRow = Database['public']['Tables']['clinical_note_versions']['Row']
type ClinicalEncounterRow = Database['public']['Tables']['clinical_encounters']['Row']
type SessionRow = Database['public']['Tables']['sessions']['Row']
type BookingRow = Database['public']['Tables']['bookings']['Row']
type PatientRow = Database['public']['Tables']['patients']['Row']
type SessionNoteInsert = Database['public']['Tables']['session_notes']['Insert']

export const completedProcessNoteStatuses = ['finalised', 'signed', 'amended', 'locked']
export const editableProcessNoteStatuses = ['draft', 'in_progress']

export type ClinicalNoteComposerKind = 'process_note' | 'session_feedback'

export type LoadedClinicalNote = {
  note: ClinicalNoteRow | null
  version: ClinicalNoteVersionRow | null
  body: string
}

export function isSkippedProcessNote(metadata: Json) {
  return Boolean(
    metadata
    && typeof metadata === 'object'
    && !Array.isArray(metadata)
    && metadata.task_type === 'process_note'
    && metadata.disposition === 'skipped',
  )
}

export function isCompletedProcessNoteStatus(status: string | null | undefined) {
  return Boolean(status && completedProcessNoteStatuses.includes(status))
}

export function isEditableProcessNoteStatus(status: string | null | undefined) {
  return !status || editableProcessNoteStatuses.includes(status)
}

export async function loadClinicalNoteForSession(
  supabase: SupabaseClient<Database>,
  tenantId: string,
  sessionId: string,
  noteType: ClinicalNoteComposerKind,
): Promise<LoadedClinicalNote> {
  const noteResult = await supabase
    .from('clinical_notes')
    .select('*')
    .eq('tenant_id', tenantId)
    .eq('session_id', sessionId)
    .eq('note_type', noteType)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (noteResult.error) throw new Error(noteResult.error.message)

  const note = noteResult.data as ClinicalNoteRow | null
  if (!note) return { note: null, version: null, body: '' }
  return loadClinicalNoteVersion(supabase, tenantId, note)
}

async function loadClinicalNoteVersion(
  supabase: SupabaseClient<Database>,
  tenantId: string,
  note: ClinicalNoteRow,
): Promise<LoadedClinicalNote> {
  const versionQuery = supabase
    .from('clinical_note_versions')
    .select('*')
    .eq('tenant_id', tenantId)
    .eq('clinical_note_id', note.id)
    .is('deleted_at', null)
    .order('version_number', { ascending: false })
    .limit(1)
  const versionResult = note.latest_version_id
    ? await versionQuery.eq('id', note.latest_version_id).maybeSingle()
    : await versionQuery.maybeSingle()
  if (versionResult.error) throw new Error(versionResult.error.message)

  const version = versionResult.data as ClinicalNoteVersionRow | null
  return { note, version, body: version?.free_text_content ?? '' }
}

export async function loadClinicalNoteById(
  supabase: SupabaseClient<Database>,
  tenantId: string,
  noteId: string,
): Promise<LoadedClinicalNote> {
  const noteResult = await supabase
    .from('clinical_notes')
    .select('*')
    .eq('tenant_id', tenantId)
    .eq('id', noteId)
    .is('deleted_at', null)
    .maybeSingle()
  if (noteResult.error) throw new Error(noteResult.error.message)

  const note = noteResult.data as ClinicalNoteRow | null
  if (!note) return { note: null, version: null, body: '' }
  return loadClinicalNoteVersion(supabase, tenantId, note)
}

export async function saveClinicalNoteComposer(options: {
  supabase: SupabaseClient<Database>
  tenantId: string
  session: SessionRow
  booking: BookingRow
  patient: PatientRow
  noteType: ClinicalNoteComposerKind
  body: string
  existingNote: ClinicalNoteRow | null
  existingVersion: ClinicalNoteVersionRow | null
  profileId: string | null
  finalise: boolean
}): Promise<{ note: ClinicalNoteRow; version: ClinicalNoteVersionRow }> {
  const {
    supabase,
    tenantId,
    session,
    booking,
    patient,
    noteType,
    body,
    existingNote,
    existingVersion,
    profileId,
    finalise,
  } = options

  if (!body.trim()) throw new Error('Enter note content before saving.')
  if (existingNote && !isEditableProcessNoteStatus(existingNote.note_status)) {
    throw new Error('This clinical note is immutable. Open the Patient File to review or amend it.')
  }

  let noteId = existingNote?.id ?? null
  let versionId = existingVersion?.id ?? null

  if (!noteId || !versionId) {
    const encounterResult = await supabase
      .from('clinical_encounters')
      .select('*')
      .eq('tenant_id', tenantId)
      .eq('session_id', session.id)
      .is('deleted_at', null)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle()
    if (encounterResult.error) throw new Error(encounterResult.error.message)

    let encounter = encounterResult.data as ClinicalEncounterRow | null
    if (!encounter) {
      const createdEncounter = await supabase
        .from('clinical_encounters')
        .insert({
          tenant_id: tenantId,
          patient_id: patient.id,
          booking_id: booking.id,
          session_id: session.id,
          responsible_therapist_profile_id: session.therapist_profile_id,
          practice_location_id: session.practice_location_id,
          encounter_type: 'session',
          encounter_status: session.session_status === 'completed' ? 'completed' : 'in_progress',
          clinical_visibility: 'internal',
          occurred_at: session.actual_start_at ?? session.scheduled_start_at,
          started_at: session.actual_start_at,
          ended_at: session.actual_end_at,
          metadata: {},
          created_by_profile_id: profileId,
          updated_by_profile_id: profileId,
        })
        .select()
        .single()
      if (createdEncounter.error) throw new Error(createdEncounter.error.message)
      encounter = createdEncounter.data as ClinicalEncounterRow
    }

    const createResult = await supabase.rpc('create_clinical_note_draft', {
      target_tenant_id: tenantId,
      target_patient_id: patient.id,
      clinical_encounter_id_input: encounter.id,
      note_type_input: noteType,
      note_title_input: noteType === 'session_feedback' ? 'Session Feedback' : 'Process Note',
      free_text_content_input: body.trim(),
      structured_content_input: {},
      clinical_visibility_input: noteType === 'session_feedback' ? 'patient_facing' : 'internal',
      patient_visible_allowed_input: noteType === 'session_feedback',
      is_restricted_input: false,
      idempotency_key_input: `session-note-${session.id}-${noteType}`,
    })
    if (createResult.error) throw new Error(createResult.error.message)
    noteId = createResult.data?.[0]?.clinical_note_id ?? null
    versionId = createResult.data?.[0]?.clinical_note_version_id ?? null
  } else {
    const saveResult = await supabase.rpc('save_clinical_note_free_text_draft', {
      target_note_version_id: versionId,
      free_text_content_input: body.trim(),
      idempotency_key_input: `session-note-save-${versionId}-${Date.now()}`,
    })
    if (saveResult.error) throw new Error(saveResult.error.message)
  }

  if (!noteId || !versionId) throw new Error('The clinical note could not be verified after saving.')
  if (finalise) {
    const finaliseResult = await supabase.rpc('finalise_clinical_note_version', { target_note_version_id: versionId })
    if (finaliseResult.error) throw new Error(finaliseResult.error.message)
    if (noteType === 'process_note') {
      try {
        const actorResult = profileId
          ? await supabase.from('profiles').select('first_name, last_name, email').eq('id', profileId).maybeSingle()
          : { data: null, error: null }
        const actorName = formatHistoryActorName(actorResult.data)
        await recordPatientHistoryEvent(supabase, {
          tenant_id: tenantId,
          patient_id: patient.id,
          event_type: 'clinical_note_finalised',
          event_title: buildProcessNoteHistoryTitle(actorName),
          event_body: `Completed by ${actorName}`,
          source_table: 'clinical_notes',
          source_id: noteId,
          is_patient_visible: false,
          occurred_at: new Date().toISOString(),
          created_by_profile_id: profileId,
          metadata: { note_type: noteType, session_id: session.id },
        })
      } catch {
        // Finalising the note is the source of truth; history can be backfilled by the trigger.
      }
    }
  }

  const refreshedResult = await supabase
    .from('clinical_notes')
    .select('*')
    .eq('id', noteId)
    .eq('tenant_id', tenantId)
    .single()
  if (refreshedResult.error) throw new Error(refreshedResult.error.message)

  const refreshedVersionResult = await supabase
    .from('clinical_note_versions')
    .select('*')
    .eq('id', versionId)
    .eq('tenant_id', tenantId)
    .single()
  if (refreshedVersionResult.error) throw new Error(refreshedVersionResult.error.message)

  return {
    note: refreshedResult.data as ClinicalNoteRow,
    version: refreshedVersionResult.data as ClinicalNoteVersionRow,
  }
}

export async function skipProcessNoteForSession(options: {
  supabase: SupabaseClient<Database>
  tenantId: string
  session: SessionRow
  profileId: string | null
}): Promise<'saved' | 'skipped'> {
  const { supabase, tenantId, session, profileId } = options

  const savedNoteResult = await supabase
    .from('clinical_notes')
    .select('id')
    .eq('tenant_id', tenantId)
    .eq('session_id', session.id)
    .eq('note_type', 'process_note')
    .is('deleted_at', null)
    .limit(1)
    .maybeSingle()
  if (savedNoteResult.error) throw new Error(savedNoteResult.error.message)
  if (savedNoteResult.data) return 'saved'

  const existingSkipResult = await supabase
    .from('session_notes')
    .select('id')
    .eq('tenant_id', tenantId)
    .eq('session_id', session.id)
    .eq('note_type', 'other')
    .is('deleted_at', null)
    .contains('metadata', { task_type: 'process_note', disposition: 'skipped' })
    .limit(1)
    .maybeSingle()
  if (existingSkipResult.error) throw new Error(existingSkipResult.error.message)

  if (!existingSkipResult.data) {
    const insertResult = await supabase.from('session_notes').insert({
      tenant_id: tenantId,
      session_id: session.id,
      note_type: 'other',
      visibility: 'internal',
      title: 'Process Note',
      body: 'Process Note explicitly skipped.',
      metadata: { task_type: 'process_note', disposition: 'skipped' },
      created_by_profile_id: profileId,
      updated_by_profile_id: profileId,
    } satisfies SessionNoteInsert)
    if (insertResult.error) throw new Error(insertResult.error.message)
  }

  return 'skipped'
}

export async function saveStandaloneProcessNote(options: {
  supabase: SupabaseClient<Database>
  tenantId: string
  patient: PatientRow
  body: string
  existingNote: ClinicalNoteRow | null
  existingVersion: ClinicalNoteVersionRow | null
  profileId: string | null
  finalise: boolean
}): Promise<{ note: ClinicalNoteRow; version: ClinicalNoteVersionRow }> {
  const {
    supabase,
    tenantId,
    patient,
    body,
    existingNote,
    existingVersion,
    profileId,
    finalise,
  } = options

  if (!body.trim()) throw new Error('Enter note content before saving.')
  if (existingNote && existingNote.patient_id !== patient.id) {
    throw new Error('This process note belongs to another patient.')
  }
  if (existingNote && existingNote.note_type !== 'process_note') {
    throw new Error('Only process notes can be saved here.')
  }
  if (existingNote && !isEditableProcessNoteStatus(existingNote.note_status)) {
    throw new Error('This clinical note is immutable. Open the Patient File to review or amend it.')
  }

  let noteId = existingNote?.id ?? null
  let versionId = existingVersion?.id ?? null

  if (!noteId || !versionId) {
    const createResult = await supabase.rpc('create_clinical_note_draft', {
      target_tenant_id: tenantId,
      target_patient_id: patient.id,
      note_type_input: 'process_note',
      note_title_input: 'Process Note',
      free_text_content_input: body.trim(),
      structured_content_input: {},
      clinical_visibility_input: 'internal',
      patient_visible_allowed_input: false,
      is_restricted_input: false,
      idempotency_key_input: `standalone-process-note-${patient.id}-${crypto.randomUUID()}`,
    })
    if (createResult.error) throw new Error(createResult.error.message)
    noteId = createResult.data?.[0]?.clinical_note_id ?? null
    versionId = createResult.data?.[0]?.clinical_note_version_id ?? null
  } else {
    const saveResult = await supabase.rpc('save_clinical_note_free_text_draft', {
      target_note_version_id: versionId,
      free_text_content_input: body.trim(),
      idempotency_key_input: `standalone-process-note-save-${versionId}-${Date.now()}`,
    })
    if (saveResult.error) throw new Error(saveResult.error.message)
  }

  if (!noteId || !versionId) throw new Error('The clinical note could not be verified after saving.')
  if (finalise) {
    const finaliseResult = await supabase.rpc('finalise_clinical_note_version', { target_note_version_id: versionId })
    if (finaliseResult.error) throw new Error(finaliseResult.error.message)
    try {
      const actorResult = profileId
        ? await supabase.from('profiles').select('first_name, last_name, email').eq('id', profileId).maybeSingle()
        : { data: null, error: null }
      const actorName = formatHistoryActorName(actorResult.data)
      await recordPatientHistoryEvent(supabase, {
        tenant_id: tenantId,
        patient_id: patient.id,
        event_type: 'clinical_note_finalised',
        event_title: buildProcessNoteHistoryTitle(actorName),
        event_body: `Completed by ${actorName}`,
        source_table: 'clinical_notes',
        source_id: noteId,
        is_patient_visible: false,
        occurred_at: new Date().toISOString(),
        created_by_profile_id: profileId,
        metadata: { note_type: 'process_note', standalone: true },
      })
    } catch {
      // Finalising the note is the source of truth; history can be backfilled by the trigger.
    }
  }

  const refreshedResult = await supabase
    .from('clinical_notes')
    .select('*')
    .eq('id', noteId)
    .eq('tenant_id', tenantId)
    .single()
  if (refreshedResult.error) throw new Error(refreshedResult.error.message)

  const refreshedVersionResult = await supabase
    .from('clinical_note_versions')
    .select('*')
    .eq('id', versionId)
    .eq('tenant_id', tenantId)
    .single()
  if (refreshedVersionResult.error) throw new Error(refreshedVersionResult.error.message)

  return {
    note: refreshedResult.data as ClinicalNoteRow,
    version: refreshedVersionResult.data as ClinicalNoteVersionRow,
  }
}
