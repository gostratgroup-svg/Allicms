import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useAuth } from '../auth/AuthContext'
import { useAuthorization } from '../auth/permissions'
import { FeedbackCommunicationComposer } from './patients/FeedbackCommunicationComposer'
import { RichTextComposer } from './RichTextComposer'
import { CloseButton } from './CloseButton'
import { Button } from './ui'
import { OnboardingOutstandingNotice } from './OnboardingOutstandingNotice'
import { dismissAppNotice, showWarningNotice } from '../lib/appNotice'
import type { Database, Json } from '../lib/database.types'
import {
  editableInvoiceStatuses,
  getFriendlyInvoiceError,
  type InvoiceConfirmDetail,
} from '../lib/invoiceConfirm'
import { resolveFeedbackRecipient } from '../lib/feedbackCommunication'
import { formatMoney } from '../lib/overview'
import { buildPersonalTodoInsert, personalTodoSaveErrorMessage } from '../lib/personalTodos'
import {
  isEditableProcessNoteStatus,
  loadClinicalNoteForSession,
  saveClinicalNoteComposer,
  skipProcessNoteForSession,
} from '../lib/processNotes'
import {
  WRAP_UP_STEP_LABELS,
  fromDateTimeLocal,
  invoiceDestinationLabel,
  invoiceIssuedSummary,
  isInvoiceConfirmed,
  toDateTimeLocal,
  wrapUpBillingNotice,
  wrapUpStepNumber,
  type WrapUpStep,
} from '../lib/sessionWrapUp'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import { formatIcd10Codes, parseIcd10Codes, validateIcd10Codes } from '../lib/icd10'
import { prefillWrapUpIcd10, serviceDefaultIcd10 } from '../lib/serviceIcd10'

type SessionRow = Database['public']['Tables']['sessions']['Row']
type BookingRow = Database['public']['Tables']['bookings']['Row']
type PatientRow = Database['public']['Tables']['patients']['Row']
type ResponsiblePartyRow = Database['public']['Tables']['responsible_parties']['Row']
type InvoiceRow = Database['public']['Tables']['invoices']['Row']
type InvoiceLineRow = Database['public']['Tables']['invoice_lines']['Row']
type ClinicalNoteRow = Database['public']['Tables']['clinical_notes']['Row']
type ClinicalNoteVersionRow = Database['public']['Tables']['clinical_note_versions']['Row']

const attendanceOutcomes = ['attended', 'partial_attendance']
const sessionOutcomes = ['completed_as_planned', 'completed_with_changes', 'follow_up_required', 'report_required', 'feedback_required', 'referred_on']
const wrapUpBillingNoticeId = 'wrap-up-billing'
const wrapUpRoles = ['admin', 'finance', 'therapist', 'receptionist'] as const

export type WrapUpTodoDraft = {
  id: string
  title: string
  dueDate: string
}

export type SessionWrapUpPreview = {
  patientName: string
  practiceName: string
  recipientEmail: string | null
  destination: string
  invoiceLines: Array<{
    id: string
    procedure_name: string
    procedure_code: string | null
    icd10_code?: string | null
    service_default_icd10?: string | null
    quantity: number
    unit_price: number
    line_total: number
  }>
  previousIcd10Codes?: string[]
  invoiceTotal: number
  processNote?: string
  startStep?: WrapUpStep
  billingIncomplete?: boolean
  invoiceConfirmed?: boolean
  issuedSummary?: string
  billingContacts?: Array<{ id: string; full_name: string; email: string | null; phone: string | null; relationship_to_patient: string | null }>
}

type SessionWrapUpWizardProps = {
  sessionId?: string
  bookingId?: string | null
  preview?: SessionWrapUpPreview
  queueLabel?: string
  hasNextSession?: boolean
  onClose: () => void
  onNextSession?: () => void
  onSessionCompleted?: (session: Pick<SessionRow, 'id' | 'booking_id' | 'session_status'>) => void
  onInvoiceChange?: (invoice: Pick<InvoiceRow, 'id' | 'session_id' | 'patient_id' | 'invoice_status' | 'payment_status' | 'balance_due' | 'invoice_date' | 'confirmed_at' | 'issued_at'>) => void
  onClinicalNoteChange?: (note: Pick<ClinicalNoteRow, 'booking_id' | 'session_id' | 'note_type' | 'note_status'>) => void
  onProcessNoteSkipChange?: (sessionId: string) => void
}

type LineEdit = {
  id: string
  quantity: string
  unitPrice: string
  icd10Code: string
}

function formatLabel(value: string) {
  return value.replaceAll('_', ' ')
}

function friendlySessionError(error: unknown, fallback: string) {
  const message = error instanceof Error ? error.message : fallback
  if (message.includes('Not allowed')) return 'Your current role is not allowed to perform this session action.'
  if (message.includes('At least one active billable')) return 'At least one billable delivered procedure is required before completion.'
  if (message.includes('Actual start and end')) return 'Actual start and end times are required, and the end time must be after the start time.'
  return getFriendlyInvoiceError(error, message || fallback)
}

