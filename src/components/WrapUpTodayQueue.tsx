import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useAuth } from '../auth/AuthContext'
import { SessionWrapUpWizard } from './SessionWrapUpWizard'
import { CloseButton } from './CloseButton'
import { Button } from './ui'
import { useEscapeToClose } from '../lib/useEscapeToClose'
import { formatDateInTimeZone, formatPatientPreferredName, formatTimeInTimeZone, getPracticeTimeZone } from '../lib/overview'
import { isCompletedProcessNoteStatus, isSkippedProcessNote } from '../lib/processNotes'
import { selectTodayWrapUpSessions, type WrapUpQueueItem } from '../lib/sessionWrapUp'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import type { Json } from '../lib/database.types'

type WrapUpTodayQueueProps = {
  previewItems?: WrapUpQueueItem[]
  onClose: () => void
  onQueueChange?: () => void
}

export function WrapUpTodayQueue({ previewItems, onClose, onQueueChange }: WrapUpTodayQueueProps) {
  const { activeTenant } = useAuth()
  const previewMode = Boolean(previewItems)
  const timeZone = getPracticeTimeZone(activeTenant?.time_zone)
  const todayKey = formatDateInTimeZone(new Date(), timeZone)
  const [loading, setLoading] = useState(!previewMode)
  const [error, setError] = useState('')
  const [items, setItems] = useState<WrapUpQueueItem[]>(previewItems ?? [])
  const [activeIndex, setActiveIndex] = useState<number | null>(null)
  useEscapeToClose(onClose, activeIndex === null)

  useEffect(() => {
    if (previewMode) {
      setItems(previewItems ?? [])
      setLoading(false)
      return
    }
    let cancelled = false
    const load = async () => {
      if (!supabase || !isSupabaseConfigured || !activeTenant?.id) {
        setError('Today’s wrap-up list is unavailable until a practice workspace is selected.')
        setLoading(false)
        return
      }
      setLoading(true)
      setError('')
      try {
        const tenantId = activeTenant.id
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
        const nextItems = selectTodayWrapUpSessions({
          bookings: bookingsResult.data ?? [],
          sessions: sessionsResult.data ?? [],
          invoices: invoicesResult.data ?? [],
          patientNameById,
          processNoteOutstandingBySessionId,
          todayKey,
          timeZone,
        })
        if (!cancelled) {
          setItems(nextItems)
        }
      } catch (loadError) {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : 'Today’s wrap-up list could not be loaded.')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [activeTenant?.id, previewItems, previewMode, timeZone, todayKey])

  const activeItem = activeIndex !== null ? items[activeIndex] ?? null : null

  if (activeItem && activeIndex !== null) {
    return (
      <SessionWrapUpWizard
        key={activeItem.sessionId}
        sessionId={previewMode ? undefined : activeItem.sessionId}
        bookingId={previewMode ? undefined : activeItem.bookingId}
        preview={previewMode ? {
          patientName: activeItem.patientName,
          practiceName: 'Harbour Kids Therapy',
          recipientEmail: 'jordan.cole@example.test',
          destination: 'Added to the monthly statement',
          invoiceLines: [{
            id: 'line-preview',
            procedure_name: 'Speech therapy session',
            procedure_code: 'ST-45',
            quantity: 1,
            unit_price: 850,
            line_total: 850,
          }],
          invoiceTotal: 850,
          startStep: 'invoice',
        } : undefined}
        queueLabel={`Wrap up today · ${activeIndex + 1} of ${items.length}`}
        hasNextSession={activeIndex < items.length - 1}
        onClose={() => {
          onQueueChange?.()
          onClose()
        }}
        onNextSession={() => {
          onQueueChange?.()
          setActiveIndex((current) => (current === null ? 0 : current + 1))
        }}
      />
    )
  }

  if (typeof document === 'undefined') return null

  return createPortal(
    <div className="session-wrapup-backdrop" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) onClose() }}>
      <section className="session-wrapup-card wrapup-today-card" role="dialog" aria-modal="true" aria-labelledby="wrapup-today-title">
        <header className="session-wrapup-header">
          <div>
            <p>End of day</p>
            <h2 id="wrapup-today-title">Wrap up today</h2>
          </div>
          <CloseButton label="Close wrap up today" onClick={onClose} />
        </header>
        <div className="session-wrapup-body">
          {loading ? (
            <p>Checking today’s sessions.</p>
          ) : error ? (
            <p className="session-wrapup-error" role="alert">{error}</p>
          ) : items.length === 0 ? (
            <p className="wrapup-today-empty">No sessions are waiting to be wrapped up today.</p>
          ) : (
            <ul className="wrapup-today-list">
              {items.map((item, index) => (
                <li key={item.sessionId}>
                  <span>
                    <strong>{item.patientName}</strong>
                    {' · '}
                    {formatTimeInTimeZone(item.startAt, timeZone)}
                  </span>
                  <button type="button" onClick={() => setActiveIndex(index)}>Start</button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <footer className="session-wrapup-footer">
          <Button variant="secondary" onClick={onClose}>Close</Button>
          {items.length > 0 && <Button onClick={() => setActiveIndex(0)}>Start wrap-up</Button>}
        </footer>
      </section>
    </div>,
    document.body,
  )
}
