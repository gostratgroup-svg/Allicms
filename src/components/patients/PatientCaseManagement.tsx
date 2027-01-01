import { useEffect, useMemo, useState } from 'react'
import { EmptyState, LoadingState } from '../UiState'
import { RichTextComposer } from '../RichTextComposer'
import { Button, ButtonLink, Card, ModalCloseButton, Tabs } from '../ui'
import { showErrorNotice, showSuccessNotice } from '../../lib/appNotice'
import type { Database } from '../../lib/database.types'
import {
  defaultCaseSection,
  visibleCaseSections,
  type PatientCaseSection,
} from '../../lib/patientCaseManagement'
import {
  isEditableProcessNoteStatus,
  loadClinicalNoteById,
  saveStandaloneProcessNote,
} from '../../lib/processNotes'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import type { FeedbackCommunicationRow } from '../../lib/feedbackCommunication'
import { FeedbackCommunicationComposer, FeedbackCommunicationList } from './FeedbackCommunicationComposer'
import { PatientHistoryFeed } from './PatientHistoryFeed'
import type { HistoryCommunicationDetail, HistorySessionCard } from '../../lib/patientCaseHistory'

type ClinicalNoteRow = Database['public']['Tables']['clinical_notes']['Row']
type ClinicalNoteVersionRow = Database['public']['Tables']['clinical_note_versions']['Row']
type PatientHistoryEventRow = Database['public']['Tables']['patient_history_events']['Row']
type PatientRow = Database['public']['Tables']['patients']['Row']
type ResponsiblePartyRow = Database['public']['Tables']['responsible_parties']['Row']

const caseSectionLabels: Record<PatientCaseSection, string> = {
  process_notes: 'Process Notes',
  session_feedback: 'Feedback & Communication',
  history: 'History',
  reports: 'Reports',
  files: 'Files',
}

type PatientCaseManagementProps = {
  patient: PatientRow
  tenantId: string | null
  profileId: string | null
  canViewClinical: boolean
  canManageClinical: boolean
  canViewFeedback: boolean
  canCreateFeedback: boolean
  selectedCaseSection: PatientCaseSection
  onCaseSectionChange: (section: PatientCaseSection) => void
  processNotes: ClinicalNoteRow[]
  processNoteSkips: PatientHistoryEventRow[]
  sessionFeedback: ClinicalNoteRow[]
  feedbackItems: FeedbackCommunicationRow[]
  contacts: ResponsiblePartyRow[]
  practiceName: string
  historyEvents: PatientHistoryEventRow[]
  onProcessNoteSaved?: (note: ClinicalNoteRow) => void
  onFeedbackSent?: (item: FeedbackCommunicationRow) => void
  previewNoteBodies?: Record<string, string>
  previewHistorySessions?: Record<string, HistorySessionCard>
  previewHistoryCommunications?: Record<string, HistoryCommunicationDetail>
}

function formatLabel(value: string) {
  return value.replaceAll('_', ' ')
}