export function SessionWrapUpWizard({
  sessionId,
  bookingId,
  preview,
  queueLabel,
  hasNextSession = false,
  onClose,
  onNextSession,
  onSessionCompleted,
  onInvoiceChange,
  onClinicalNoteChange,
  onProcessNoteSkipChange,
}: SessionWrapUpWizardProps) {
  const { activeTenant, profile, user } = useAuth()
  const authorization = useAuthorization()
  const previewMode = Boolean(preview)
  const canCompleteSession = previewMode || authorization.hasRole('admin', 'therapist', 'receptionist')
  const canConfirmInvoice = previewMode || authorization.hasRole(...wrapUpRoles)
  const canManageFinance = previewMode || authorization.hasPermission('tenant.finance.manage')
  const canWriteProcessNote = previewMode || (authorization.hasPermission('tenant.clinical.view') && !authorization.isSuperAdmin)
  const canCreateFeedback = previewMode || (authorization.hasRole('admin', 'therapist', 'receptionist') && !authorization.isSuperAdmin)
  const practiceName = preview?.practiceName || activeTenant?.trading_name || activeTenant?.practice_name || 'Practice'

  const [step, setStep] = useState<WrapUpStep>(preview?.startStep ?? 'invoice')
  const [loading, setLoading] = useState(!previewMode)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false)
  const [session, setSession] = useState<SessionRow | null>(null)
  const [booking, setBooking] = useState<BookingRow | null>(null)
  const [patient, setPatient] = useState<PatientRow | null>(null)
  const [contacts, setContacts] = useState<ResponsiblePartyRow[]>([])
  const [invoiceDetail, setInvoiceDetail] = useState<InvoiceConfirmDetail | null>(null)
  const [billingMetadata, setBillingMetadata] = useState<Json | null>(null)
  const [clinicalNote, setClinicalNote] = useState<ClinicalNoteRow | null>(null)
  const [clinicalNoteVersion, setClinicalNoteVersion] = useState<ClinicalNoteVersionRow | null>(null)
  const [actualStartAt, setActualStartAt] = useState('2027-01-01T14:00')
  const [actualEndAt, setActualEndAt] = useState('2027-01-01T15:00')
  const [attendanceOutcome, setAttendanceOutcome] = useState('attended')
  const [sessionOutcome, setSessionOutcome] = useState('completed_as_planned')
  const [lineEdits, setLineEdits] = useState<LineEdit[]>(() => (preview?.invoiceLines ?? []).map((line) => ({
    id: line.id,
    quantity: String(line.quantity),
    unitPrice: String(line.unit_price),
    icd10Code: prefillWrapUpIcd10(line.icd10_code, line.service_default_icd10),
  })))
  const [previousIcd10Codes, setPreviousIcd10Codes] = useState<string[]>(preview?.previousIcd10Codes ?? [])
  const [processNote, setProcessNote] = useState(preview?.processNote ?? '')
  const [processNoteLocked, setProcessNoteLocked] = useState(false)
  const [feedbackDirty, setFeedbackDirty] = useState(false)
  const [todoTitle, setTodoTitle] = useState('')
  const [todoDueDate, setTodoDueDate] = useState('')
  const [todos, setTodos] = useState<WrapUpTodoDraft[]>([])
  const [sessionCompleted, setSessionCompleted] = useState(Boolean(previewMode))
  const [invoiceConfirmed, setInvoiceConfirmed] = useState(Boolean(preview?.invoiceConfirmed || (preview?.startStep && preview.startStep !== 'invoice')))
  const [billingIncomplete, setBillingIncomplete] = useState(Boolean(preview?.billingIncomplete))
  const [issuedSummary, setIssuedSummary] = useState(preview?.issuedSummary ?? '')
  const [billingChoice, setBillingChoice] = useState('patient')
  const [billingName, setBillingName] = useState(preview?.patientName ?? '')
  const [billingEmail, setBillingEmail] = useState('')
  const [billingPhone, setBillingPhone] = useState('')
  const [billingRelationship, setBillingRelationship] = useState('guardian')
  const [noteResult, setNoteResult] = useState<'saved' | 'skipped' | ''>('')
  const [emailResult, setEmailResult] = useState<'sent' | 'skipped' | 'saved' | ''>('')
  const [savedTodoCount, setSavedTodoCount] = useState(0)
  const dialogRef = useRef<HTMLElement>(null)

  const patientName = preview?.patientName
    || (patient ? `${patient.preferred_name?.trim() || patient.first_name} ${patient.last_name}`.trim() : 'Patient')
  const recipient = preview
    ? { email: preview.recipientEmail, recipientType: 'patient' as const }
    : patient
      ? resolveFeedbackRecipient(patient, contacts)
      : { email: null, recipientType: 'patient' as const }
  const destination = preview?.destination ?? invoiceDestinationLabel({
    billingMetadata,
    recipientEmail: invoiceDetail?.partySnapshot?.billing_email || recipient.email,
  })
  const invoiceLines = preview?.invoiceLines ?? (invoiceDetail?.lines ?? []).map((line) => ({
    id: line.id,
    procedure_name: line.procedure_name,
    procedure_code: line.procedure_code,
    icd10_code: line.icd10_code,
    quantity: Number(line.quantity),
    unit_price: Number(line.unit_price),
    line_total: Number(line.line_total),
  }))
  const invoiceTotal = preview?.invoiceTotal ?? Number(invoiceDetail?.invoice.total_amount ?? 0)
  const invoiceEditable = Boolean(
    canManageFinance
    && invoiceDetail
    && editableInvoiceStatuses.includes(invoiceDetail.invoice.invoice_status),
  )
  const unsavedInput = Boolean(
    (step === 'note' && processNote.trim() && noteResult !== 'saved')
    || (step === 'feedback' && feedbackDirty && !emailResult)
    || (step === 'todos' && (todoTitle.trim() || todos.length) && savedTodoCount === 0)
    || (step === 'invoice' && detailsOpen),
  )

  const loadInvoiceDetail = async (invoiceId: string, tenantId: string) => {
    if (!supabase) throw new Error('Finance records are unavailable.')
    const [invoiceResult, lineResult, partyResult, issuerResult] = await Promise.all([
      supabase.from('invoices').select('*').eq('id', invoiceId).eq('tenant_id', tenantId).is('deleted_at', null).single(),
      supabase.from('invoice_lines').select('*').eq('invoice_id', invoiceId).eq('tenant_id', tenantId).is('deleted_at', null).order('line_order'),
      supabase.from('invoice_party_snapshots').select('*').eq('invoice_id', invoiceId).eq('tenant_id', tenantId).is('deleted_at', null).maybeSingle(),
      supabase.from('invoice_issuer_snapshots').select('*').eq('invoice_id', invoiceId).eq('tenant_id', tenantId).is('deleted_at', null).maybeSingle(),
    ])
    if (invoiceResult.error) throw invoiceResult.error
    if (lineResult.error) throw lineResult.error
    if (partyResult.error) throw partyResult.error
    if (issuerResult.error) throw issuerResult.error
    const detail: InvoiceConfirmDetail = {
      invoice: invoiceResult.data as InvoiceRow,
      lines: (lineResult.data ?? []) as InvoiceLineRow[],
      partySnapshot: partyResult.data ?? null,
      issuerSnapshot: issuerResult.data ?? null,
    }
    setInvoiceDetail(detail)
    const itemIds = detail.lines.map((line) => line.source_price_list_item_id).filter((id): id is string => Boolean(id))
    const serviceDefaults = new Map<string, string>()
    if (itemIds.length && supabase) {
      const items = await supabase.from('price_list_items').select('id, icd10_code, metadata').in('id', itemIds)
      for (const item of items.data ?? []) serviceDefaults.set(item.id, serviceDefaultIcd10(item))
    }
    setLineEdits(detail.lines.map((line) => ({
      id: line.id,
      quantity: String(line.quantity),
      unitPrice: String(line.unit_price),
      icd10Code: prefillWrapUpIcd10(line.icd10_code, line.source_price_list_item_id ? serviceDefaults.get(line.source_price_list_item_id) : ''),
    })))
    if (detail.invoice.patient_id && supabase) {
      const recent = await supabase.rpc('patient_recent_icd10_codes', { target_patient_id: detail.invoice.patient_id })
      if (!recent.error && Array.isArray(recent.data)) setPreviousIcd10Codes(recent.data.filter(Boolean))
    }
    if (isInvoiceConfirmed(detail.invoice.invoice_status) || Boolean(detail.invoice.issued_at)) setInvoiceConfirmed(true)
    const delivery = detail.invoice.metadata && typeof detail.invoice.metadata === 'object' && !Array.isArray(detail.invoice.metadata)
      ? detail.invoice.metadata.delivery
      : null
    if (detail.invoice.issued_at) {
      setIssuedSummary(invoiceIssuedSummary({
        invoiceNumber: detail.invoice.invoice_number,
        delivery: delivery ?? null,
        fallbackDestination: invoiceDestinationLabel({
          billingMetadata,
          recipientEmail: detail.partySnapshot?.billing_email,
        }),
      }))
    }
    onInvoiceChange?.(detail.invoice)
    return detail
  }

  const showBillingNotice = (name: string, incomplete: boolean) => {
    if (incomplete) {
      setBillingIncomplete(true)
      showWarningNotice(wrapUpBillingNotice(name), wrapUpBillingNoticeId)
      return
    }
    setBillingIncomplete(false)
    dismissAppNotice(wrapUpBillingNoticeId)
  }

  const ensureDraftInvoice = async (targetSessionId: string, tenantId: string, displayName: string) => {
    if (!supabase) throw new Error('Finance records are unavailable.')
    const prepared = await supabase.rpc('prepare_wrap_up_invoice', { target_session_id: targetSessionId })
    if (prepared.error) throw prepared.error
    const preparedRow = prepared.data?.[0]
    if (!preparedRow?.invoice_id) throw new Error('The invoice could not be created from the delivered services.')
    const detail = await loadInvoiceDetail(preparedRow.invoice_id, tenantId)
    showBillingNotice(preparedRow.patient_name || displayName, preparedRow.billing_complete === false && !isInvoiceConfirmed(detail.invoice.invoice_status))
    return detail
  }

  const completeSessionIfNeeded = async (
    currentSession: SessionRow,
    currentBooking: BookingRow | null,
    times?: { startAt: string; endAt: string; attendance: string; outcome: string },
  ) => {
    if (!supabase) throw new Error('The session could not be completed.')
    if (currentSession.session_status === 'completed') {
      setSessionCompleted(true)
      return currentSession
    }
    if (!canCompleteSession) throw new Error('Your current role cannot complete this session.')
    const startValue = times?.startAt || actualStartAt || toDateTimeLocal(currentBooking?.start_at ?? currentSession.scheduled_start_at)
    const endValue = times?.endAt || actualEndAt || toDateTimeLocal(currentBooking?.end_at ?? currentSession.scheduled_end_at)
    const attendanceValue = times?.attendance || attendanceOutcome
    const outcomeValue = times?.outcome || sessionOutcome
    const start = startValue ? new Date(startValue) : null
    const end = endValue ? new Date(endValue) : null
    if (!start || Number.isNaN(start.getTime())) throw new Error('Actual start time is required.')
    if (!end || Number.isNaN(end.getTime())) throw new Error('Actual end time is required.')
    if (end <= start) throw new Error('Actual end must be after actual start.')

    const result = await supabase.rpc('complete_session', {
      target_session_id: currentSession.id,
      actual_start_at_input: fromDateTimeLocal(startValue),
      actual_end_at_input: fromDateTimeLocal(endValue),
      attendance_outcome_input: attendanceValue,
      session_outcome_input: outcomeValue,
    })
    if (result.error) throw new Error(result.error.message)
    const rpcRow = result.data?.[0]
    if (rpcRow?.session_status !== 'completed' && currentSession.session_status !== 'completed') {
      throw new Error('The session could not be completed.')
    }
    const refreshed = await supabase.from('sessions').select('*').eq('id', currentSession.id).single()
    if (refreshed.error) throw new Error(refreshed.error.message)
    const nextSession = refreshed.data as SessionRow
    setSession(nextSession)
    setSessionCompleted(true)
    onSessionCompleted?.({ id: nextSession.id, booking_id: nextSession.booking_id, session_status: 'completed' })
    return nextSession
  }

  useEffect(() => {
    if (previewMode) {
      setLoading(false)
      setSessionCompleted(true)
      setInvoiceConfirmed(Boolean(preview?.invoiceConfirmed || (preview?.startStep && preview.startStep !== 'invoice')))
      if (preview?.billingIncomplete) showWarningNotice(wrapUpBillingNotice(preview.patientName), wrapUpBillingNoticeId)
      return () => dismissAppNotice(wrapUpBillingNoticeId)
    }
    let cancelled = false

    const start = async () => {
      if (!supabase || !isSupabaseConfigured || !activeTenant?.id || (!sessionId && !bookingId)) {
        setError('This session wrap-up could not be opened.')
        setLoading(false)
        return
      }
      setLoading(true)
      setError('')
      try {
        const tenantId = activeTenant.id
        let nextSession: SessionRow | null = null
        if (sessionId) {
          const sessionResult = await supabase.from('sessions').select('*').eq('id', sessionId).eq('tenant_id', tenantId).is('deleted_at', null).maybeSingle()
          if (sessionResult.error) throw new Error(sessionResult.error.message)
          nextSession = sessionResult.data as SessionRow | null
        } else if (bookingId) {
          const sessionResult = await supabase.from('sessions').select('*').eq('booking_id', bookingId).eq('tenant_id', tenantId).is('deleted_at', null).maybeSingle()
          if (sessionResult.error) throw new Error(sessionResult.error.message)
          nextSession = sessionResult.data as SessionRow | null
        }
        if (!nextSession) throw new Error('This session could not be found.')

        const [bookingResult, patientResult, billingResult] = await Promise.all([
          supabase.from('bookings').select('*').eq('id', nextSession.booking_id).eq('tenant_id', tenantId).is('deleted_at', null).maybeSingle(),
          supabase.from('patients').select('*').eq('id', nextSession.patient_id).eq('tenant_id', tenantId).is('deleted_at', null).maybeSingle(),
          supabase.from('billing_settings').select('metadata').eq('tenant_id', tenantId).is('deleted_at', null).maybeSingle(),
        ])
        if (bookingResult.error) throw new Error(bookingResult.error.message)
        if (patientResult.error) throw new Error(patientResult.error.message)
        if (billingResult.error) throw new Error(billingResult.error.message)
        const nextBooking = bookingResult.data as BookingRow | null
        const nextPatient = patientResult.data as PatientRow | null
        if (!nextPatient) throw new Error('This patient could not be found.')

        const contactsResult = await supabase
          .from('responsible_parties')
          .select('*')
          .eq('tenant_id', tenantId)
          .eq('patient_id', nextPatient.id)
          .is('deleted_at', null)
        if (contactsResult.error) throw new Error(contactsResult.error.message)

        if (cancelled) return
        setSession(nextSession)
        setBooking(nextBooking)
        setPatient(nextPatient)
        setContacts((contactsResult.data ?? []) as ResponsiblePartyRow[])
        setBillingMetadata((billingResult.data as { metadata: Json } | null)?.metadata ?? null)
        setBillingName(`${nextPatient.preferred_name?.trim() || nextPatient.first_name} ${nextPatient.last_name}`.trim())
        setBillingEmail(nextPatient.email ?? '')
        setBillingPhone(nextPatient.phone ?? '')
        const startAt = toDateTimeLocal(nextSession.actual_start_at) || toDateTimeLocal(nextBooking?.start_at ?? nextSession.scheduled_start_at)
        const endAt = toDateTimeLocal(nextSession.actual_end_at) || toDateTimeLocal(nextBooking?.end_at ?? nextSession.scheduled_end_at)
        const attendance = nextSession.attendance_outcome === 'not_recorded' || !nextSession.attendance_outcome ? 'attended' : nextSession.attendance_outcome
        const outcome = nextSession.session_outcome || 'completed_as_planned'
        setActualStartAt(startAt)
        setActualEndAt(endAt)
        setAttendanceOutcome(attendance)
        setSessionOutcome(outcome)

        const completedSession = await completeSessionIfNeeded(nextSession, nextBooking, {
          startAt,
          endAt,
          attendance,
          outcome,
        })
        if (canConfirmInvoice) {
          try {
            await ensureDraftInvoice(completedSession.id, tenantId, `${nextPatient.preferred_name?.trim() || nextPatient.first_name} ${nextPatient.last_name}`.trim())
          } catch (invoiceError) {
            setError(friendlySessionError(invoiceError, 'The draft invoice could not be prepared.'))
          }
        }

        if (canWriteProcessNote) {
          const loaded = await loadClinicalNoteForSession(supabase, tenantId, completedSession.id, 'process_note')
          if (cancelled) return
          setClinicalNote(loaded.note)
          setClinicalNoteVersion(loaded.version)
          setProcessNote(loaded.body)
          setProcessNoteLocked(Boolean(loaded.note && !isEditableProcessNoteStatus(loaded.note.note_status)))
        }
      } catch (startError) {
        if (!cancelled) setError(friendlySessionError(startError, 'Session wrap-up could not start.'))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void start()
    return () => {
      cancelled = true
      dismissAppNotice(wrapUpBillingNoticeId)
    }
  }, [activeTenant?.id, bookingId, previewMode, sessionId])

  const requestClose = () => {
    if (saving) return
    if (unsavedInput) {
      setCloseConfirmOpen(true)
      return
    }
    onClose()
  }

  const saveLineEdits = async () => {
    if (previewMode || !invoiceDetail || !supabase || !activeTenant?.id) return
    for (const edit of lineEdits) {
      const existing = invoiceDetail.lines.find((line) => line.id === edit.id)
      if (!existing) continue
      const icd10Error = validateIcd10Codes(edit.icd10Code)
      if (icd10Error) throw new Error(icd10Error)
      const normalizedIcd10 = formatIcd10Codes(parseIcd10Codes(edit.icd10Code))
      if ((existing.icd10_code ?? '') !== normalizedIcd10) {
        const icdResult = await supabase.rpc('save_wrap_up_line_icd10', {
          target_line_id: edit.id,
          icd10_codes_input: normalizedIcd10,
        })
        if (icdResult.error) throw new Error(icdResult.error.message)
      }
      if (!invoiceEditable) continue
      const quantity = Number(edit.quantity)
      const unitPrice = Number(edit.unitPrice)
      if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('Quantity must be greater than zero.')
      if (!Number.isFinite(unitPrice) || unitPrice < 0) throw new Error('Unit price cannot be negative.')
      if (Number(existing.quantity) === quantity && Number(existing.unit_price) === unitPrice) continue
      const result = await supabase.from('invoice_lines').update({
        quantity,
        unit_price: unitPrice,
        differs_from_source: true,
        change_reason: existing.change_reason?.trim() || 'Wrap-up invoice review',
        updated_by_profile_id: profile?.id ?? null,
      }).eq('id', edit.id).eq('tenant_id', activeTenant.id)
      if (result.error) throw new Error(result.error.message)
    }
    await loadInvoiceDetail(invoiceDetail.invoice.id, activeTenant.id)
  }

  const saveBillingDetails = async () => {
    setSaving(true)
    setError('')
    try {
      if (previewMode) {
        if (!billingName.trim() || (!billingEmail.trim() && !billingPhone.trim())) {
          throw new Error('Add a name and an email or cell number for the responsible party.')
        }
        showBillingNotice(patientName, false)
        return
      }
      if (!invoiceDetail || !supabase || !activeTenant?.id) throw new Error('The invoice is not ready yet.')
      const usePatient = billingChoice === 'patient'
      const selectedContact = contacts.find((contact) => contact.id === billingChoice)
      const result = await supabase.rpc('save_wrap_up_responsible_party', {
        target_invoice_id: invoiceDetail.invoice.id,
        responsible_party_id_input: selectedContact?.id ?? null,
        full_name_input: billingName.trim(),
        email_input: billingEmail.trim() || null,
        phone_input: billingPhone.trim() || null,
        relationship_input: usePatient ? 'self' : (selectedContact?.relationship_to_patient || billingRelationship),
        use_patient_input: usePatient,
      })
      if (result.error) throw new Error(result.error.message)
      const row = result.data?.[0]
      const contactsResult = await supabase
        .from('responsible_parties')
        .select('*')
        .eq('tenant_id', activeTenant.id)
        .eq('patient_id', invoiceDetail.invoice.patient_id)
        .is('deleted_at', null)
      if (contactsResult.error) throw new Error(contactsResult.error.message)
      setContacts((contactsResult.data ?? []) as ResponsiblePartyRow[])
      await loadInvoiceDetail(invoiceDetail.invoice.id, activeTenant.id)
      showBillingNotice(patientName, row?.billing_complete === false)
    } catch (billingError) {
      setError(friendlySessionError(billingError, 'Billing details could not be saved.'))
    } finally {
      setSaving(false)
    }
  }

  const confirmInvoice = async () => {
    setSaving(true)
    setError('')
    try {
      if (previewMode) {
        if (billingIncomplete) {
          showBillingNotice(patientName, true)
          throw new Error(wrapUpBillingNotice(patientName))
        }
        setInvoiceConfirmed(true)
        setIssuedSummary(preview?.issuedSummary || invoiceIssuedSummary({
          invoiceNumber: 'INV-0012',
          delivery: { emailed: true, recipient_email: preview?.recipientEmail ?? 'charl.spurgon@example.test', added_to_statement: true, statement_month: 'January' },
        }))
        setStep('note')
        return
      }
      if (!session) throw new Error('This session is not ready yet.')
      if (!sessionCompleted) {
        await completeSessionIfNeeded(session, booking)
      } else if (supabase && actualStartAt && actualEndAt) {
        const updateResult = await supabase.from('sessions').update({
          actual_start_at: fromDateTimeLocal(actualStartAt),
          actual_end_at: fromDateTimeLocal(actualEndAt),
          attendance_outcome: attendanceOutcome,
          session_outcome: sessionOutcome,
        }).eq('id', session.id)
        if (updateResult.error) throw new Error(updateResult.error.message)
      }
      if (!canConfirmInvoice) throw new Error('Your current role cannot confirm this invoice.')
      if (!activeTenant?.id) throw new Error('Finance records are unavailable.')
      await saveLineEdits()
      const detail = invoiceDetail ?? await ensureDraftInvoice(session.id, activeTenant.id, patientName)
      if (isInvoiceConfirmed(detail.invoice.invoice_status) || detail.invoice.issued_at) {
        setInvoiceConfirmed(true)
        setStep('note')
        return
      }
      if (billingIncomplete) {
        showBillingNotice(patientName, true)
        throw new Error(wrapUpBillingNotice(patientName))
      }
      if (!supabase) throw new Error('Finance records are unavailable.')
      const confirmResult = await supabase.rpc('confirm_and_issue_wrap_up_invoice', { target_invoice_id: detail.invoice.id })
      if (confirmResult.error) throw new Error(confirmResult.error.message)
      const issued = await loadInvoiceDetail(detail.invoice.id, activeTenant.id)
      if (!issued.invoice.issued_at && !isInvoiceConfirmed(issued.invoice.invoice_status)) {
        throw new Error('The invoice was not issued.')
      }
      showBillingNotice(patientName, false)
      setInvoiceConfirmed(true)
      setStep('note')
    } catch (confirmError) {
      setError(friendlySessionError(confirmError, 'The invoice could not be confirmed.'))
    } finally {
      setSaving(false)
    }
  }

  const saveProcessNote = async () => {
    setSaving(true)
    setError('')
    try {
      if (previewMode) {
        setNoteResult(processNote.trim() ? 'saved' : 'skipped')
        setStep('feedback')
        return
      }
      if (!processNote.trim()) {
        await skipProcessNote()
        return
      }
      if (!supabase || !activeTenant?.id || !session || !booking || !patient) {
        throw new Error('The Process Note could not be saved for this session.')
      }
      if (!processNoteLocked) {
        const saved = await saveClinicalNoteComposer({
          supabase,
          tenantId: activeTenant.id,
          session,
          booking,
          patient,
          noteType: 'process_note',
          body: processNote,
          existingNote: clinicalNote,
          existingVersion: clinicalNoteVersion,
          profileId: profile?.id ?? null,
          finalise: false,
        })
        setClinicalNote(saved.note)
        setClinicalNoteVersion(saved.version)
        onClinicalNoteChange?.(saved.note)
      }
      setNoteResult('saved')
      setStep('feedback')
    } catch (noteError) {
      setError(noteError instanceof Error ? noteError.message : 'The Process Note could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  const skipProcessNote = async () => {
    setSaving(true)
    setError('')
    try {
      if (!previewMode && supabase && activeTenant?.id && session && !processNoteLocked && !processNote.trim()) {
        await skipProcessNoteForSession({
          supabase,
          tenantId: activeTenant.id,
          session,
          profileId: profile?.id ?? null,
        })
        onProcessNoteSkipChange?.(session.id)
      }
      setNoteResult(processNoteLocked ? 'saved' : 'skipped')
      setStep('feedback')
    } catch (skipError) {
      setError(skipError instanceof Error ? skipError.message : 'The Process Note could not be skipped.')
    } finally {
      setSaving(false)
    }
  }

  const handleFeedbackSent = (saved: { email_status: string }) => {
    setEmailResult(saved.email_status === 'not_emailed_no_email' ? 'saved' : 'sent')
    setFeedbackDirty(false)
    setStep('todos')
  }

  const addTodo = () => {
    const title = todoTitle.trim()
    if (!title) return
    setTodos((current) => [...current, { id: `draft-${Date.now()}-${current.length}`, title, dueDate: todoDueDate }])
    setTodoTitle('')
    setTodoDueDate('')
  }

  const finishTodos = async (skip: boolean) => {
    setSaving(true)
    setError('')
    try {
      const drafts = skip ? [] : [...todos, ...(todoTitle.trim() ? [{ id: 'draft-current', title: todoTitle.trim(), dueDate: todoDueDate }] : [])]
      if (!previewMode && drafts.length) {
        if (!supabase || !activeTenant?.id || !user?.id || !patient) throw new Error('Sign in again to save this to-do.')
        for (const todo of drafts) {
          const payload = buildPersonalTodoInsert({
            tenantId: activeTenant.id,
            userId: user.id,
            title: todo.title,
            dueDate: todo.dueDate,
            patientId: patient.id,
          })
          const result = await supabase.from('user_todos').insert(payload)
          if (result.error) throw new Error(personalTodoSaveErrorMessage(result.error))
        }
      }
      setSavedTodoCount(drafts.length)
      setTodos([])
      setTodoTitle('')
      setTodoDueDate('')
      setStep('summary')
    } catch (todoError) {
      setError(todoError instanceof Error ? todoError.message : 'The to-do could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  const goPrimary = () => {
    if (saving || loading) return
    if (step === 'invoice') {
      if (invoiceConfirmed) {
        setStep('note')
        return
      }
      void confirmInvoice()
      return
    }
    if (step === 'note') {
      void saveProcessNote()
      return
    }
    if (step === 'feedback') {
      return
    }
    if (step === 'todos') {
      void finishTodos(false)
      return
    }
    onClose()
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        if (closeConfirmOpen) {
          setCloseConfirmOpen(false)
          return
        }
        requestClose()
        return
      }
      if (event.key !== 'Enter' || event.shiftKey) return
      const target = event.target as HTMLElement | null
      if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'BUTTON' || target.closest('button'))) return
      event.preventDefault()
      goPrimary()
    }
    document.addEventListener('keydown', onKeyDown)
    const originalOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    dialogRef.current?.focus()
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = originalOverflow
    }
  })

  if (typeof document === 'undefined') return null

  const stepNumber = wrapUpStepNumber(step)
  const primaryLabel = saving
    ? 'Saving'
    : step === 'invoice'
      ? (invoiceConfirmed ? 'Next' : 'Confirm invoice')
      : step === 'note'
        ? 'Next'
        : step === 'feedback'
          ? 'Send & next'
          : step === 'todos'
            ? 'Done'
            : 'Close'

  return createPortal(
    <div
      className="session-wrapup-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target) requestClose()
      }}
    >
      <section
        ref={dialogRef}
        className="session-wrapup-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="session-wrapup-title"
        tabIndex={-1}
      >
        <header className="session-wrapup-header">
          <div>
            <p>{queueLabel || 'Session wrap-up'}</p>
            <h2 id="session-wrapup-title">{patientName}</h2>
            {patient && <OnboardingOutstandingNotice patient={patient} bookingId={booking?.id} compact />}
          </div>
          <div className="session-wrapup-progress">
            {step !== 'summary' && <span>Step {stepNumber} of 4</span>}
            <div className="session-wrapup-dots" aria-hidden="true">
              {(['invoice', 'note', 'feedback', 'todos'] as WrapUpStep[]).map((item, index) => (
                <span key={item} className={step === item ? 'is-active' : index < stepNumber - (step === 'summary' ? 0 : 1) || step === 'summary' ? 'is-done' : ''} />
              ))}
            </div>
            <CloseButton label="Close session wrap-up" disabled={saving} onClick={requestClose} />
          </div>
        </header>

        <div className="session-wrapup-body">
          {closeConfirmOpen ? (
            <div className="session-wrapup-confirm">
              <h3>Close wrap-up?</h3>
              <p>Unsaved notes, emails or to-dos on this step will be lost. A completed session and confirmed invoice stay saved.</p>
              <div className="session-wrapup-footer" style={{ padding: 0, border: 0 }}>
                <Button variant="secondary" onClick={() => setCloseConfirmOpen(false)}>Keep going</Button>
                <Button onClick={onClose}>Close</Button>
              </div>
            </div>
          ) : loading ? (
            <div className="session-wrapup-step">
              <h3>Preparing wrap-up</h3>
              <p>Completing the session and loading the draft invoice.</p>
            </div>
          ) : (
            <div className="session-wrapup-step" key={step}>
              {step === 'invoice' && (
                <>
                  <p className="session-wrapup-kicker">{WRAP_UP_STEP_LABELS.invoice}</p>
                  <h3>Confirm this invoice</h3>
                  <p>Invoice confirmation is required to finish wrap-up. Attendance is recorded as attended and completed as planned unless you edit it.</p>
                  {sessionCompleted && <p className="session-wrapup-required">Session marked completed.</p>}
                  <button className="session-wrapup-details-toggle" type="button" disabled={saving} onClick={() => setDetailsOpen((current) => !current)}>
                    {detailsOpen ? 'Hide times and outcome' : 'Edit times/outcome'}
                  </button>
                  {detailsOpen && (
                    <div className="session-wrapup-details">
                      <label><span>Actual start</span><input type="datetime-local" lang="en-GB" value={actualStartAt} disabled={saving || invoiceConfirmed} onChange={(event) => setActualStartAt(event.target.value)} /></label>
                      <label><span>Actual end</span><input type="datetime-local" lang="en-GB" value={actualEndAt} disabled={saving || invoiceConfirmed} onChange={(event) => setActualEndAt(event.target.value)} /></label>
                      <label><span>Attendance</span><select value={attendanceOutcome} disabled={saving || invoiceConfirmed} onChange={(event) => setAttendanceOutcome(event.target.value)}>{attendanceOutcomes.map((outcome) => <option value={outcome} key={outcome}>{formatLabel(outcome)}</option>)}</select></label>
                      <label><span>Outcome</span><select value={sessionOutcome} disabled={saving || invoiceConfirmed} onChange={(event) => setSessionOutcome(event.target.value)}>{sessionOutcomes.map((outcome) => <option value={outcome} key={outcome}>{formatLabel(outcome)}</option>)}</select></label>
                    </div>
                  )}
                  <table className="session-wrapup-lines">
                    <thead>
                      <tr>
                        <th>Service</th>
                        <th>Procedure code</th>
                        <th>ICD-10 code</th>
                        <th>Qty</th>
                        <th>Price</th>
                        <th>Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {invoiceLines.map((line) => {
                        const edit = lineEdits.find((item) => item.id === line.id)
                        return (
                          <tr key={line.id}>
                            <td>{line.procedure_name}</td>
                            <td>{line.procedure_code || '—'}</td>
                            <td>
                              {!invoiceConfirmed && edit ? (
                                <input
                                  className="session-wrapup-icd10"
                                  aria-label={`ICD-10 codes for ${line.procedure_name}`}
                                  value={edit.icd10Code}
                                  disabled={saving}
                                  placeholder="Z50.1"
                                  onChange={(event) => setLineEdits((current) => current.map((item) => item.id === line.id ? { ...item, icd10Code: event.target.value } : item))}
                                />
                              ) : (line.icd10_code || '—')}
                            </td>
                            <td>
                              {invoiceEditable && edit ? (
                                <input className="session-wrapup-line" value={edit.quantity} disabled={saving} onChange={(event) => setLineEdits((current) => current.map((item) => item.id === line.id ? { ...item, quantity: event.target.value } : item))} />
                              ) : line.quantity}
                            </td>
                            <td>
                              {invoiceEditable && edit ? (
                                <input className="session-wrapup-line" value={edit.unitPrice} disabled={saving} onChange={(event) => setLineEdits((current) => current.map((item) => item.id === line.id ? { ...item, unitPrice: event.target.value } : item))} />
                              ) : formatMoney(line.unit_price)}
                            </td>
                            <td>{formatMoney(line.line_total)}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                  {!invoiceLines.length && <p>No invoice lines yet. Confirming will create the draft from the delivered services.</p>}
                  {!invoiceConfirmed && previousIcd10Codes.length > 0 && (
                    <div className="session-wrapup-icd10-reuse">
                      <span>Reuse a previous ICD-10 code</span>
                      <div>
                        {previousIcd10Codes.map((code) => (
                          <button
                            type="button"
                            key={code}
                            disabled={saving}
                            onClick={() => setLineEdits((current) => current.map((item, index) => index === 0 || !item.icd10Code ? { ...item, icd10Code: formatIcd10Codes([...parseIcd10Codes(item.icd10Code), code]) } : item))}
                          >
                            {code}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="session-wrapup-total"><span>Total</span><span>{formatMoney(invoiceTotal)}</span></div>
                  <p className="session-wrapup-destination">{destination}</p>
                  {billingIncomplete && !invoiceConfirmed && (
                    <div className="session-wrapup-billing">
                      <strong>Fix billing details</strong>
                      <p>Choose who is responsible for this invoice. The patient is used by default.</p>
                      <label>
                        <span>Responsible party</span>
                        <select
                          value={billingChoice}
                          disabled={saving}
                          onChange={(event) => {
                            const next = event.target.value
                            setBillingChoice(next)
                            if (next === 'patient') {
                              setBillingName(patientName)
                              setBillingEmail(patient?.email ?? '')
                              setBillingPhone(patient?.phone ?? '')
                              return
                            }
                            if (next === 'new') {
                              setBillingName('')
                              setBillingEmail('')
                              setBillingPhone('')
                              setBillingRelationship('guardian')
                              return
                            }
                            const contact = (preview?.billingContacts ?? contacts).find((item) => item.id === next)
                            setBillingName(contact?.full_name ?? '')
                            setBillingEmail(contact?.email ?? '')
                            setBillingPhone(contact?.phone ?? '')
                            setBillingRelationship(contact?.relationship_to_patient || 'guardian')
                          }}
                        >
                          <option value="patient">Patient · {patientName}</option>
                          {(preview?.billingContacts ?? contacts).map((contact) => (
                            <option value={contact.id} key={contact.id}>{contact.full_name}{contact.relationship_to_patient ? ` · ${contact.relationship_to_patient}` : ''}</option>
                          ))}
                          <option value="new">Add a guardian</option>
                        </select>
                      </label>
                      <div className="session-wrapup-fields">
                        <label><span>Name</span><input value={billingName} disabled={saving} onChange={(event) => setBillingName(event.target.value)} /></label>
                        <label><span>Email</span><input type="email" value={billingEmail} disabled={saving} onChange={(event) => setBillingEmail(event.target.value)} /></label>
                        <label><span>Cell</span><input value={billingPhone} disabled={saving} onChange={(event) => setBillingPhone(event.target.value)} /></label>
                        {billingChoice === 'new' && (
                          <label><span>Relationship</span><input value={billingRelationship} disabled={saving} onChange={(event) => setBillingRelationship(event.target.value)} /></label>
                        )}
                      </div>
                      <Button variant="secondary" disabled={saving} onClick={() => void saveBillingDetails()}>Save billing details</Button>
                    </div>
                  )}
                  {invoiceConfirmed && <p className="session-wrapup-required">{issuedSummary || 'Invoice issued.'}</p>}
                </>
              )}

              {step === 'note' && (
                <>
                  <p className="session-wrapup-kicker">{WRAP_UP_STEP_LABELS.note}</p>
                  <h3>Add a process note?</h3>
                  <p>Internal, never shared with the patient. You can skip this step.</p>
                  <RichTextComposer
                    value={processNote}
                    onChange={setProcessNote}
                    disabled={saving || processNoteLocked || !canWriteProcessNote}
                    placeholder="What happened in the session, and what should the next session pick up?"
                    ariaLabel="Process note"
                    minHeight={200}
                  />
                </>
              )}

              {step === 'feedback' && (
                <>
                  <p className="session-wrapup-kicker">{WRAP_UP_STEP_LABELS.feedback}</p>
                  <h3>Send feedback?</h3>
                  <p>Optional. Add recipients, preview the email, then send. You can also skip this step.</p>
                  {(previewMode || patient) && (
                    <FeedbackCommunicationComposer
                      tenantId={activeTenant?.id ?? null}
                      patient={patient ?? {
                        id: 'pat-preview',
                        email: preview?.recipientEmail ?? null,
                        patient_type: 'child',
                        first_name: preview?.patientName?.split(' ')[0] || 'Patient',
                        preferred_name: preview?.patientName?.split(' ')[0] || 'Patient',
                      }}
                      contacts={previewMode ? [{
                        id: 'party-preview',
                        email: 'jordan.nguyen@example.test',
                        full_name: 'Jordan Nguyen',
                        is_primary: true,
                        is_billing_contact: true,
                        relationship_to_patient: 'parent',
                      }] : contacts}
                      practiceName={practiceName}
                      sessionId={session?.id ?? 'ses-preview'}
                      bookingId={booking?.id ?? session?.booking_id ?? 'book-preview'}
                      canCreate={canCreateFeedback}
                      previewMode={previewMode}
                      embedded
                      hideCancel
                      onDraftChange={setFeedbackDirty}
                      onSent={handleFeedbackSent}
                    />
                  )}
                </>
              )}

              {step === 'todos' && (
                <>
                  <p className="session-wrapup-kicker">{WRAP_UP_STEP_LABELS.todos}</p>
                  <h3>Add a to-do?</h3>
                  <p>Optional. These go on My To Do’s and stay linked to this patient.</p>
                  <div className="session-wrapup-todo-row">
                    <input
                      value={todoTitle}
                      disabled={saving}
                      placeholder="Follow up with this patient"
                      aria-label="New personal to-do"
                      onChange={(event) => setTodoTitle(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault()
                          addTodo()
                        }
                      }}
                    />
                    <input type="date" value={todoDueDate} disabled={saving} aria-label="Optional to-do due date" onChange={(event) => setTodoDueDate(event.target.value)} />
                    <Button variant="secondary" disabled={saving || !todoTitle.trim()} onClick={addTodo}>Add</Button>
                  </div>
                  {todos.length > 0 && (
                    <ul className="session-wrapup-todo-list">
                      {todos.map((todo) => (
                        <li key={todo.id}>
                          <span>{todo.title}{todo.dueDate ? ` · ${todo.dueDate}` : ''}</span>
                          <button type="button" disabled={saving} onClick={() => setTodos((current) => current.filter((item) => item.id !== todo.id))}>Remove</button>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}

              {step === 'summary' && (
                <>
                  <p className="session-wrapup-kicker">Done</p>
                  <h3>Session wrapped up</h3>
                  <ul className="session-wrapup-summary">
                    <li><span>Session</span><strong>{sessionCompleted ? 'Completed' : 'Not completed'}</strong></li>
                    <li><span>Invoice</span><strong>{invoiceConfirmed ? (issuedSummary || 'Issued') : 'Not confirmed'}</strong></li>
                    <li><span>Process note</span><strong>{noteResult === 'saved' ? 'Saved' : 'Skipped'}</strong></li>
                    <li><span>Email</span><strong>{emailResult === 'sent' ? 'Sent' : emailResult === 'saved' ? 'Saved, not emailed' : 'Skipped'}</strong></li>
                    <li><span>To-dos</span><strong>{savedTodoCount}</strong></li>
                  </ul>
                </>
              )}

              {error && <p className="session-wrapup-error" role="alert">{error}</p>}
            </div>
          )}
        </div>

        {!closeConfirmOpen && (
          <footer className="session-wrapup-footer">
            <div>
              {step === 'note' && <Button variant="secondary" disabled={saving || loading} onClick={() => void skipProcessNote()}>Skip</Button>}
              {step === 'feedback' && <Button variant="secondary" disabled={saving || loading} onClick={() => { setEmailResult('skipped'); setStep('todos') }}>Skip</Button>}
              {step === 'todos' && <Button variant="secondary" disabled={saving || loading} onClick={() => void finishTodos(true)}>Skip</Button>}
              {step === 'summary' && hasNextSession && onNextSession && (
                <Button variant="secondary" disabled={saving} onClick={onNextSession}>Next session</Button>
              )}
            </div>
            {step !== 'feedback' && (
              <Button disabled={saving || loading} onClick={goPrimary}>
                {primaryLabel}
              </Button>
            )}
          </footer>
        )}
      </section>
    </div>,
    document.body,
  )
}
