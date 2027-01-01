import { useEffect, useState } from 'react'
import { AccessibleModal } from '../AccessibleModal'
import { RichTextComposer } from '../RichTextComposer'
import { Button } from '../ui'
import { LoadingState } from '../UiState'
import { useAuth } from '../../auth/AuthContext'
import { useAuthorization } from '../../auth/permissions'
import type { Database } from '../../lib/database.types'
import type { OverviewTodoItem } from '../../lib/overviewTodos'
import {
  isEditableProcessNoteStatus,
  loadClinicalNoteForSession,
  saveClinicalNoteComposer,
  skipProcessNoteForSession,
} from '../../lib/processNotes'
import { supabase } from '../../lib/supabase'

type SessionRow = Database['public']['Tables']['sessions']['Row']
type BookingRow = Database['public']['Tables']['bookings']['Row']
type PatientRow = Database['public']['Tables']['patients']['Row']
type ClinicalNoteRow = Database['public']['Tables']['clinical_notes']['Row']
type ClinicalNoteVersionRow = Database['public']['Tables']['clinical_note_versions']['Row']

type TodoTaskModalProps = {
  item: OverviewTodoItem
  onClose: () => void
  onFinished: (item: OverviewTodoItem) => void
  previewNoteBody?: string
}

export function TodoTaskModal({ item, onClose, onFinished, previewNoteBody }: TodoTaskModalProps) {
  return <ProcessNoteTodoModal item={item} onClose={onClose} onFinished={onFinished} previewNoteBody={previewNoteBody} />
}

function ProcessNoteTodoModal({ item, onClose, onFinished, previewNoteBody }: TodoTaskModalProps) {
  const { activeTenant, profile } = useAuth()
  const authorization = useAuthorization()
  const canManageSession = authorization.hasPermission('tenant.bookings.manage', 'tenant.clinical.manage')
  const [loading, setLoading] = useState(!previewNoteBody)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [session, setSession] = useState<SessionRow | null>(null)
  const [booking, setBooking] = useState<BookingRow | null>(null)
  const [patient, setPatient] = useState<PatientRow | null>(null)
  const [note, setNote] = useState<ClinicalNoteRow | null>(null)
  const [version, setVersion] = useState<ClinicalNoteVersionRow | null>(null)
  const [body, setBody] = useState(previewNoteBody ?? '')
  const [editing, setEditing] = useState(true)

  useEffect(() => {
    if (previewNoteBody) {
      setBody(previewNoteBody)
      setLoading(false)
      return
    }
    let cancelled = false
    const load = async () => {
      if (!supabase || !activeTenant?.id || !item.sessionId) {
        setError('This process note could not be opened.')
        setLoading(false)
        return
      }
      setLoading(true)
      setError('')
      try {
        const sessionResult = await supabase.from('sessions').select('*').eq('id', item.sessionId).eq('tenant_id', activeTenant.id).is('deleted_at', null).maybeSingle()
        if (sessionResult.error) throw new Error(sessionResult.error.message)
        const nextSession = sessionResult.data as SessionRow | null
        if (!nextSession) throw new Error('This session could not be found.')
        const [bookingResult, patientResult, loadedNote] = await Promise.all([
          supabase.from('bookings').select('*').eq('id', nextSession.booking_id).eq('tenant_id', activeTenant.id).is('deleted_at', null).maybeSingle(),
          supabase.from('patients').select('*').eq('id', nextSession.patient_id).eq('tenant_id', activeTenant.id).is('deleted_at', null).maybeSingle(),
          loadClinicalNoteForSession(supabase, activeTenant.id, nextSession.id, 'process_note'),
        ])
        if (bookingResult.error) throw new Error(bookingResult.error.message)
        if (patientResult.error) throw new Error(patientResult.error.message)
        if (cancelled) return
        setSession(nextSession)
        setBooking(bookingResult.data as BookingRow | null)
        setPatient(patientResult.data as PatientRow | null)
        setNote(loadedNote.note)
        setVersion(loadedNote.version)
        setBody(loadedNote.body)
        setEditing(!loadedNote.note || isEditableProcessNoteStatus(loadedNote.note.note_status) ? !loadedNote.body : false)
      } catch (loadError) {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : 'The process note could not be loaded.')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [activeTenant?.id, item.sessionId, previewNoteBody])

  const saveNote = async (finalise: boolean) => {
    if (!supabase || !activeTenant?.id || !session || !booking || !patient || saving) return
    setSaving(true)
    setError('')
    try {
      const saved = await saveClinicalNoteComposer({
        supabase,
        tenantId: activeTenant.id,
        session,
        booking,
        patient,
        noteType: 'process_note',
        body,
        existingNote: note,
        existingVersion: version,
        profileId: profile?.id ?? null,
        finalise,
      })
      setNote(saved.note)
      setVersion(saved.version)
      setBody(saved.version.free_text_content ?? body)
      setEditing(false)
      if (finalise) onFinished(item)
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'The process note could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  const skipNote = async () => {
    if (!supabase || !activeTenant?.id || !session || saving) return
    setSaving(true)
    setError('')
    try {
      await skipProcessNoteForSession({
        supabase,
        tenantId: activeTenant.id,
        session,
        profileId: profile?.id ?? null,
      })
      onFinished(item)
    } catch (skipError) {
      setError(skipError instanceof Error ? skipError.message : 'The process note could not be skipped.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <AccessibleModal title={item.patientName} eyebrow="Process note" onClose={onClose} closeDisabled={saving}>
      {loading ? <LoadingState title="Loading note" description="Preparing the existing process note editor." /> : (
        <>
          <p className="overview-todo-modal-copy">Complete the process note here. Closing without finishing leaves this item on the list.</p>
          {error && <p className="overview-todo-error" role="alert">{error}</p>}
          <RichTextComposer
            value={body}
            onChange={setBody}
            onEdit={note && !isEditableProcessNoteStatus(note.note_status) ? undefined : () => setEditing(true)}
            readOnly={!editing}
            disabled={saving}
            saving={saving}
            ariaLabel="Process note"
          />
          <div className="overview-todo-modal-actions">
            {(previewNoteBody || canManageSession) && (
              <Button variant="ghost" disabled={saving} onClick={() => void skipNote()}>Skip note</Button>
            )}
            <Button variant="secondary" disabled={saving} onClick={onClose}>Close</Button>
            {editing && <Button variant="secondary" disabled={saving || !body.trim()} onClick={() => void saveNote(false)}>Save draft</Button>}
            <Button disabled={saving || !body.trim()} onClick={() => void saveNote(true)}>Complete note</Button>
          </div>
        </>
      )}
    </AccessibleModal>
  )
}
