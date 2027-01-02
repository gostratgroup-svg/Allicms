import { useEffect, useState } from 'react'
import { useAuth } from '../auth/AuthContext'
import { useAuthorization } from '../auth/permissions'
import { formatIcd10Codes, parseIcd10Codes, validateIcd10Codes } from '../lib/icd10'
import { formatMoney } from '../lib/overview'
import { loadClinicalNoteForSession, saveClinicalNoteComposer, skipProcessNoteForSession } from '../lib/processNotes'
import { fromDateTimeLocal, isInvoiceConfirmed, toDateTimeLocal, wrapUpBillingNotice } from '../lib/sessionWrapUp'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import type { Database } from '../lib/database.types'
import { startSessionFromBooking } from '../lib/bookingActions'
import { MobileHeader } from './MobileShell'

type SessionRow = Database['public']['Tables']['sessions']['Row']
type BookingRow = Database['public']['Tables']['bookings']['Row']
type PatientRow = Database['public']['Tables']['patients']['Row']
type InvoiceLineRow = Database['public']['Tables']['invoice_lines']['Row']

type LineEdit = { id: string; icd10Code: string }

export type MobileWrapUpPreview = {
  patientName: string
  attendance: string
  lines: Array<{ id: string; procedure_name: string; procedure_code: string | null; icd10_code: string | null; line_total: number }>
  previousIcd10Codes: string[]
  note: string
  issuedSummary?: string
}

const STEPS = ['Session', 'Note', 'Invoice'] as const