function formatDateTime(value: string | null | undefined) {
  if (!value) return 'Not recorded'
  return new Intl.DateTimeFormat('en-ZA', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
}

export function PatientCaseManagement({
  patient,
  tenantId,
  profileId,
  canViewClinical,
  canManageClinical,
  canViewFeedback,
  canCreateFeedback,
  selectedCaseSection,
  onCaseSectionChange,
  processNotes,
  processNoteSkips,
  sessionFeedback,
  feedbackItems,
  contacts,
  practiceName,
  historyEvents,
  onProcessNoteSaved,
  onFeedbackSent,
  previewNoteBodies,
  previewHistorySessions,
  previewHistoryCommunications,
}: PatientCaseManagementProps) {
  const previewMode = Boolean(previewNoteBodies)
  const visibleSections = visibleCaseSections(canViewClinical, canViewFeedback)
  const activeSection = visibleSections.includes(selectedCaseSection)
    ? selectedCaseSection
    : defaultCaseSection(canViewClinical, canViewFeedback)
  const [composerOpen, setComposerOpen] = useState(false)
  const [composerLoading, setComposerLoading] = useState(false)
  const [composerSaving, setComposerSaving] = useState(false)
  const [composerError, setComposerError] = useState('')
  const [composerBody, setComposerBody] = useState('')
  const [composerEditing, setComposerEditing] = useState(true)
  const [activeNote, setActiveNote] = useState<ClinicalNoteRow | null>(null)
  const [activeVersion, setActiveVersion] = useState<ClinicalNoteVersionRow | null>(null)
  const [previewBodies, setPreviewBodies] = useState<Record<string, string>>(previewNoteBodies ?? {})
  const [previewNotes, setPreviewNotes] = useState<ClinicalNoteRow[]>(processNotes)

  useEffect(() => {
    setPreviewNotes(processNotes)
  }, [processNotes])

  useEffect(() => {
    setPreviewBodies(previewNoteBodies ?? {})
  }, [previewNoteBodies])

  useEffect(() => {
    setComposerOpen(false)
    setActiveNote(null)
    setActiveVersion(null)
    setComposerBody('')
    setComposerError('')
  }, [patient.id, activeSection])

  const listedProcessNotes = previewMode ? previewNotes : processNotes
  const caseTabs = useMemo(
    () => visibleSections.map((id) => ({ id, label: caseSectionLabels[id] })),
    [visibleSections],
  )

  const closeComposer = () => {
    setComposerOpen(false)
    setActiveNote(null)
    setActiveVersion(null)
    setComposerBody('')
    setComposerError('')
    setComposerEditing(true)
  }

  const startNewProcessNote = () => {
    setComposerOpen(true)
    setActiveNote(null)
    setActiveVersion(null)
    setComposerBody('')
    setComposerError('')
    setComposerEditing(true)
  }

  const openProcessNote = async (note: ClinicalNoteRow) => {
    setComposerOpen(true)
    setActiveNote(note)
    setComposerError('')
    setComposerEditing(false)

    if (previewMode) {
      setComposerBody(previewBodies[note.id] ?? '')
      setComposerLoading(false)
      return
    }

    if (!supabase || !tenantId) {
      setComposerError('This process note could not be opened.')
      return
    }

    setComposerLoading(true)
    try {
      const loaded = await loadClinicalNoteById(supabase, tenantId, note.id)
      setActiveNote(loaded.note ?? note)
      setActiveVersion(loaded.version)
      setComposerBody(loaded.body)
      setComposerEditing(false)
    } catch (error) {
      setComposerError(error instanceof Error ? error.message : 'This process note could not be opened.')
    } finally {
      setComposerLoading(false)
    }
  }

  const saveProcessNote = async (finalise: boolean) => {
    if (!canManageClinical || composerSaving) return
    if (!composerBody.trim()) {
      setComposerError('Enter note content before saving.')
      return
    }

    if (previewMode) {
      const now = new Date().toISOString()
      const noteId = activeNote?.id ?? `preview-note-${Date.now()}`
      const nextNote = {
        id: noteId,
        tenant_id: patient.tenant_id,
        patient_id: patient.id,
        clinical_encounter_id: activeNote?.clinical_encounter_id ?? null,
        booking_id: activeNote?.booking_id ?? null,
        session_id: activeNote?.session_id ?? null,
        responsible_therapist_profile_id: activeNote?.responsible_therapist_profile_id ?? null,
        author_profile_id: profileId,
        note_type: 'process_note',
        note_title: 'Process Note',
        note_status: finalise ? 'finalised' : 'draft',
        clinical_visibility: 'internal',
        patient_visible_allowed: false,
        is_restricted: false,
        latest_version_id: activeNote?.latest_version_id ?? null,
        finalised_at: finalise ? now : null,
        finalised_by_profile_id: finalise ? profileId : null,
        signed_at: null,
        signed_by_profile_id: null,
        amended_at: null,
        amended_by_profile_id: null,
        locked_at: null,
        locked_by_profile_id: null,
        amendment_count: 0,
        metadata: { standalone: !activeNote?.session_id },
        lock_version: 1,
        created_by_profile_id: profileId,
        updated_by_profile_id: profileId,
        deleted_at: null,
        created_at: activeNote?.created_at ?? now,
        updated_at: now,
      } satisfies ClinicalNoteRow
      setPreviewBodies((current) => ({ ...current, [noteId]: composerBody.trim() }))
      setPreviewNotes((current) => [nextNote, ...current.filter((note) => note.id !== noteId)])
      setActiveNote(nextNote)
      setComposerEditing(false)
      onProcessNoteSaved?.(nextNote)
      showSuccessNotice(finalise ? 'Process Note completed.' : 'Process Note draft saved.')
      return
    }

    if (!supabase || !tenantId || !isSupabaseConfigured) {
      setComposerError('Supabase is not configured for this environment.')
      return
    }

    setComposerSaving(true)
    setComposerError('')
    try {
      const saved = activeNote?.session_id
        ? await saveExistingSessionLinkedNote({
            note: activeNote,
            version: activeVersion,
            body: composerBody,
            tenantId,
            finalise,
          })
        : await saveStandaloneProcessNote({
            supabase,
            tenantId,
            patient,
            body: composerBody,
            existingNote: activeNote,
            existingVersion: activeVersion,
            profileId,
            finalise,
          })
      setActiveNote(saved.note)
      setActiveVersion(saved.version)
      setComposerBody(saved.version.free_text_content ?? composerBody)
      setComposerEditing(false)
      onProcessNoteSaved?.(saved.note)
      showSuccessNotice(finalise ? 'Process Note completed.' : 'Process Note draft saved.')
    } catch (error) {
      const message = error instanceof Error ? error.message : 'The process note could not be saved.'
      setComposerError(message)
      showErrorNotice(message)
    } finally {
      setComposerSaving(false)
    }
  }

  return (
    <section className="patients-file-section">
      <div className="patients-file-section-heading">
        <div>
          <span>Patient file</span>
          <h3>Case Management</h3>
        </div>
      </div>
      <Tabs
        className="patients-notes-tabs"
        label="Case Management sections"
        value={activeSection}
        onChange={onCaseSectionChange}
        items={caseTabs}
      />

      {activeSection === 'process_notes' && canViewClinical && (
        <>
          <div className="patients-case-toolbar">
            {canManageClinical && !composerOpen && (
              <button className="session-note-add" type="button" disabled={composerSaving} onClick={startNewProcessNote}>
                + New Process Note
              </button>
            )}
            {!composerOpen && <span>Internal · Draft remains private</span>}
          </div>
          {composerOpen && (
            <Card className="patients-process-note-composer patients-note-panel">
              <div className="patients-composer-header">
                <div className="patients-composer-title">
                  <h3>{activeNote ? (activeNote.note_title || 'Process note') : 'New process note'}</h3>
                  <span className="patients-composer-pill">Internal · only staff can see this</span>
                </div>
                <ModalCloseButton label="Close process note" disabled={composerSaving} onClick={closeComposer} />
              </div>
              {composerError && <p className="patients-case-error" role="alert">{composerError}</p>}
              {composerLoading ? <LoadingState title="Loading process note" /> : (
                <RichTextComposer
                  value={composerBody}
                  onChange={setComposerBody}
                  onEdit={activeNote && !isEditableProcessNoteStatus(activeNote.note_status) ? undefined : () => setComposerEditing(true)}
                  onComplete={activeNote && isEditableProcessNoteStatus(activeNote.note_status) && !composerEditing ? () => void saveProcessNote(true) : undefined}
                  readOnly={!composerEditing}
                  disabled={composerSaving || !canManageClinical || Boolean(activeNote && !isEditableProcessNoteStatus(activeNote.note_status))}
                  saving={composerSaving}
                  ariaLabel="Process note"
                  placeholder="Add a process note for this patient"
                />
              )}
              {composerEditing && canManageClinical && (
                <div className="patients-case-composer-actions">
                  <Button variant="ghost" disabled={composerSaving} onClick={closeComposer}>Cancel</Button>
                  <Button variant="secondary" disabled={composerSaving || !composerBody.trim()} onClick={() => void saveProcessNote(false)}>Save draft</Button>
                  <Button disabled={composerSaving || !composerBody.trim()} onClick={() => void saveProcessNote(true)}>Complete note</Button>
                </div>
              )}
              {!composerEditing && activeNote && isEditableProcessNoteStatus(activeNote.note_status) && canManageClinical && (
                <div className="patients-case-composer-actions">
                  <Button variant="ghost" disabled={composerSaving} onClick={closeComposer}>Cancel</Button>
                  <Button disabled={composerSaving} onClick={() => void saveProcessNote(true)}>Complete note</Button>
                </div>
              )}
            </Card>
          )}
          <div className="patients-file-record-list">
            {listedProcessNotes.map((note) => (
              <article key={note.id}>
                <button className="patients-case-note-open" type="button" onClick={() => void openProcessNote(note)}>
                  <strong>{note.note_title || 'Process Note'}</strong>
                  <span>
                    {formatDateTime(note.finalised_at ?? note.created_at)} · {formatLabel(note.note_status)}
                    {note.session_id ? ' · Session' : ' · Patient file'}
                  </span>
                </button>
                {note.session_id && <ButtonLink variant="ghost" to={`/bookings/sessions?session=${note.session_id}`}>Open Session</ButtonLink>}
              </article>
            ))}
            {processNoteSkips.map((event) => (
              <article key={event.id}>
                <div>
                  <strong>Process Note skipped</strong>
                  <span>{formatDateTime(event.occurred_at)}</span>
                </div>
              </article>
            ))}
            {!listedProcessNotes.length && !processNoteSkips.length && (
              <EmptyState title="No Process Notes" description="Process Notes saved or skipped from Sessions, or added here, will appear here." />
            )}
          </div>
        </>
      )}

      {activeSection === 'session_feedback' && canViewFeedback && (
        <>
          <FeedbackCommunicationComposer
            tenantId={tenantId}
            patient={patient}
            contacts={contacts}
            practiceName={practiceName}
            canCreate={canCreateFeedback}
            previewMode={previewMode}
            onSent={onFeedbackSent}
          />
          <FeedbackCommunicationList items={feedbackItems} legacyItems={sessionFeedback} />
          {!feedbackItems.length && !sessionFeedback.length && (
            <EmptyState title="No Feedback & Communication" description="Messages sent to this patient will appear here." />
          )}
        </>
      )}

      {activeSection === 'history' && (
        <Card className="patients-foundation-card">
          <span>Patient history</span>
          {historyEvents.length === 0 ? (
            <EmptyState title="No history yet" description="Meaningful patient, consent, alert and administrative events will appear here." />
          ) : (
            <PatientHistoryFeed
              events={historyEvents}
              tenantId={tenantId}
              patientId={patient.id}
              previewMode={previewMode}
              previewContext={{
                sessions: previewHistorySessions,
                communications: previewHistoryCommunications,
              }}
            />
          )}
        </Card>
      )}

      {activeSection === 'reports' && canViewClinical && (
        <div className="patients-case-coming-soon">
          <EmptyState title="Coming soon" description="Reports will be available here later." />
        </div>
      )}

      {activeSection === 'files' && canViewClinical && (
        <div className="patients-case-coming-soon">
          <EmptyState title="Coming soon" description="Files will be available here later." />
        </div>
      )}
    </section>
  )
}

async function saveExistingSessionLinkedNote(options: {
  note: ClinicalNoteRow
  version: ClinicalNoteVersionRow | null
  body: string
  tenantId: string
  finalise: boolean
}) {
  const { note, version, body, tenantId, finalise } = options
  if (!supabase) throw new Error('Supabase is not configured for this environment.')
  if (!version?.id) throw new Error('This process note could not be updated.')
  if (!isEditableProcessNoteStatus(note.note_status)) {
    throw new Error('This clinical note is immutable. Open the Patient File to review or amend it.')
  }

  const saveResult = await supabase.rpc('save_clinical_note_free_text_draft', {
    target_note_version_id: version.id,
    free_text_content_input: body.trim(),
    idempotency_key_input: `patient-file-process-note-save-${version.id}-${Date.now()}`,
  })
  if (saveResult.error) throw new Error(saveResult.error.message)

  if (finalise) {
    const finaliseResult = await supabase.rpc('finalise_clinical_note_version', { target_note_version_id: version.id })
    if (finaliseResult.error) throw new Error(finaliseResult.error.message)
  }

  const refreshedResult = await supabase
    .from('clinical_notes')
    .select('*')
    .eq('id', note.id)
    .eq('tenant_id', tenantId)
    .single()
  if (refreshedResult.error) throw new Error(refreshedResult.error.message)

  const refreshedVersionResult = await supabase
    .from('clinical_note_versions')
    .select('*')
    .eq('id', version.id)
    .eq('tenant_id', tenantId)
    .single()
  if (refreshedVersionResult.error) throw new Error(refreshedVersionResult.error.message)

  return {
    note: refreshedResult.data as ClinicalNoteRow,
    version: refreshedVersionResult.data as ClinicalNoteVersionRow,
  }
}
