import { useEffect, useMemo, useState } from 'react'
import { AccessibleModal } from '../AccessibleModal'
import { RichTextComposer } from '../RichTextComposer'
import { Button, StatusBadge } from '../ui'
import { LoadingState } from '../UiState'
import { useAuth } from '../../auth/AuthContext'
import { useAuthorization } from '../../auth/permissions'
import type { Database } from '../../lib/database.types'
import {
  confirmableInvoiceStatuses,
  getFriendlyInvoiceError,
  getInvoiceDraftForm,
  getInvoiceLineDraft,
  issuedInvoicePaymentStatuses,
  validateInvoiceReadyToConfirm,
  type InvoiceConfirmDetail,
} from '../../lib/invoiceConfirm'
import { formatLabel, formatMoney } from '../../lib/overview'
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
type InvoiceRow = Database['public']['Tables']['invoices']['Row']

type TodoTaskModalProps = {
  item: OverviewTodoItem
  onClose: () => void
  onFinished: (item: OverviewTodoItem) => void
  previewNoteBody?: string
  previewInvoice?: boolean
}

export function TodoTaskModal({ item, onClose, onFinished, previewNoteBody, previewInvoice }: TodoTaskModalProps) {
  if (item.kind === 'process_note') {
    return <ProcessNoteTodoModal item={item} onClose={onClose} onFinished={onFinished} previewNoteBody={previewNoteBody} />
  }
  return <InvoiceTodoModal item={item} onClose={onClose} onFinished={onFinished} previewInvoice={previewInvoice} />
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

const previewInvoiceDetail: InvoiceConfirmDetail = {
  invoice: {
    id: 'inv-preview',
    tenant_id: 'tenant-preview',
    patient_id: 'pat-preview',
    session_id: 'ses-preview',
    invoice_status: 'ready_to_confirm',
    invoice_number: null,
    draft_reference: 'DR-1042',
    invoice_date: '2026-12-18',
    due_date: '2026-12-25',
    payment_terms_days: 7,
    currency_code: 'ZAR',
    total_amount: 980,
    balance_due: 980,
    subtotal_amount: 980,
    tax_total: 0,
    amount_paid: 0,
    reconciliation_required: false,
    reconciliation_reason: null,
    review_required_reason: null,
    issued_at: null,
    updated_at: '2026-12-18T10:00:00.000Z',
    metadata: {},
    manual_edit_reason: null,
  } as InvoiceConfirmDetail['invoice'],
  lines: [
    {
      id: 'line-preview',
      procedure_name: 'Follow-up session',
      procedure_code: 'FU-01',
      quantity: 1,
      unit_price: 980,
      line_total: 980,
      currency_code: 'ZAR',
      service_date: '2026-12-18',
      icd10_code: null,
      description: null,
      discount_amount: 0,
      adjustment_amount: 0,
      tax_rate: 0,
      line_order: 1,
      change_reason: 'Saved invoice line',
    } as InvoiceConfirmDetail['lines'][number],
  ],
  partySnapshot: {
    patient_full_name: 'Ami Cole',
    responsible_party_name: 'Jordan Cole',
    billing_email: 'jordan.cole@example.test',
    billing_phone: null,
    billing_address: { display: '12 Sample Street' },
    relationship_to_patient: 'parent',
    organisation_name: null,
  } as unknown as InvoiceConfirmDetail['partySnapshot'],
  issuerSnapshot: {
    practice_trading_name: 'Harbour Allied Health',
    practice_legal_name: 'Harbour Allied Health',
    practice_email: 'accounts@harbour.example.test',
    practice_phone: '021 000 0000',
    therapist_name: 'Dr Sam Patel',
    therapist_practice_number: 'PS000000',
    payment_instructions: 'Pay by EFT',
    invoice_footer: null,
    bank_name: 'Sample Bank',
    bank_account_number: '123456789',
  } as unknown as InvoiceConfirmDetail['issuerSnapshot'],
}

function InvoiceTodoModal({ item, onClose, onFinished, previewInvoice }: TodoTaskModalProps) {
  const { activeTenant } = useAuth()
  const authorization = useAuthorization()
  const canManageFinance = previewInvoice || authorization.hasPermission('tenant.finance.manage')
  const [loading, setLoading] = useState(!previewInvoice)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [detail, setDetail] = useState<InvoiceConfirmDetail | null>(previewInvoice ? previewInvoiceDetail : null)
  const [invoiceId, setInvoiceId] = useState(item.invoiceId ?? '')
  const [patientName, setPatientName] = useState(item.patientName)

  const loadInvoiceDetail = async (nextInvoiceId: string) => {
    if (!supabase || !activeTenant?.id) throw new Error('Finance records are unavailable.')
    const tenantId = activeTenant.id
    const [invoiceResult, lineResult, partyResult, issuerResult] = await Promise.all([
      supabase.from('invoices').select('*').eq('id', nextInvoiceId).eq('tenant_id', tenantId).is('deleted_at', null).single(),
      supabase.from('invoice_lines').select('*').eq('invoice_id', nextInvoiceId).eq('tenant_id', tenantId).is('deleted_at', null).order('line_order'),
      supabase.from('invoice_party_snapshots').select('*').eq('invoice_id', nextInvoiceId).eq('tenant_id', tenantId).is('deleted_at', null).maybeSingle(),
      supabase.from('invoice_issuer_snapshots').select('*').eq('invoice_id', nextInvoiceId).eq('tenant_id', tenantId).is('deleted_at', null).maybeSingle(),
    ])
    if (invoiceResult.error) throw invoiceResult.error
    if (lineResult.error) throw lineResult.error
    if (partyResult.error) throw partyResult.error
    if (issuerResult.error) throw issuerResult.error
    const nextDetail: InvoiceConfirmDetail = {
      invoice: invoiceResult.data as InvoiceRow,
      lines: lineResult.data ?? [],
      partySnapshot: partyResult.data ?? null,
      issuerSnapshot: issuerResult.data ?? null,
    }
    setDetail(nextDetail)
    setInvoiceId(nextInvoiceId)
    setPatientName(item.patientName)
    return nextDetail
  }

  useEffect(() => {
    if (previewInvoice) {
      setDetail(previewInvoiceDetail)
      setLoading(false)
      return
    }
    let cancelled = false
    const load = async () => {
      setLoading(true)
      setError('')
      try {
        if (item.invoiceId) {
          await loadInvoiceDetail(item.invoiceId)
        } else if (item.sessionId && supabase && activeTenant?.id) {
          const existing = await supabase
            .from('invoices')
            .select('id, invoice_status')
            .eq('tenant_id', activeTenant.id)
            .eq('session_id', item.sessionId)
            .is('deleted_at', null)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle()
          if (existing.error) throw existing.error
          if (existing.data?.id && !['cancelled', 'voided'].includes(existing.data.invoice_status)) {
            await loadInvoiceDetail(existing.data.id)
          }
        }
      } catch (loadError) {
        if (!cancelled) setError(getFriendlyInvoiceError(loadError, 'The invoice could not be loaded.'))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [activeTenant?.id, item.invoiceId, item.sessionId, previewInvoice])

  const form = useMemo(() => getInvoiceDraftForm(detail), [detail])
  const lineDrafts = useMemo(
    () => (detail?.lines ?? []).map((line, index) => {
      const draft = getInvoiceLineDraft(line, index + 1)
      return { ...draft, change_reason: draft.change_reason.trim() || 'Saved invoice line' }
    }),
    [detail],
  )
  const confirmationBlocker = detail ? validateInvoiceReadyToConfirm(detail, form, lineDrafts) : ''
  const invoice = detail?.invoice ?? null
  const canConfirm = Boolean(invoice && confirmableInvoiceStatuses.includes(invoice.invoice_status))
  const canIssue = Boolean(invoice && invoice.invoice_status === 'confirmed' && !invoice.issued_at)
  const alreadyIssued = Boolean(invoice?.issued_at || (invoice && issuedInvoicePaymentStatuses.includes(invoice.invoice_status)))

  const createDraft = async () => {
    if (!supabase || !item.sessionId || saving) return
    setSaving(true)
    setError('')
    try {
      const draftResult = await supabase.rpc('create_draft_invoice_from_session', { target_session_id: item.sessionId })
      if (draftResult.error) throw draftResult.error
      const draftRow = draftResult.data?.[0]
      if (!draftRow?.invoice_id) throw new Error('The invoice could not be created from the delivered services.')
      await loadInvoiceDetail(draftRow.invoice_id)
    } catch (createError) {
      setError(getFriendlyInvoiceError(createError, 'The draft invoice could not be created.'))
    } finally {
      setSaving(false)
    }
  }

  const markReady = async () => {
    if (!supabase || !invoice || saving) return
    setSaving(true)
    setError('')
    try {
      const result = await supabase.rpc('resolve_invoice_review', { p_invoice_id: invoice.id })
      if (result.error) throw result.error
      const row = result.data?.[0]
      if (!row?.invoice_id || row.invoice_status !== 'ready_to_confirm') {
        throw new Error(row?.review_required_reason || 'The invoice is still waiting for billing or banking details.')
      }
      await loadInvoiceDetail(row.invoice_id)
    } catch (reviewError) {
      setError(getFriendlyInvoiceError(reviewError, 'Invoice review could not be completed.'))
    } finally {
      setSaving(false)
    }
  }

  const confirmInvoice = async () => {
    if (!supabase || !invoice || saving) return
    const validationMessage = validateInvoiceReadyToConfirm(detail, form, lineDrafts)
    if (validationMessage) {
      setError(validationMessage)
      return
    }
    setSaving(true)
    setError('')
    try {
      const freshResult = await supabase.from('invoices').select('*').eq('id', invoice.id).eq('tenant_id', invoice.tenant_id).single()
      if (freshResult.error) throw freshResult.error
      const freshInvoice = freshResult.data as InvoiceRow
      if (freshInvoice.updated_at !== invoice.updated_at || freshInvoice.invoice_status !== invoice.invoice_status) {
        await loadInvoiceDetail(invoice.id)
        throw new Error('This invoice changed before confirmation. The latest invoice has been loaded; please review and confirm again.')
      }
      if (!confirmableInvoiceStatuses.includes(freshInvoice.invoice_status)) throw new Error('Only draft or ready-to-confirm invoices can be confirmed.')
      if (freshInvoice.reconciliation_required) throw new Error('Invoice requires reconciliation before confirmation.')
      const result = await supabase.rpc('confirm_invoice', { target_invoice_id: invoice.id })
      if (result.error) throw result.error
      const row = result.data?.[0]
      if (!row?.invoice_id) throw new Error('Invoice confirmation did not return an invoice.')
      const confirmed = await loadInvoiceDetail(row.invoice_id)
      if (!confirmed.invoice.invoice_number || confirmed.invoice.invoice_status !== 'confirmed') {
        throw new Error('The invoice confirmation response was received, but the invoice is not confirmed yet. Please refresh and review the invoice status.')
      }
    } catch (confirmError) {
      setError(getFriendlyInvoiceError(confirmError, 'Invoice could not be confirmed.'))
    } finally {
      setSaving(false)
    }
  }

  const issueInvoice = async () => {
    if (!supabase || !invoice || saving) return
    setSaving(true)
    setError('')
    try {
      if (invoice.invoice_status !== 'confirmed') throw new Error('Only confirmed invoices can be issued.')
      if (invoice.reconciliation_required) throw new Error('Resolve invoice reconciliation before issuing this invoice.')
      const result = await supabase.rpc('issue_invoice', { target_invoice_id: invoice.id })
      if (result.error) throw result.error
      const row = result.data?.[0]
      if (!row?.invoice_id) throw new Error('Invoice issuing did not return an invoice.')
      const issued = await loadInvoiceDetail(row.invoice_id)
      if (!issued.invoice.issued_at || !issuedInvoicePaymentStatuses.includes(issued.invoice.invoice_status)) {
        throw new Error('The invoice was not returned in an issued payment state. Please refresh and review before continuing.')
      }
      onFinished(item)
    } catch (issueError) {
      setError(getFriendlyInvoiceError(issueError, 'Invoice could not be issued.'))
    } finally {
      setSaving(false)
    }
  }

  const eyebrow = item.kind === 'session_bill' ? 'Bill session' : item.kind === 'invoice_issue' ? 'Issue invoice' : 'Confirm invoice'

  return (
    <AccessibleModal title={patientName} eyebrow={eyebrow} onClose={onClose} closeDisabled={saving}>
      {loading ? <LoadingState title="Loading invoice" description="Preparing the existing invoice confirm flow." /> : (
        <>
          <p className="overview-todo-modal-copy">Review this invoice here. Closing without finishing leaves this item on the list.</p>
          {error && <p className="overview-todo-error" role="alert">{error}</p>}
          {!invoice && item.kind === 'session_bill' && (
            <div className="overview-todo-invoice-empty">
              <p>This completed session is not invoiced yet. Create the draft invoice from the delivered services, then confirm and issue it.</p>
              <Button disabled={saving || !canManageFinance} onClick={() => void createDraft()}>{saving ? 'Creating' : 'Create draft invoice'}</Button>
            </div>
          )}
          {invoice && (
            <>
              <div className="invoice-confirm-summary">
                <div><span>Invoice</span><strong>{invoice.invoice_number ?? invoice.draft_reference}</strong></div>
                <div><span>Recipient</span><strong>{form.responsible_party_name || form.patient_full_name || item.patientName}</strong></div>
                <div><span>Total</span><strong>{formatMoney(invoice.total_amount, invoice.currency_code)}</strong></div>
                <div><span>Due date</span><strong>{form.due_date || 'Not set'}</strong></div>
                <div><span>Status</span><strong>{formatLabel(invoice.invoice_status)}</strong></div>
                <div><span>Lines</span><strong>{detail?.lines.length ?? 0}</strong></div>
              </div>
              {detail?.lines.length ? (
                <ul className="overview-todo-invoice-lines">
                  {detail.lines.map((line) => (
                    <li key={line.id}>
                      <span>{line.procedure_name}</span>
                      <strong>{formatMoney(line.line_total, line.currency_code)}</strong>
                    </li>
                  ))}
                </ul>
              ) : null}
              {invoice.invoice_status === 'review_required' && (
                <div className="finance-warning-box">
                  <strong>Review required</strong>
                  <span>{invoice.review_required_reason ?? 'Billing or banking details still need review before this invoice can be confirmed.'}</span>
                </div>
              )}
              {confirmationBlocker && canConfirm && (
                <div className="finance-warning-box">
                  <strong>Not ready yet</strong>
                  <span>{confirmationBlocker}</span>
                </div>
              )}
              {invoice.reconciliation_required && (
                <div className="finance-warning-box">
                  <strong>Reconciliation required</strong>
                  <span>{invoice.reconciliation_reason ?? 'Review the reopened session before confirming this invoice.'}</span>
                </div>
              )}
              {alreadyIssued && <StatusBadge tone="success">Issued</StatusBadge>}
            </>
          )}
          <div className="overview-todo-modal-actions">
            <Button variant="secondary" disabled={saving} onClick={onClose}>Close</Button>
            {invoice?.invoice_status === 'review_required' && (
              <Button variant="secondary" disabled={saving || !canManageFinance} onClick={() => void markReady()}>Mark ready to confirm</Button>
            )}
            {canConfirm && (
              <Button disabled={saving || Boolean(confirmationBlocker) || Boolean(invoice?.reconciliation_required) || !canManageFinance} onClick={() => void confirmInvoice()}>
                Confirm invoice
              </Button>
            )}
            {canIssue && (
              <Button disabled={saving || !canManageFinance} onClick={() => void issueInvoice()}>Issue invoice</Button>
            )}
          </div>
        </>
      )}
    </AccessibleModal>
  )
}