export function MobileWrapUp({
  bookingId,
  sessionId,
  preview,
  onClose,
  onFinished,
}: {
  bookingId?: string | null
  sessionId?: string | null
  preview?: MobileWrapUpPreview
  onClose: () => void
  onFinished?: () => void
}) {
  const { activeTenant, profile } = useAuth()
  const authorization = useAuthorization()
  const previewMode = Boolean(preview)
  const canComplete = previewMode || authorization.hasRole('admin', 'therapist', 'receptionist')
  const canConfirm = previewMode || authorization.hasRole('admin', 'finance', 'therapist', 'receptionist')
  const canWriteNote = previewMode || (authorization.hasPermission('tenant.clinical.view') && !authorization.isSuperAdmin)

  const [step, setStep] = useState(0)
  const [loading, setLoading] = useState(!previewMode)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [session, setSession] = useState<SessionRow | null>(null)
  const [booking, setBooking] = useState<BookingRow | null>(null)
  const [patient, setPatient] = useState<PatientRow | null>(null)
  const [attendance, setAttendance] = useState(preview?.attendance ?? 'attended')
  const [lines, setLines] = useState<InvoiceLineRow[]>([])
  const [lineEdits, setLineEdits] = useState<LineEdit[]>(
    preview?.lines.map((line) => ({ id: line.id, icd10Code: line.icd10_code ?? '' })) ?? [],
  )
  const [previousCodes, setPreviousCodes] = useState<string[]>(preview?.previousIcd10Codes ?? [])
  const [invoiceId, setInvoiceId] = useState<string | null>(null)
  const [invoiceStatus, setInvoiceStatus] = useState<string | null>(null)
  const [noteBody, setNoteBody] = useState(preview?.note ?? '')
  const [issuedSummary, setIssuedSummary] = useState(preview?.issuedSummary ?? '')
  const patientName = preview?.patientName
    || [patient?.preferred_name || patient?.first_name, patient?.last_name].filter(Boolean).join(' ')
    || 'Patient'

  useEffect(() => {
    if (previewMode) return
    let cancelled = false
    const load = async () => {
      if (!supabase || !isSupabaseConfigured || !activeTenant?.id) {
        setError('Wrap-up is unavailable until the practice workspace is connected.')
        setLoading(false)
        return
      }
      setLoading(true)
      setError('')
      try {
        let nextSessionId = sessionId ?? null
        if (!nextSessionId && bookingId) {
          const existing = await supabase.from('sessions').select('id').eq('booking_id', bookingId).eq('tenant_id', activeTenant.id).is('deleted_at', null).maybeSingle()
          nextSessionId = existing.data?.id ?? await startSessionFromBooking(bookingId)
        }
        if (!nextSessionId) throw new Error('This session could not be opened for wrap-up.')
        const sessionResult = await supabase.from('sessions').select('*').eq('id', nextSessionId).eq('tenant_id', activeTenant.id).maybeSingle()
        if (sessionResult.error || !sessionResult.data) throw new Error(sessionResult.error?.message || 'This session could not be found.')
        const nextSession = sessionResult.data as SessionRow
        const [bookingResult, patientResult] = await Promise.all([
          supabase.from('bookings').select('*').eq('id', nextSession.booking_id).maybeSingle(),
          supabase.from('patients').select('*').eq('id', nextSession.patient_id).maybeSingle(),
        ])
        if (bookingResult.error) throw new Error(bookingResult.error.message)
        if (patientResult.error) throw new Error(patientResult.error.message)
        if (cancelled) return
        setSession(nextSession)
        setBooking(bookingResult.data as BookingRow | null)
        setPatient(patientResult.data as PatientRow | null)
        if (nextSession.attendance_outcome) setAttendance(nextSession.attendance_outcome)

        const prepared = nextSession.session_status === 'completed'
          ? await supabase.rpc('prepare_wrap_up_invoice', { target_session_id: nextSession.id })
          : { data: null, error: null }
        if (prepared.error) throw new Error(prepared.error.message)
        const preparedRow = prepared.data?.[0]
        if (preparedRow?.invoice_id) {
          setInvoiceId(preparedRow.invoice_id)
          setInvoiceStatus(preparedRow.invoice_status)
          const linesResult = await supabase.from('invoice_lines').select('*').eq('invoice_id', preparedRow.invoice_id).is('deleted_at', null)
          if (linesResult.error) throw new Error(linesResult.error.message)
          setLines((linesResult.data ?? []) as InvoiceLineRow[])
          setLineEdits((linesResult.data ?? []).map((line) => ({ id: line.id, icd10Code: line.icd10_code ?? '' })))
        } else {
          const proceduresResult = await supabase.from('booking_procedures').select('id, procedure_name, procedure_code, line_total').eq('booking_id', nextSession.booking_id).is('deleted_at', null)
          if (!proceduresResult.error) {
            const fallbackLines = (proceduresResult.data ?? []).map((procedure) => ({
              id: procedure.id,
              procedure_name: procedure.procedure_name,
              procedure_code: procedure.procedure_code,
              icd10_code: null,
              line_total: procedure.line_total,
            })) as InvoiceLineRow[]
            setLines(fallbackLines)
            setLineEdits(fallbackLines.map((line) => ({ id: line.id, icd10Code: '' })))
          }
        }
        const codesResult = await supabase.rpc('patient_recent_icd10_codes', { target_patient_id: nextSession.patient_id })
        if (!codesResult.error) setPreviousCodes(codesResult.data ?? [])
        if (canWriteNote) {
          const note = await loadClinicalNoteForSession(supabase, activeTenant.id, nextSession.id, 'process_note')
          if (!cancelled) setNoteBody(note.body.replace(/<[^>]+>/g, ' ').trim())
        }
      } catch (loadError) {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : 'Wrap-up could not be opened.')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => { cancelled = true }
  }, [activeTenant?.id, bookingId, canWriteNote, previewMode, sessionId])

  const saveIcd10 = async (nextLines = lines, nextEdits = lineEdits) => {
    if (previewMode || !supabase || !activeTenant?.id) return
    for (const edit of nextEdits) {
      const icd10Error = validateIcd10Codes(edit.icd10Code)
      if (icd10Error) throw new Error(icd10Error)
      const normalized = formatIcd10Codes(parseIcd10Codes(edit.icd10Code))
      const existing = nextLines.find((line) => line.id === edit.id)
      if (!existing) continue
      if ((existing.icd10_code ?? '') === normalized) continue
      const result = await supabase.rpc('save_wrap_up_line_icd10', {
        target_line_id: edit.id,
        icd10_codes_input: normalized,
      })
      if (result.error) throw new Error(result.error.message)
    }
  }

  const saveNote = async () => {
    if (previewMode || !supabase || !activeTenant?.id || !session || !booking || !patient || !canWriteNote) return
    if (!noteBody.trim()) {
      await skipProcessNoteForSession({ supabase, tenantId: activeTenant.id, session, profileId: profile?.id ?? null })
      return
    }
    const existing = await loadClinicalNoteForSession(supabase, activeTenant.id, session.id, 'process_note')
    await saveClinicalNoteComposer({
      supabase,
      tenantId: activeTenant.id,
      session,
      booking,
      patient,
      noteType: 'process_note',
      body: noteBody,
      existingNote: existing.note,
      existingVersion: existing.version,
      profileId: profile?.id ?? null,
      finalise: true,
    })
  }

  const confirmInvoice = async () => {
    if (previewMode) {
      setIssuedSummary(preview?.issuedSummary || 'Invoice INV-0012 issued.')
      return
    }
    if (!canConfirm) throw new Error('Your current role cannot confirm this invoice.')
    if (!invoiceId || !supabase) throw new Error('The invoice is not ready yet.')
    await saveIcd10()
    if (isInvoiceConfirmed(invoiceStatus)) return
    const result = await supabase.rpc('confirm_and_issue_wrap_up_invoice', { target_invoice_id: invoiceId })
    if (result.error) throw new Error(result.error.message)
    setIssuedSummary(result.data?.[0]?.invoice_number ? `Invoice ${result.data[0].invoice_number} issued.` : 'Invoice issued.')
  }

  const goNext = async () => {
    setSaving(true)
    setError('')
    try {
      if (step === 0) {
        if (!previewMode && session && canComplete && session.session_status !== 'completed' && supabase) {
          const startValue = toDateTimeLocal(booking?.start_at ?? session.scheduled_start_at)
          const endValue = toDateTimeLocal(booking?.end_at ?? session.scheduled_end_at)
          const completeResult = await supabase.rpc('complete_session', {
            target_session_id: session.id,
            actual_start_at_input: fromDateTimeLocal(startValue),
            actual_end_at_input: fromDateTimeLocal(endValue),
            attendance_outcome_input: attendance,
            session_outcome_input: session.session_outcome || 'completed_as_planned',
          })
          if (completeResult.error) throw new Error(completeResult.error.message)
          const prepared = await supabase.rpc('prepare_wrap_up_invoice', { target_session_id: session.id })
          if (prepared.error) throw new Error(prepared.error.message)
          const preparedRow = prepared.data?.[0]
          if (preparedRow?.invoice_id && activeTenant?.id) {
            setInvoiceId(preparedRow.invoice_id)
            setInvoiceStatus(preparedRow.invoice_status)
            const linesResult = await supabase.from('invoice_lines').select('*').eq('invoice_id', preparedRow.invoice_id).is('deleted_at', null)
            if (linesResult.error) throw new Error(linesResult.error.message)
            const invoiceLines = (linesResult.data ?? []) as InvoiceLineRow[]
            const mappedEdits = invoiceLines.map((line, index) => ({
              id: line.id,
              icd10Code: lineEdits[index]?.icd10Code || line.icd10_code || '',
            }))
            setLines(invoiceLines)
            setLineEdits(mappedEdits)
            await saveIcd10(invoiceLines, mappedEdits)
            setStep((current) => current + 1)
            return
          }
        }
        await saveIcd10()
      }
      if (step === 1) await saveNote()
      if (step === 2) {
        await confirmInvoice()
        onFinished?.()
        return
      }
      setStep((current) => current + 1)
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : wrapUpBillingNotice(patientName))
    } finally {
      setSaving(false)
    }
  }

  const displayLines = previewMode
    ? (preview?.lines ?? [])
    : lines.map((line) => ({
      id: line.id,
      procedure_name: line.procedure_name,
      procedure_code: line.procedure_code,
      icd10_code: line.icd10_code,
      line_total: line.line_total,
    }))

  return (
    <div className="mobile-stack">
      <MobileHeader title="Wrap up" subtitle={patientName} onBack={onClose} />
      <p className="mobile-step-label">Step {step + 1} of 3 · {STEPS[step]}</p>
      {loading && <div className="mobile-empty">Opening wrap-up…</div>}
      {error && <div className="mobile-error">{error}</div>}
      {!loading && step === 0 && (
        <>
          <div className="mobile-choice-row">
            <button type="button" className={attendance === 'attended' ? 'active' : ''} onClick={() => setAttendance('attended')}>Attended</button>
            <button type="button" className={attendance === 'partial_attendance' ? 'active' : ''} onClick={() => setAttendance('partial_attendance')}>Partial</button>
          </div>
          {displayLines.map((line) => {
            const edit = lineEdits.find((item) => item.id === line.id)
            return (
              <article className="mobile-card" key={line.id} style={{ padding: 14 }}>
                <strong>{line.procedure_name}</strong>
                <p className="mobile-muted">Tariff {line.procedure_code || '—'} · {formatMoney(line.line_total)}</p>
                <label className="mobile-field">
                  <span>ICD-10</span>
                  <input
                    value={edit?.icd10Code ?? ''}
                    onChange={(event) => setLineEdits((current) => current.map((item) => item.id === line.id ? { ...item, icd10Code: event.target.value } : item))}
                    placeholder="Z50.1"
                  />
                </label>
              </article>
            )
          })}
          {previousCodes.length > 0 && (
            <div>
              <p className="mobile-muted">Use previous codes</p>
              <div className="mobile-icd10-reuse">
                {previousCodes.map((code) => (
                  <button
                    type="button"
                    key={code}
                    onClick={() => setLineEdits((current) => current.map((item, index) => (
                      index === 0 || !item.icd10Code
                        ? { ...item, icd10Code: formatIcd10Codes([...parseIcd10Codes(item.icd10Code), code]) }
                        : item
                    )))}
                  >
                    {code}
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}
      {!loading && step === 1 && (
        <label className="mobile-field">
          <span>Clinical note</span>
          <textarea value={noteBody} onChange={(event) => setNoteBody(event.target.value)} placeholder="What happened in this session?" />
        </label>
      )}
      {!loading && step === 2 && (
        <article className="mobile-card" style={{ padding: 16 }}>
          <strong>Confirm invoice</strong>
          <p className="mobile-muted">Confirming issues the invoice, same as wrap-up on the full site.</p>
          {displayLines.map((line) => (
            <p key={line.id}>{line.procedure_name} · {formatMoney(line.line_total)}</p>
          ))}
          {issuedSummary && <p>{issuedSummary}</p>}
        </article>
      )}
      {!loading && (
        <button type="button" className="mobile-primary" disabled={saving} onClick={() => void goNext()}>
          {step === 2 ? 'Confirm and issue invoice' : 'Continue'}
        </button>
      )}
    </div>
  )
}
