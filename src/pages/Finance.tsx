import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { useAuthorization } from '../auth/permissions'
import { EmptyState, ErrorState, LoadingState } from '../components/UiState'
import { CloseIcon, FinanceIcon } from '../components/icons'
import { Button, Card, ModalCloseButton, SearchBar, StatusBadge } from '../components/ui'
import type { Database, Json } from '../lib/database.types'
import { getMonthlyFinanceFlagsByPatient } from '../lib/financeFlags'
import { buildFinancialPdfFile } from '../lib/financePdf'
import { createSignedDocumentUrl, uploadDocumentFile } from '../lib/storageDocuments'
import { supabase } from '../lib/supabase'

type InvoiceRow = Database['public']['Tables']['invoices']['Row']
type InvoiceUpdate = Database['public']['Tables']['invoices']['Update']
type InvoiceLineRow = Database['public']['Tables']['invoice_lines']['Row']
type InvoiceLineInsert = Database['public']['Tables']['invoice_lines']['Insert']
type InvoiceLineUpdate = Database['public']['Tables']['invoice_lines']['Update']
type InvoicePartySnapshotRow = Database['public']['Tables']['invoice_party_snapshots']['Row']
type InvoicePartySnapshotUpdate = Database['public']['Tables']['invoice_party_snapshots']['Update']
type InvoiceIssuerSnapshotRow = Database['public']['Tables']['invoice_issuer_snapshots']['Row']
type InvoiceIssuerSnapshotUpdate = Database['public']['Tables']['invoice_issuer_snapshots']['Update']
type InvoiceStatusHistoryRow = Database['public']['Tables']['invoice_status_history']['Row']
type InvoiceStatusHistoryInsert = Database['public']['Tables']['invoice_status_history']['Insert']
type InvoiceWorkflowEventRow = Database['public']['Tables']['invoice_workflow_events']['Row']
type InvoiceWorkflowEventInsert = Database['public']['Tables']['invoice_workflow_events']['Insert']
type PatientRow = Database['public']['Tables']['patients']['Row']
type ResponsiblePartyRow = Database['public']['Tables']['responsible_parties']['Row']
type PatientMedicalInformationRow = Database['public']['Tables']['patient_medical_information']['Row']
type SessionRow = Database['public']['Tables']['sessions']['Row']
type SessionProcedureRow = Database['public']['Tables']['session_procedures']['Row']
type SessionWorkflowEventRow = Database['public']['Tables']['session_workflow_events']['Row']
type TherapistRow = Database['public']['Tables']['therapist_profiles']['Row']
type LocationRow = Database['public']['Tables']['practice_locations']['Row']
type FinancialAccountRow = Database['public']['Tables']['financial_accounts']['Row']
type PaymentRow = Database['public']['Tables']['payments']['Row']
type PaymentAllocationRow = Database['public']['Tables']['payment_allocations']['Row']
type AccountCreditRow = Database['public']['Tables']['account_credits']['Row']
type ReceiptRow = Database['public']['Tables']['receipts']['Row']
type PaymentStatusHistoryRow = Database['public']['Tables']['payment_status_history']['Row']
type PaymentWorkflowEventRow = Database['public']['Tables']['payment_workflow_events']['Row']
type PatientHistoryEventRow = Database['public']['Tables']['patient_history_events']['Row']
type DocumentFileRow = Database['public']['Tables']['document_files']['Row']

type FinanceSection = 'invoices' | 'payments' | 'accounts' | 'receipts'
type InvoiceDateFilter = 'all' | 'last_week' | 'last_month' | 'custom'
type InvoicePaymentFilter = 'all' | 'outstanding' | 'paid' | 'late'
type InvoicePaymentNotice = Exclude<InvoicePaymentFilter, 'all'>
type PatientAccountView = 'invoices' | 'flags' | 'history' | 'patient_details'

type PatientAccountHistoryItem = {
  id: string
  occurredAt: string
  title: string
  detail: string
  invoiceId?: string
  isPaid?: boolean
}

type DraftQueueItem = {
  session: SessionRow
  patient: PatientRow | null
  responsibleParty: ResponsiblePartyRow | null
  therapist: TherapistRow | null
  location: LocationRow | null
  procedures: SessionProcedureRow[]
  requestEvent: SessionWorkflowEventRow | null
  total: number
}

type InvoiceDetail = {
  invoice: InvoiceRow
  lines: InvoiceLineRow[]
  partySnapshot: InvoicePartySnapshotRow | null
  issuerSnapshot: InvoiceIssuerSnapshotRow | null
  statusHistory: InvoiceStatusHistoryRow[]
  workflowEvents: InvoiceWorkflowEventRow[]
}

type InvoiceDraftForm = {
  due_date: string
  payment_terms_days: string
  invoice_notes: string
  manual_edit_reason: string
  patient_full_name: string
  responsible_party_name: string
  relationship_to_patient: string
  billing_email: string
  billing_phone: string
  billing_address: string
  organisation_name: string
  practice_name: string
  practice_email: string
  practice_phone: string
  therapist_name: string
  therapist_practice_number: string
  payment_instructions: string
  invoice_footer: string
}

type LineDraft = {
  id?: string
  procedure_name: string
  procedure_code: string
  description: string
  service_date: string
  icd10_code: string
  quantity: string
  unit_price: string
  discount_amount: string
  adjustment_amount: string
  tax_rate: string
  line_order: string
  change_reason: string
  deleted_at?: string | null
}

type AllocationDraft = {
  invoice_id: string
  amount: string
}

type PaymentForm = {
  financial_account_id: string
  patient_id: string
  responsible_party_id: string
  primary_invoice_id: string
  payer_name: string
  payment_date: string
  amount: string
  currency_code: string
  payment_method: string
  payment_reference: string
  external_transaction_reference: string
  notes: string
  allocations: AllocationDraft[]
}

const editableStatuses = ['draft', 'review_required', 'ready_to_confirm']
const confirmableStatuses = ['draft', 'ready_to_confirm']
const voidableStatuses = ['draft', 'review_required', 'ready_to_confirm', 'confirmed', 'issued', 'awaiting_payment', 'partially_paid', 'overdue']
const immutableStatuses = ['confirmed', 'issued', 'awaiting_payment', 'partially_paid', 'paid', 'overdue', 'cancelled', 'voided', 'written_off']
const officialInvoiceStatuses = ['confirmed', 'issued', 'awaiting_payment', 'partially_paid', 'paid', 'overdue', 'written_off']
const listedInvoiceStatuses = [...officialInvoiceStatuses, 'draft', 'review_required', 'ready_to_confirm']
const paymentStatusOptions = ['all', 'recorded', 'unallocated', 'partially_allocated', 'allocated', 'reversed']
const paymentMethodOptions = ['cash', 'eft', 'card', 'online', 'medical_aid', 'account_credit', 'other']
const shareableInvoiceStatuses = ['confirmed', 'issued', 'awaiting_payment', 'partially_paid', 'paid', 'overdue']
const payableInvoiceStatuses = ['awaiting_payment', 'partially_paid', 'overdue']
const paymentReferenceRequiredMethods = ['eft', 'card', 'online', 'medical_aid']
const showInvoiceTechnicalDetails = false
function formatLabel(value: string | null | undefined) {
  if (!value) return 'Not set'
  return value.replaceAll('_', ' ')
}

function formatDate(value: string | null | undefined) {
  if (!value) return 'Not set'
  return new Date(value).toLocaleDateString([], { year: 'numeric', month: 'short', day: '2-digit' })
}

function formatDateTime(value: string | null | undefined) {
  if (!value) return 'Not set'
  return new Date(value).toLocaleString([], { year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' })
}

function formatMoney(value: number | null | undefined, currency = 'ZAR') {
  return new Intl.NumberFormat('en-ZA', { style: 'currency', currency }).format(Number(value ?? 0))
}

function formatPatientName(patient: PatientRow | null | undefined) {
  if (!patient) return 'Unknown patient'
  return `${patient.first_name} ${patient.last_name}`.trim()
}

function getWhatsAppUrl(phone: string) {
  return `https://wa.me/${phone.replace(/\D/g, '')}`
}

type PatientFilterComboboxProps = {
  patients: PatientRow[]
  selectedPatientId: string
  ariaLabel: string
  onSelect: (patientId: string) => void
}

function PatientFilterCombobox({ patients, selectedPatientId, ariaLabel, onSelect }: PatientFilterComboboxProps) {
  const listId = useId()
  const selectedPatient = patients.find((patient) => patient.id === selectedPatientId)
  const [search, setSearch] = useState(() => selectedPatient ? formatPatientName(selectedPatient) : '')
  const [open, setOpen] = useState(false)
  const [activeOptionIndex, setActiveOptionIndex] = useState(0)
  const filteredPatients = useMemo(() => {
    const query = search.trim().toLowerCase()
    const sortedPatients = patients.slice().sort((a, b) => formatPatientName(a).localeCompare(formatPatientName(b)))
    if (!query) return sortedPatients
    return sortedPatients.filter((patient) => [
      patient.first_name,
      patient.last_name,
      patient.preferred_name,
      patient.patient_number,
      patient.email,
      patient.phone,
    ].some((value) => value?.toLowerCase().includes(query)))
  }, [patients, search])
  const optionCount = filteredPatients.length + 1

  useEffect(() => {
    setSearch(selectedPatient ? formatPatientName(selectedPatient) : '')
  }, [selectedPatient])

  const choosePatient = (patient: PatientRow) => {
    onSelect(patient.id)
    setSearch(formatPatientName(patient))
    setOpen(false)
    setActiveOptionIndex(0)
  }

  const chooseAllPatients = () => {
    onSelect('all')
    setSearch('')
    setOpen(false)
    setActiveOptionIndex(0)
  }

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setOpen(true)
      setActiveOptionIndex((current) => (current + 1) % optionCount)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setOpen(true)
      setActiveOptionIndex((current) => (current - 1 + optionCount) % optionCount)
    } else if (event.key === 'Enter' && open) {
      event.preventDefault()
      if (activeOptionIndex === 0) chooseAllPatients()
      else {
        const patient = filteredPatients[activeOptionIndex - 1]
        if (patient) choosePatient(patient)
      }
    } else if (event.key === 'Escape') {
      setOpen(false)
    }
  }

  return (
    <label
      className="finance-patient-filter"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }}
    >
      <span>Patient</span>
      <div className="booking-patient-combobox">
        <div className="booking-patient-combobox-input">
          <input
            type="search"
            role="combobox"
            aria-label={ariaLabel}
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={open ? `${listId}-option-${activeOptionIndex}` : undefined}
            value={search}
            placeholder="All patients"
            onFocus={() => { setOpen(true); setActiveOptionIndex(0) }}
            onClick={() => setOpen(true)}
            onKeyDown={handleKeyDown}
            onChange={(event) => {
              setSearch(event.target.value)
              setOpen(true)
              setActiveOptionIndex(0)
              if (selectedPatientId !== 'all') onSelect('all')
            }}
          />
          {search && (
            <button
              type="button"
              aria-label="Clear patient filter"
              title="Clear patient filter"
              onClick={chooseAllPatients}
            ><CloseIcon size={14} /></button>
          )}
        </div>
        {open && (
          <div id={listId} className="booking-patient-options" role="listbox" aria-label="Patients">
            <button
              id={`${listId}-option-0`}
              className={activeOptionIndex === 0 ? 'active' : ''}
              type="button"
              role="option"
              aria-selected={selectedPatientId === 'all'}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActiveOptionIndex(0)}
              onClick={chooseAllPatients}
            >
              <strong>All patients</strong>
            </button>
            {filteredPatients.map((patient, index) => (
              <button
                id={`${listId}-option-${index + 1}`}
                className={activeOptionIndex === index + 1 ? 'active' : ''}
                type="button"
                role="option"
                aria-selected={selectedPatientId === patient.id}
                key={patient.id}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActiveOptionIndex(index + 1)}
                onClick={() => choosePatient(patient)}
              >
                <strong>{formatPatientName(patient)}</strong>
                <span>{patient.patient_number || 'No patient number'}</span>
                {(patient.email || patient.phone) && <small>{patient.email || patient.phone}</small>}
              </button>
            ))}
            {filteredPatients.length === 0 && <p>No matching patients found.</p>}
          </div>
        )}
      </div>
    </label>
  )
}

function getStatusTone(status: string): 'neutral' | 'success' | 'warning' | 'danger' | 'info' {
  if (status === 'confirmed' || status === 'issued' || status === 'awaiting_payment' || status === 'allocated') return 'success'
  if (status === 'draft' || status === 'ready_to_confirm') return 'info'
  if (status === 'review_required' || status === 'overdue' || status === 'partially_paid' || status === 'partially_allocated' || status === 'unallocated') return 'warning'
  if (status === 'cancelled' || status === 'voided' || status === 'written_off' || status === 'reversed' || status === 'failed') return 'danger'
  if (status === 'paid' || status === 'recorded' || status === 'available') return 'success'
  return 'neutral'
}

function getEventLabel(eventType: string) {
  const labels: Record<string, string> = {
    draft_invoice_requested: 'Draft Invoice Requested',
    draft_invoice_created: 'Draft Invoice Created',
    draft_invoice_updated: 'Draft Updated',
    draft_invoice_review_required: 'Review Required',
    invoice_ready_to_confirm: 'Ready to Confirm',
    invoice_voided: 'Invoice Voided',
    invoice_number_allocated: 'Invoice Number Allocated',
    invoice_confirmed: 'Invoice Confirmed',
    invoice_reconciliation_required: 'Reconciliation Required',
    draft_invoice_cancelled: 'Draft Cancelled',
    patient_link_update_ready: 'Patient Link Update Ready',
    communication_ready: 'Communication Ready',
    pdf_generation_ready: 'PDF Generation Ready',
    invoice_issued: 'Invoice Issued',
    invoice_awaiting_payment: 'Awaiting Payment',
    invoice_partially_paid: 'Partially Paid',
    invoice_paid: 'Invoice Paid',
    invoice_overdue: 'Invoice Overdue',
    payment_recorded: 'Payment Recorded',
    payment_allocated: 'Payment Allocated',
    payment_partially_allocated: 'Partially Allocated',
    payment_unallocated: 'Unallocated Balance',
    payment_reversed: 'Payment Reversed',
    allocation_reversed: 'Allocation Reversed',
    receipt_created: 'Receipt Created',
    receipt_ready: 'Receipt Ready',
    account_credit_created: 'Account Credit Created',
  }
  return labels[eventType] ?? formatLabel(eventType)
}

function getFriendlyFinanceError(error: unknown, fallback: string) {
  const message = error instanceof Error
    ? error.message
    : (typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string'
      ? error.message
      : fallback)
  if (message.includes('Not allowed')) return 'Your current role is not allowed to perform this finance action.'
  if (message.includes('Session not found')) return 'This session could not be found or is no longer accessible.'
  if (message.includes('Session has no draft invoice request')) return 'This session is not ready for draft invoice creation yet.'
  if (message.includes('At least one billable')) return 'At least one billable delivered procedure is required before a draft invoice can be created.'
  if (message.includes('Responsible party')) return 'The invoice needs responsible-party billing details before it can be completed.'
  if (message.includes('Billing settings')) return 'Practice billing settings need review before this invoice can be completed.'
  if (message.includes('Banking details') || message.includes('Missing default bank account')) return 'Add an active default bank account before this invoice can be completed.'
  if (message.includes('Invoice still requires review')) return message.replace(/^.*Invoice still requires review:\s*/i, 'This invoice still needs review: ')
  if (message.includes('Reverse payments before voiding')) return 'Reverse all payments on this invoice before voiding it.'
  if (message.includes('cannot be voided')) return 'This invoice cannot be voided in its current status.'
  if (message.includes('Only review-required invoices')) return 'Only invoices waiting for review can be marked ready to confirm.'
  if (message.includes('requires at least one line')) return 'The invoice needs at least one line item before confirmation.'
  if (message.includes('requires a due date')) return 'Add a due date before confirming this invoice.'
  if (message.includes('requires reconciliation')) return 'This invoice needs reconciliation before it can be confirmed.'
  if (message.includes('Only confirmed invoices can be issued')) return 'Only confirmed invoices can be issued.'
  if (message.includes('Only confirmed, eligible')) return 'Only confirmed, eligible invoices can be issued.'
  if (message.includes('Payment amount must be greater than zero')) return 'Payment amount must be greater than zero.'
  if (message.includes('Payer name is required')) return 'Payer name is required.'
  if (message.includes('Valid payment currency')) return 'Use a valid three-letter payment currency.'
  if (message.includes('Allocation amount must be greater than zero')) return 'Allocation amount must be greater than zero.'
  if (message.includes('Invoice is not eligible')) return 'That invoice is not eligible for payment allocation.'
  if (message.includes('Payment and invoice currency must match')) return 'Payment and invoice currencies must match.'
  if (message.includes('Allocation exceeds available payment balance')) return 'Allocation exceeds the available payment balance.'
  if (message.includes('Allocation exceeds invoice balance')) return 'Allocation exceeds the current invoice balance.'
  if (message.includes('Reversed payments cannot be allocated')) return 'Reversed payments cannot receive allocations.'
  if (message.includes('Payment reversal reason is required')) return 'A payment reversal reason is required.'
  if (message.includes('external transaction reference has already been recorded')) return 'This external transaction reference has already been recorded.'
  if (message.includes('payments_unique_active_external_transaction_reference_idx')) return 'This external transaction reference has already been recorded for an active payment.'
  if (message.includes('duplicate key') || message.includes('23505')) return 'This action was already recorded. Refreshing will show the latest invoice state.'
  return message
}

function getMetadataText(metadata: Json, key: string) {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return ''
  const value = metadata[key]
  return typeof value === 'string' ? value : ''
}

function getMetadataValue(metadata: Json, key: string): Json {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return null
  return metadata[key] ?? null
}

function getMetadataId(metadata: Json, key: string) {
  return getMetadataText(metadata, key)
}

function getMetadataPositiveNumber(metadata: Json, key: string, fallback: number) {
  const value = getMetadataValue(metadata, key)
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : fallback
}

function getLatestDocument(documents: DocumentFileRow[], predicate: (document: DocumentFileRow) => boolean) {
  return documents
    .filter((document) => document.document_status === 'available' && predicate(document))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0] ?? null
}

function parseAddress(value: string): Json {
  const trimmed = value.trim()
  if (!trimmed) return {}
  return { display: trimmed }
}

function formatJsonAddress(value: Json) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ''
  const display = value.display
  if (typeof display === 'string') return display
  return Object.entries(value)
    .filter(([, entry]) => typeof entry === 'string' && entry.trim())
    .map(([, entry]) => entry)
    .join(', ')
}

function toNumber(value: string, fallback = 0) {
  const numberValue = Number(value)
  return Number.isFinite(numberValue) ? numberValue : fallback
}

function toMoneyNumber(value: string, fallback = 0) {
  return Math.round(toNumber(value, fallback) * 100) / 100
}

function getInvoiceDisplay(invoice: InvoiceRow) {
  return invoice.invoice_number ?? invoice.draft_reference
}

function getPaymentDisplay(payment: PaymentRow) {
  return payment.payment_reference || payment.external_transaction_reference || `Payment ${payment.id.slice(0, 8)}`
}

function getSafePdfFilename(value: string) {
  return `${value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'allidesk-document'}.pdf`
}

function getEmptyPaymentForm(invoice?: InvoiceRow | null, patient?: PatientRow | null, responsibleParty?: ResponsiblePartyRow | null): PaymentForm {
  const today = getLocalIsoDate()
  const balanceDue = Number(invoice?.balance_due ?? 0)
  return {
    financial_account_id: '',
    patient_id: invoice?.patient_id ?? patient?.id ?? '',
    responsible_party_id: invoice?.responsible_party_id ?? responsibleParty?.id ?? '',
    primary_invoice_id: invoice?.id ?? '',
    payer_name: responsibleParty?.full_name ?? (patient ? formatPatientName(patient) : ''),
    payment_date: today,
    amount: balanceDue > 0 ? String(balanceDue) : '',
    currency_code: invoice?.currency_code ?? 'ZAR',
    payment_method: 'eft',
    payment_reference: '',
    external_transaction_reference: '',
    notes: '',
    allocations: invoice ? [{ invoice_id: invoice.id, amount: balanceDue > 0 ? String(balanceDue) : '' }] : [],
  }
}

function getOverdueDays(invoice: InvoiceRow) {
  if (!invoice.due_date || Number(invoice.balance_due ?? 0) <= 0 || ['paid', 'voided', 'cancelled', 'written_off'].includes(invoice.invoice_status)) return 0
  const dueTime = new Date(`${invoice.due_date}T00:00:00`).getTime()
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return Math.max(0, Math.floor((today.getTime() - dueTime) / (24 * 60 * 60 * 1000)))
}

function getAllocationJson(allocations: AllocationDraft[]) {
  return allocations
    .map((allocation, index) => ({
      invoice_id: allocation.invoice_id,
      amount: toMoneyNumber(allocation.amount),
      allocation_order: index + 1,
    }))
    .filter((allocation) => allocation.invoice_id && allocation.amount > 0)
}

function isValidIsoDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day
}

function getLocalIsoDate(date = new Date()) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function getInvoicePaymentNotice(invoice: InvoiceRow): InvoicePaymentNotice | null {
  const balanceDue = Number(invoice.balance_due ?? 0)
  const isIssued = Boolean(invoice.issued_at) || ['issued', 'awaiting_payment', 'partially_paid', 'paid', 'overdue'].includes(invoice.invoice_status)
  if (!isIssued) return null
  if (invoice.payment_status === 'paid' || invoice.invoice_status === 'paid' || balanceDue <= 0) return 'paid'
  if (invoice.invoice_status === 'overdue' || (invoice.due_date && invoice.due_date < getLocalIsoDate())) return 'late'
  return 'outstanding'
}

function getActiveAllocationKey(paymentId: string, invoiceId: string) {
  return `${paymentId}:${invoiceId}`
}

function isDraftEditable(invoice: InvoiceRow | null, canManageFinance: boolean) {
  return Boolean(invoice && canManageFinance && editableStatuses.includes(invoice.invoice_status))
}

function getLinePreviewTotal(draft: LineDraft) {
  const quantity = toNumber(draft.quantity, 1)
  const unitPrice = toMoneyNumber(draft.unit_price)
  const discount = toMoneyNumber(draft.discount_amount)
  const adjustment = toMoneyNumber(draft.adjustment_amount)
  const taxRate = toNumber(draft.tax_rate)
  const taxable = quantity * unitPrice - discount + adjustment
  const tax = taxable * (taxRate / 100)
  return Math.max(0, Math.round((taxable + tax) * 100) / 100)
}

function OfficialInvoicePreview({ detail }: { detail: InvoiceDetail }) {
  const { invoice, lines, partySnapshot: party, issuerSnapshot: issuer } = detail
  const branding = issuer?.branding ?? {}
  const practiceName = issuer?.practice_trading_name
    || issuer?.practice_legal_name
    || getMetadataText(branding, 'patient_facing_display_name')
    || 'Practice'
  const logoUrl = getMetadataText(branding, 'logo_url')
  const primary = getMetadataText(branding, 'primary_colour') || '#2b217f'
  const locationSnapshot = getMetadataValue(issuer?.snapshot ?? {}, 'main_location')
  const locationAddress = formatJsonAddress(getMetadataValue(locationSnapshot, 'address'))
    || formatJsonAddress(issuer?.practice_address ?? {})
    || formatJsonAddress(issuer?.location_address ?? {})
  const recipientAddress = formatJsonAddress(party?.billing_address ?? {})
  const invoiceNumber = invoice.invoice_number ?? invoice.draft_reference

  return (
    <article className="practice-brand-template practice-brand-invoice-template is-expanded finance-official-invoice" aria-label={`Invoice ${invoiceNumber}`}>
      <div className="practice-brand-template-topline" style={{ background: primary }} />
      <section className="practice-brand-invoice-masthead">
        <header>
          <div className="practice-brand-preview-identity">
            {logoUrl ? <img src={logoUrl} alt="" /> : <span>{practiceName.slice(0, 1).toUpperCase()}</span>}
            <strong>{practiceName}</strong>
          </div>
          <div className="practice-brand-invoice-heading">
            <strong>INVOICE</strong>
            <span>{invoiceNumber}</span>
            <small>{formatDate(invoice.invoice_date)}</small>
          </div>
        </header>
        <div className="practice-brand-invoice-parties">
          <div>
            <span>Practice details</span>
            <strong>{practiceName}</strong>
            {issuer?.location_name && <small>{issuer.location_name}</small>}
            {locationAddress && <small>{locationAddress}</small>}
            {issuer?.practice_email && <small>{issuer.practice_email}</small>}
            {issuer?.practice_phone && <small>{issuer.practice_phone}</small>}
          </div>
          <div>
            <span>To</span>
            <strong>{party?.responsible_party_name || party?.patient_full_name || 'Billing party not captured'}</strong>
            {recipientAddress && <small>{recipientAddress}</small>}
            {party?.billing_email && <small>{party.billing_email}</small>}
            {party?.patient_full_name && party.responsible_party_name && <small>Patient: {party.patient_full_name}</small>}
          </div>
        </div>
        <div className="practice-brand-invoice-total" style={{ background: primary }}>
          <span>Total</span>
          <strong>{formatMoney(invoice.total_amount, invoice.currency_code)}</strong>
        </div>
      </section>
      <div className="practice-brand-invoice-table">
        <div className="practice-brand-invoice-table-head" style={{ color: primary }}>
          <span>Item description</span><span>Unit price</span><span>Qty</span><span>Total</span>
        </div>
        {lines.map((line) => (
          <div className="practice-brand-invoice-table-row" key={line.id}>
            <span>
              <strong>{line.procedure_name}</strong>
              <small>{[formatDate(line.service_date), line.procedure_code, line.icd10_code].filter(Boolean).join(' · ')}</small>
            </span>
            <span>{formatMoney(line.unit_price, line.currency_code)}</span>
            <span>{line.quantity}</span>
            <strong>{formatMoney(line.line_total, line.currency_code)}</strong>
          </div>
        ))}
      </div>
      <div className="practice-brand-invoice-summary">
        <div>
          <span>Payment details</span>
          <strong>{issuer?.bank_name ?? 'Banking details not configured'}</strong>
          {issuer?.bank_account_holder && <small>Account holder: {issuer.bank_account_holder}</small>}
          {issuer?.bank_account_number && <small>Account number: {issuer.bank_account_number}</small>}
          {issuer?.bank_branch_code && <small>Branch code: {issuer.bank_branch_code}</small>}
          <small>Reference: {invoiceNumber}</small>
        </div>
        <dl>
          <div><dt>Subtotal</dt><dd>{formatMoney(invoice.subtotal_amount, invoice.currency_code)}</dd></div>
          <div><dt>Tax</dt><dd>{formatMoney(invoice.tax_total, invoice.currency_code)}</dd></div>
          <div><dt>Paid</dt><dd>{formatMoney(invoice.amount_paid, invoice.currency_code)}</dd></div>
          <div><dt>Balance due</dt><dd>{formatMoney(invoice.balance_due, invoice.currency_code)}</dd></div>
        </dl>
      </div>
      <footer>
        <div className="practice-brand-invoice-terms">
          <strong>Terms &amp; notes</strong>
          <span>{issuer?.invoice_footer ?? issuer?.payment_instructions ?? `Payment is due ${formatDate(invoice.due_date)}.`}</span>
        </div>
        <div className="practice-brand-invoice-supported" aria-label="This practice is supported by AlliDesk.">
          <span>This practice is supported by</span><img src="/assets/Allidesk_Blue_Logo%20copy.png" alt="AlliDesk" /><span aria-hidden="true">.</span>
        </div>
      </footer>
    </article>
  )
}

function hasMeaningfulInvoiceChanges(detail: InvoiceDetail, form: InvoiceDraftForm) {
  const invoice = detail.invoice
  const party = detail.partySnapshot
  const issuer = detail.issuerSnapshot
  return invoice.due_date !== (form.due_date || null)
    || String(invoice.payment_terms_days) !== String(Math.max(0, Math.round(toNumber(form.payment_terms_days, invoice.payment_terms_days))))
    || getMetadataText(invoice.metadata, 'invoice_notes') !== form.invoice_notes.trim()
    || (invoice.manual_edit_reason ?? '') !== form.manual_edit_reason.trim()
    || (party?.patient_full_name ?? '') !== form.patient_full_name.trim()
    || (party?.responsible_party_name ?? '') !== (form.responsible_party_name.trim() || '')
    || (party?.relationship_to_patient ?? '') !== (form.relationship_to_patient.trim() || '')
    || (party?.billing_email ?? '') !== (form.billing_email.trim() || '')
    || (party?.billing_phone ?? '') !== (form.billing_phone.trim() || '')
    || formatJsonAddress(party?.billing_address ?? {}) !== form.billing_address.trim()
    || (party?.organisation_name ?? '') !== (form.organisation_name.trim() || '')
    || (issuer?.practice_trading_name || issuer?.practice_legal_name || '') !== form.practice_name.trim()
    || (issuer?.practice_email ?? '') !== (form.practice_email.trim() || '')
    || (issuer?.practice_phone ?? '') !== (form.practice_phone.trim() || '')
    || (issuer?.therapist_name ?? '') !== (form.therapist_name.trim() || '')
    || (issuer?.therapist_practice_number ?? '') !== (form.therapist_practice_number.trim() || '')
    || (issuer?.payment_instructions ?? '') !== (form.payment_instructions.trim() || '')
    || (issuer?.invoice_footer ?? '') !== (form.invoice_footer.trim() || '')
}

function getDraftContextWarnings(item: DraftQueueItem) {
  const warnings: string[] = []
  if (!item.patient) warnings.push('Missing patient')
  if (!item.responsibleParty) warnings.push('Responsible party review')
  if (!item.therapist) warnings.push('Missing therapist')
  if (!item.location) warnings.push('Location review')
  if (!item.procedures.length) warnings.push('No billable procedures')
  if (!item.requestEvent) warnings.push('Missing draft request event')
  if (item.session.draft_invoice_request_status === 'failed') warnings.push('Previous creation failed')
  if (item.session.draft_invoice_request_status === 'stale_after_reopen') warnings.push('Session was reopened')
  return warnings
}

function validateLineDraft(draft: LineDraft) {
  if (!draft.procedure_name.trim()) return 'Procedure name is required.'
  const quantity = toNumber(draft.quantity)
  const unitPrice = toMoneyNumber(draft.unit_price)
  const discount = toMoneyNumber(draft.discount_amount)
  const adjustment = toMoneyNumber(draft.adjustment_amount)
  const taxRate = toNumber(draft.tax_rate)
  const order = Math.round(toNumber(draft.line_order))
  if (quantity <= 0) return 'Quantity must be greater than zero.'
  if (unitPrice < 0) return 'Unit price cannot be negative.'
  if (discount < 0) return 'Discount cannot be negative.'
  if (adjustment < 0) return 'Adjustment cannot be negative.'
  if (taxRate < 0 || taxRate > 100) return 'Tax rate must be between 0 and 100.'
  if (order <= 0) return 'Line order must be greater than zero.'
  if (discount > quantity * unitPrice + adjustment) return 'Discount cannot be larger than the line amount.'
  if (draft.id && !draft.change_reason.trim()) return 'Change reason is required when editing a draft invoice line.'
  return ''
}

function validateReadyToConfirm(detail: InvoiceDetail | null, form: InvoiceDraftForm, drafts: LineDraft[]) {
  if (!detail) return 'Invoice details are still loading.'
  const invoice = detail.invoice
  if (!editableStatuses.includes(invoice.invoice_status)) return 'Only draft invoices can be prepared for confirmation.'
  if (invoice.reconciliation_required) return 'Resolve reconciliation before confirming this invoice.'
  if (!form.due_date) return 'Due date is required.'
  if (toNumber(form.payment_terms_days, -1) < 0) return 'Payment terms must be zero or more days.'
  if (!invoice.currency_code || invoice.currency_code.length !== 3) return 'Invoice currency is required.'
  if (!form.patient_full_name.trim()) return 'Recipient patient name is required.'
  if (!form.responsible_party_name.trim() && !form.billing_email.trim()) return 'Responsible party or billing email is required.'
  if (!form.practice_name.trim() && !form.therapist_name.trim()) return 'Issuer practice or therapist name is required.'
  if (!form.practice_email.trim() && !form.practice_phone.trim()) return 'Issuer contact details are required.'
  if (!detail.issuerSnapshot?.bank_name || !detail.issuerSnapshot.bank_account_number) return 'Invoice banking snapshot requires review before confirmation.'
  if (!drafts.length) return 'At least one invoice line is required.'
  const invalidLine = drafts.find((draft) => validateLineDraft(draft))
  if (invalidLine) return validateLineDraft(invalidLine)
  if (invoice.total_amount < 0 || invoice.balance_due < 0) return 'Invoice totals require review before confirmation.'
  return ''
}

function getInitialLineDraft(line?: InvoiceLineRow, order = 1): LineDraft {
  return {
    id: line?.id,
    procedure_name: line?.procedure_name ?? '',
    procedure_code: line?.procedure_code ?? '',
    description: line?.description ?? '',
    service_date: line?.service_date ?? '',
    icd10_code: line?.icd10_code ?? '',
    quantity: String(line?.quantity ?? 1),
    unit_price: String(line?.unit_price ?? 0),
    discount_amount: String(line?.discount_amount ?? 0),
    adjustment_amount: String(line?.adjustment_amount ?? 0),
    tax_rate: String(line?.tax_rate ?? 0),
    line_order: String(line?.line_order ?? order),
    change_reason: line?.change_reason ?? '',
    deleted_at: line?.deleted_at,
  }
}

function hasMeaningfulLineChanges(line: InvoiceLineRow | undefined, draft: LineDraft) {
  if (!line) return true
  return line.procedure_name !== draft.procedure_name.trim()
    || (line.procedure_code ?? '') !== draft.procedure_code.trim()
    || (line.description ?? '') !== draft.description.trim()
    || (line.service_date ?? '') !== draft.service_date
    || (line.icd10_code ?? '') !== draft.icd10_code.trim()
    || Number(line.quantity) !== toNumber(draft.quantity, 1)
    || Number(line.unit_price) !== toMoneyNumber(draft.unit_price)
    || Number(line.discount_amount) !== toMoneyNumber(draft.discount_amount)
    || Number(line.adjustment_amount) !== toMoneyNumber(draft.adjustment_amount)
    || Number(line.tax_rate) !== toNumber(draft.tax_rate)
    || Number(line.line_order) !== Math.max(1, Math.round(toNumber(draft.line_order, line.line_order)))
    || (line.change_reason ?? '') !== draft.change_reason.trim()
}

function getEmptyInvoiceForm(detail: InvoiceDetail | null): InvoiceDraftForm {
  const invoice = detail?.invoice
  const party = detail?.partySnapshot
  const issuer = detail?.issuerSnapshot
  return {
    due_date: invoice?.due_date ?? '',
    payment_terms_days: String(invoice?.payment_terms_days ?? 7),
    invoice_notes: getMetadataText(invoice?.metadata ?? {}, 'invoice_notes'),
    manual_edit_reason: invoice?.manual_edit_reason ?? '',
    patient_full_name: party?.patient_full_name ?? '',
    responsible_party_name: party?.responsible_party_name ?? '',
    relationship_to_patient: party?.relationship_to_patient ?? '',
    billing_email: party?.billing_email ?? '',
    billing_phone: party?.billing_phone ?? '',
    billing_address: formatJsonAddress(party?.billing_address ?? {}),
    organisation_name: party?.organisation_name ?? '',
    practice_name: issuer?.practice_trading_name || issuer?.practice_legal_name || '',
    practice_email: issuer?.practice_email ?? '',
    practice_phone: issuer?.practice_phone ?? '',
    therapist_name: issuer?.therapist_name ?? '',
    therapist_practice_number: issuer?.therapist_practice_number ?? '',
    payment_instructions: issuer?.payment_instructions ?? '',
    invoice_footer: issuer?.invoice_footer ?? '',
  }
}

type FinancePageProps = {
  embeddedPatientAccountId?: string
}

export function FinancePage({ embeddedPatientAccountId }: FinancePageProps = {}) {
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const { activeTenant, profile } = useAuth()
  const authorization = useAuthorization()
  const canViewFinance = authorization.hasPermission('tenant.finance.view', 'tenant.practice.configure')
  const canManageFinance = authorization.hasPermission('tenant.finance.manage')
  const canReadCareDetails = authorization.hasRole('admin', 'receptionist', 'therapist')
  const [loading, setLoading] = useState(true)
  const [detailLoading, setDetailLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [actionError, setActionError] = useState('')
  const [successMessage, setSuccessMessage] = useState('')
  const [invoices, setInvoices] = useState<InvoiceRow[]>([])
  const [patients, setPatients] = useState<PatientRow[]>([])
  const [responsibleParties, setResponsibleParties] = useState<ResponsiblePartyRow[]>([])
  const [patientMedicalInformation, setPatientMedicalInformation] = useState<PatientMedicalInformationRow[]>([])
  const [sessions, setSessions] = useState<SessionRow[]>([])
  const [sessionProcedures, setSessionProcedures] = useState<SessionProcedureRow[]>([])
  const [sessionEvents, setSessionEvents] = useState<SessionWorkflowEventRow[]>([])
  const [therapists, setTherapists] = useState<TherapistRow[]>([])
  const [locations, setLocations] = useState<LocationRow[]>([])
  const [financialAccounts, setFinancialAccounts] = useState<FinancialAccountRow[]>([])
  const [payments, setPayments] = useState<PaymentRow[]>([])
  const [paymentAllocations, setPaymentAllocations] = useState<PaymentAllocationRow[]>([])
  const [accountCredits, setAccountCredits] = useState<AccountCreditRow[]>([])
  const [receipts, setReceipts] = useState<ReceiptRow[]>([])
  const [documentFiles, setDocumentFiles] = useState<DocumentFileRow[]>([])
  const [paymentStatusHistory, setPaymentStatusHistory] = useState<PaymentStatusHistoryRow[]>([])
  const [paymentWorkflowEvents, setPaymentWorkflowEvents] = useState<PaymentWorkflowEventRow[]>([])
  const [patientHistoryEvents, setPatientHistoryEvents] = useState<PatientHistoryEventRow[]>([])
  const [billingFlagMetadata, setBillingFlagMetadata] = useState<Json | null>(null)
  const requestedFinanceSection = searchParams.get('section')
  const [activeSection, setActiveSection] = useState<FinanceSection>(embeddedPatientAccountId || requestedFinanceSection === 'accounts' ? 'accounts' : 'invoices')
  const [selectedInvoiceId, setSelectedInvoiceId] = useState(searchParams.get('invoice') ?? '')
  const [selectedInvoiceDetail, setSelectedInvoiceDetail] = useState<InvoiceDetail | null>(null)
  const [selectedPaymentId, setSelectedPaymentId] = useState(searchParams.get('payment') ?? '')
  const [invoicePatientFilter, setInvoicePatientFilter] = useState('all')
  const [accountPatientFilter, setAccountPatientFilter] = useState(embeddedPatientAccountId ?? searchParams.get('patient') ?? 'all')
  const [patientAccountView, setPatientAccountView] = useState<PatientAccountView>('invoices')
  const [invoiceDateFilter, setInvoiceDateFilter] = useState<InvoiceDateFilter>('all')
  const [invoicePaymentFilter, setInvoicePaymentFilter] = useState<InvoicePaymentFilter>('all')
  const [customInvoiceStart, setCustomInvoiceStart] = useState('')
  const [customInvoiceEnd, setCustomInvoiceEnd] = useState('')
  const [paymentSearch, setPaymentSearch] = useState('')
  const [paymentStatusFilter, setPaymentStatusFilter] = useState('all')
  const [invoiceForm, setInvoiceForm] = useState<InvoiceDraftForm>(() => getEmptyInvoiceForm(null))
  const [lineDrafts, setLineDrafts] = useState<LineDraft[]>([])
  const [paymentForm, setPaymentForm] = useState<PaymentForm>(() => getEmptyPaymentForm(null))
  const [allocationDrafts, setAllocationDrafts] = useState<AllocationDraft[]>([])
  const [showPaymentForm, setShowPaymentForm] = useState(false)
  const [invoicePaymentOpen, setInvoicePaymentOpen] = useState(false)
  const [paymentProofFile, setPaymentProofFile] = useState<File | null>(null)
  const [reversalReason, setReversalReason] = useState('')
  const [confirmReviewOpen, setConfirmReviewOpen] = useState(false)
  const [voidDialogOpen, setVoidDialogOpen] = useState(false)
  const [voidReason, setVoidReason] = useState('')
  const [documentActionId, setDocumentActionId] = useState('')

  const patientById = useMemo(() => new Map(patients.map((patient) => [patient.id, patient])), [patients])
  const responsiblePartyById = useMemo(() => new Map(responsibleParties.map((party) => [party.id, party])), [responsibleParties])
  const therapistById = useMemo(() => new Map(therapists.map((therapist) => [therapist.id, therapist])), [therapists])
  const locationById = useMemo(() => new Map(locations.map((location) => [location.id, location])), [locations])
  const sessionById = useMemo(() => new Map(sessions.map((session) => [session.id, session])), [sessions])
  const financialAccountById = useMemo(() => new Map(financialAccounts.map((account) => [account.id, account])), [financialAccounts])
  const paymentById = useMemo(() => new Map(payments.map((payment) => [payment.id, payment])), [payments])
  const receiptByPaymentId = useMemo(() => {
    const map = new Map<string, ReceiptRow>()
    receipts.forEach((receipt) => map.set(receipt.payment_id, receipt))
    return map
  }, [receipts])
  const allocationsByInvoiceId = useMemo(() => {
    const map = new Map<string, PaymentAllocationRow[]>()
    paymentAllocations.forEach((allocation) => {
      if (allocation.allocation_status !== 'active') return
      map.set(allocation.invoice_id, [...(map.get(allocation.invoice_id) ?? []), allocation])
    })
    return map
  }, [paymentAllocations])
  const allocationsByPaymentId = useMemo(() => {
    const map = new Map<string, PaymentAllocationRow[]>()
    paymentAllocations.forEach((allocation) => {
      map.set(allocation.payment_id, [...(map.get(allocation.payment_id) ?? []), allocation])
    })
    return map
  }, [paymentAllocations])
  const invoiceBySessionId = useMemo(() => {
    const map = new Map<string, InvoiceRow>()
    invoices.forEach((invoice) => {
      if (invoice.session_id && !['cancelled', 'voided'].includes(invoice.invoice_status)) map.set(invoice.session_id, invoice)
    })
    return map
  }, [invoices])

  const draftQueue = useMemo<DraftQueueItem[]>(() => {
    return sessions
      .filter((session) => {
        if (session.session_status !== 'completed') return false
        if (!['requested', 'failed', 'stale_after_reopen'].includes(session.draft_invoice_request_status)) return false
        return Boolean(sessionEvents.some((event) => event.session_id === session.id && event.event_type === 'draft_invoice_requested'))
      })
      .map((session) => {
        const procedures = sessionProcedures.filter((procedure) => procedure.session_id === session.id && procedure.is_billable)
        return {
          session,
          patient: patientById.get(session.patient_id) ?? null,
          responsibleParty: responsibleParties.find((party) => party.patient_id === session.patient_id && (party.is_billing_contact || party.is_primary)) ?? null,
          therapist: session.therapist_profile_id ? therapistById.get(session.therapist_profile_id) ?? null : null,
          location: session.practice_location_id ? locationById.get(session.practice_location_id) ?? null : null,
          procedures,
          requestEvent: sessionEvents.find((event) => event.session_id === session.id && event.event_type === 'draft_invoice_requested') ?? null,
          total: procedures.reduce((total, procedure) => total + Number(procedure.line_total || procedure.unit_price * procedure.quantity), 0),
        }
      })
      .sort((a, b) => (b.session.completed_at ?? '').localeCompare(a.session.completed_at ?? ''))
  }, [locations, patientById, responsibleParties, sessionEvents, sessionProcedures, sessions, therapistById])

  const filteredInvoices = useMemo(() => {
    const now = new Date()
    const dateCutoff = invoiceDateFilter === 'last_week'
      ? new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
      : invoiceDateFilter === 'last_month'
        ? new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)
        : null
    const customStart = customInvoiceStart ? new Date(`${customInvoiceStart}T00:00:00`) : null
    const customEnd = customInvoiceEnd ? new Date(`${customInvoiceEnd}T23:59:59.999`) : null

    return invoices.filter((invoice) => {
      if (!listedInvoiceStatuses.includes(invoice.invoice_status)) return false
      if (invoicePatientFilter !== 'all' && invoice.patient_id !== invoicePatientFilter) return false
      if (invoicePaymentFilter !== 'all' && getInvoicePaymentNotice(invoice) !== invoicePaymentFilter) return false
      const invoiceTime = new Date(invoice.confirmed_at ?? `${invoice.invoice_date}T00:00:00`)
      if (dateCutoff && invoiceTime < dateCutoff) return false
      if (invoiceDateFilter === 'custom' && customStart && invoiceTime < customStart) return false
      if (invoiceDateFilter === 'custom' && customEnd && invoiceTime > customEnd) return false
      return true
    })
  }, [customInvoiceEnd, customInvoiceStart, invoiceDateFilter, invoicePatientFilter, invoicePaymentFilter, invoices])

  const payableInvoices = useMemo(() => invoices.filter((invoice) => (
    payableInvoiceStatuses.includes(invoice.invoice_status)
    && Number(invoice.balance_due ?? 0) > 0
    && !invoice.deleted_at
  )), [invoices])

  const filteredFinancialAccounts = useMemo(() => financialAccounts.filter((account) => {
    if (accountPatientFilter === 'all') return true
    if (account.patient_id === accountPatientFilter) return true
    return Boolean(
      account.responsible_party_id
      && responsiblePartyById.get(account.responsible_party_id)?.patient_id === accountPatientFilter,
    )
  }), [accountPatientFilter, financialAccounts, responsiblePartyById])

  const accountPatients = useMemo(() => patients
    .slice()
    .sort((a, b) => formatPatientName(a).localeCompare(formatPatientName(b))), [patients])

  const accountResponsiblePartyByPatientId = useMemo(() => {
    const partiesByPatient = new Map<string, ResponsiblePartyRow>()
    responsibleParties
      .slice()
      .sort((a, b) => Number(b.is_primary) - Number(a.is_primary) || Number(b.is_billing_contact) - Number(a.is_billing_contact))
      .forEach((party) => {
        if (!partiesByPatient.has(party.patient_id)) partiesByPatient.set(party.patient_id, party)
      })
    return partiesByPatient
  }, [responsibleParties])

  const filteredAccountCredits = useMemo(() => {
    const accountIds = new Set(filteredFinancialAccounts.map((account) => account.id))
    return accountCredits.filter((credit) => (
      credit.financial_account_id
      && accountIds.has(credit.financial_account_id)
    ))
  }, [accountCredits, filteredFinancialAccounts])

  const selectedAccountPatient = accountPatientFilter === 'all' ? null : patientById.get(accountPatientFilter) ?? null
  const selectedAccountResponsibleParty = selectedAccountPatient
    ? accountResponsiblePartyByPatientId.get(selectedAccountPatient.id) ?? null
    : null
  const selectedAccountResponsibleParties = useMemo(() => selectedAccountPatient
    ? responsibleParties
      .filter((party) => party.patient_id === selectedAccountPatient.id)
      .sort((a, b) => Number(b.is_primary) - Number(a.is_primary) || Number(b.is_billing_contact) - Number(a.is_billing_contact))
    : [], [responsibleParties, selectedAccountPatient])
  const selectedAccountMedicalInformation = selectedAccountPatient
    ? patientMedicalInformation.find((information) => information.patient_id === selectedAccountPatient.id) ?? null
    : null
  const selectedPatientFinancialAccount = selectedAccountPatient
    ? filteredFinancialAccounts.find((account) => account.patient_id === selectedAccountPatient.id)
      ?? filteredFinancialAccounts[0]
      ?? null
    : null
  const selectedPatientInvoices = useMemo(() => selectedAccountPatient
    ? invoices
      .filter((invoice) => invoice.patient_id === selectedAccountPatient.id)
      .sort((a, b) => (b.confirmed_at ?? b.created_at).localeCompare(a.confirmed_at ?? a.created_at))
    : [], [invoices, selectedAccountPatient])
  const selectedPatientReceivableInvoices = useMemo(() => selectedPatientInvoices.filter((invoice) => (
    Boolean(invoice.issued_at)
    && ['issued', 'awaiting_payment', 'partially_paid', 'paid', 'overdue'].includes(invoice.invoice_status)
  )), [selectedPatientInvoices])
  const selectedPatientUnpaidInvoices = useMemo(() => selectedPatientReceivableInvoices.filter((invoice) => (
    Number(invoice.balance_due ?? 0) > 0
    && !['paid', 'voided', 'cancelled', 'written_off'].includes(invoice.invoice_status)
  )), [selectedPatientReceivableInvoices])
  const selectedPatientOutstanding = selectedPatientReceivableInvoices.reduce((total, invoice) => total + Number(invoice.balance_due ?? 0), 0)
  const selectedPatientOverdue = selectedPatientReceivableInvoices.reduce((total, invoice) => (
    getInvoicePaymentNotice(invoice) === 'late' ? total + Number(invoice.balance_due ?? 0) : total
  ), 0)
  const selectedPatientCredits = filteredAccountCredits
    .filter((credit) => ['available', 'partially_used'].includes(credit.credit_status))
    .reduce((total, credit) => total + Number(credit.remaining_amount ?? 0), 0)
  const financeFlagByPatientId = useMemo(() => getMonthlyFinanceFlagsByPatient({
    invoices,
    billingMetadata: billingFlagMetadata,
    timeZone: activeTenant?.time_zone,
  }), [activeTenant?.time_zone, billingFlagMetadata, invoices])
  const selectedPatientFinanceFlag = selectedAccountPatient
    ? financeFlagByPatientId.get(selectedAccountPatient.id) ?? null
    : null
  const monthlyFlagsEnabled = getMetadataText(billingFlagMetadata, 'billing_cycle') === 'per_statement'
    && getMetadataText(billingFlagMetadata, 'statement_schedule') === 'monthly'
  const monthlyStatementDay = Math.min(28, getMetadataPositiveNumber(billingFlagMetadata, 'monthly_statement_day', 27))
  const financeFlagRules = [
    { severity: 'orange', label: 'Orange', cycles: getMetadataPositiveNumber(billingFlagMetadata, 'orange_flag_cycles', 1) },
    { severity: 'red', label: 'Red', cycles: getMetadataPositiveNumber(billingFlagMetadata, 'red_flag_cycles', 2) },
    { severity: 'black', label: 'Black', cycles: getMetadataPositiveNumber(billingFlagMetadata, 'black_flag_cycles', 3) },
  ] as const
  const selectedPatientPayments = useMemo(() => selectedAccountPatient
    ? payments.filter((payment) => payment.patient_id === selectedAccountPatient.id && payment.payment_status !== 'reversed')
    : [], [payments, selectedAccountPatient])
  const selectedPatientLatestStatement = useMemo(() => selectedPatientFinancialAccount
    ? getLatestDocument(documentFiles, (document) => (
      document.document_category === 'statement_pdf'
      && getMetadataId(document.metadata, 'financial_account_id') === selectedPatientFinancialAccount.id
    ))
    : null, [documentFiles, selectedPatientFinancialAccount])
  const selectedPatientAccountHistory = useMemo<PatientAccountHistoryItem[]>(() => {
    if (!selectedAccountPatient) return []
    const items: PatientAccountHistoryItem[] = []

    sessions
      .filter((session) => session.patient_id === selectedAccountPatient.id)
      .forEach((session) => {
        const occurredAt = session.completed_at ?? session.actual_end_at ?? session.created_at
        items.push({
          id: `session-${session.id}`,
          occurredAt,
          title: session.session_status === 'completed' ? 'Session completed' : 'Session recorded',
          detail: formatDateTime(occurredAt),
        })
      })

    selectedPatientInvoices.forEach((invoice) => {
      const invoiceName = getInvoiceDisplay(invoice)
      if (invoice.confirmed_at) items.push({
        id: `invoice-confirmed-${invoice.id}`,
        occurredAt: invoice.confirmed_at,
        title: 'Invoice confirmed',
        detail: `${invoiceName} · ${formatMoney(invoice.total_amount, invoice.currency_code)}`,
        invoiceId: invoice.id,
      })
      if (invoice.issued_at) items.push({
        id: `invoice-issued-${invoice.id}`,
        occurredAt: invoice.issued_at,
        title: invoice.patient_link_visible ? 'Invoice shared' : 'Invoice issued',
        detail: invoice.patient_link_visible ? `${invoiceName} · Available in Patient Link` : invoiceName,
        invoiceId: invoice.id,
      })
      if (invoice.payment_status === 'paid' && invoice.last_payment_at) items.push({
        id: `invoice-paid-${invoice.id}`,
        occurredAt: invoice.last_payment_at,
        title: 'Invoice paid',
        detail: `${invoiceName} · ${formatMoney(invoice.total_amount, invoice.currency_code)}`,
        invoiceId: invoice.id,
        isPaid: true,
      })
    })

    selectedPatientPayments.forEach((payment) => {
      items.push({
        id: `payment-${payment.id}`,
        occurredAt: payment.created_at,
        title: 'Payment recorded',
        detail: `${formatMoney(payment.amount, payment.currency_code)} · ${formatDate(payment.payment_date)}`,
        invoiceId: payment.primary_invoice_id ?? undefined,
        isPaid: true,
      })
    })

    if (selectedPatientFinancialAccount) {
      documentFiles
        .filter((document) => (
          document.document_category === 'statement_pdf'
          && getMetadataId(document.metadata, 'financial_account_id') === selectedPatientFinancialAccount.id
        ))
        .forEach((document) => {
          items.push({
            id: `statement-${document.id}`,
            occurredAt: document.created_at,
            title: 'Statement generated',
            detail: document.original_filename || 'Patient account statement',
          })
        })
    }

    return items.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
  }, [documentFiles, selectedAccountPatient, selectedPatientFinancialAccount, selectedPatientInvoices, selectedPatientPayments, sessions])

  const filteredPayments = useMemo(() => {
    const searchTerm = paymentSearch.trim().toLowerCase()
    return payments.filter((payment) => {
      if (paymentStatusFilter !== 'all' && payment.payment_status !== paymentStatusFilter) return false
      if (!searchTerm) return true
      const patient = payment.patient_id ? patientById.get(payment.patient_id) : null
      const party = payment.responsible_party_id ? responsiblePartyById.get(payment.responsible_party_id) : null
      return [
        getPaymentDisplay(payment),
        payment.payer_name,
        payment.payment_method,
        payment.payment_status,
        payment.payment_reference,
        payment.external_transaction_reference,
        formatPatientName(patient),
        party?.full_name,
      ].filter(Boolean).join(' ').toLowerCase().includes(searchTerm)
    })
  }, [patientById, paymentSearch, paymentStatusFilter, payments, responsiblePartyById])

  const selectedInvoice = useMemo(() => invoices.find((invoice) => invoice.id === selectedInvoiceId) ?? null, [invoices, selectedInvoiceId])
  const selectedSession = selectedInvoice?.session_id ? sessionById.get(selectedInvoice.session_id) ?? null : null
  const selectedPatient = selectedInvoice ? patientById.get(selectedInvoice.patient_id) ?? null : null
  const selectedResponsibleParty = selectedInvoice?.responsible_party_id ? responsiblePartyById.get(selectedInvoice.responsible_party_id) ?? null : null
  const selectedTherapist = selectedInvoice?.therapist_profile_id ? therapistById.get(selectedInvoice.therapist_profile_id) ?? null : null
  const selectedLocation = selectedInvoice?.practice_location_id ? locationById.get(selectedInvoice.practice_location_id) ?? null : null
  const selectedIsEditable = isDraftEditable(selectedInvoice, canManageFinance)
  const selectedInvoiceAllocations = selectedInvoice ? allocationsByInvoiceId.get(selectedInvoice.id) ?? [] : []
  const selectedInvoiceCanVoid = Boolean(
    selectedInvoice
    && canManageFinance
    && voidableStatuses.includes(selectedInvoice.invoice_status)
    && Number(selectedInvoice.amount_paid ?? 0) <= 0
    && selectedInvoiceAllocations.length === 0,
  )
  const selectedInvoicePaymentRows = useMemo(() => selectedInvoiceAllocations
    .flatMap((allocation) => {
      if (allocation.deleted_at || allocation.allocation_status === 'reversed') return []
      const payment = paymentById.get(allocation.payment_id)
      if (!payment || payment.deleted_at || payment.payment_status === 'reversed') return []
      const proof = getLatestDocument(documentFiles, (document) => (
        document.document_category === 'proof_of_payment'
        && document.payment_id === payment.id
      ))
      return [{ allocation, payment, proof }]
    })
    .sort((a, b) => b.payment.payment_date.localeCompare(a.payment.payment_date)), [documentFiles, paymentById, selectedInvoiceAllocations])
  const selectedInvoiceOverdueDays = selectedInvoice ? getOverdueDays(selectedInvoice) : 0
  const selectedPayment = useMemo(() => payments.find((payment) => payment.id === selectedPaymentId) ?? null, [payments, selectedPaymentId])
  const selectedPaymentPatient = selectedPayment?.patient_id ? patientById.get(selectedPayment.patient_id) ?? null : null
  const selectedPaymentResponsibleParty = selectedPayment?.responsible_party_id ? responsiblePartyById.get(selectedPayment.responsible_party_id) ?? null : null
  const selectedPaymentAccount = selectedPayment?.financial_account_id ? financialAccountById.get(selectedPayment.financial_account_id) ?? null : null
  const selectedPaymentAllocations = selectedPayment ? allocationsByPaymentId.get(selectedPayment.id) ?? [] : []
  const selectedPaymentReceipt = selectedPayment ? receiptByPaymentId.get(selectedPayment.id) ?? null : null
  const selectedPaymentHistory = useMemo(
    () => selectedPayment ? paymentStatusHistory.filter((event) => event.payment_id === selectedPayment.id) : [],
    [paymentStatusHistory, selectedPayment],
  )
  const selectedPaymentEvents = useMemo(
    () => selectedPayment ? paymentWorkflowEvents.filter((event) => event.payment_id === selectedPayment.id) : [],
    [paymentWorkflowEvents, selectedPayment],
  )
  const selectedInvoicePdf = useMemo(
    () => selectedInvoice ? getLatestDocument(documentFiles, (document) => document.document_category === 'invoice_pdf' && document.invoice_id === selectedInvoice.id) : null,
    [documentFiles, selectedInvoice],
  )
  const selectedReceiptPdf = useMemo(
    () => selectedPayment && selectedPaymentReceipt
      ? getLatestDocument(documentFiles, (document) => (
          document.document_category === 'receipt_pdf'
          && document.payment_id === selectedPayment.id
          && getMetadataId(document.metadata, 'receipt_id') === selectedPaymentReceipt.id
        ))
      : null,
    [documentFiles, selectedPayment, selectedPaymentReceipt],
  )
  const selectedInvoicePatientHistory = useMemo(
    () => selectedInvoice ? patientHistoryEvents.filter((event) => event.patient_id === selectedInvoice.patient_id && event.source_id === selectedInvoice.id) : [],
    [patientHistoryEvents, selectedInvoice],
  )
  const selectedPaymentPatientHistory = useMemo(
    () => selectedPayment ? patientHistoryEvents.filter((event) => event.patient_id === selectedPayment.patient_id && event.source_id === selectedPayment.id) : [],
    [patientHistoryEvents, selectedPayment],
  )
  const confirmationBlocker = useMemo(
    () => validateReadyToConfirm(selectedInvoiceDetail, invoiceForm, lineDrafts),
    [invoiceForm, lineDrafts, selectedInvoiceDetail],
  )
  const invoicePaymentAmount = toMoneyNumber(paymentForm.amount)
  const invoicePaymentOutstanding = Number(selectedInvoice?.balance_due ?? 0)
  const invoicePaymentAllocation = Math.min(invoicePaymentAmount, invoicePaymentOutstanding)
  const invoicePaymentRemaining = Math.max(0, invoicePaymentOutstanding - invoicePaymentAllocation)
  const invoicePaymentCredit = Math.max(0, invoicePaymentAmount - invoicePaymentAllocation)

  const refreshWorkspace = useCallback(async () => {
    if (!activeTenant?.id) {
      setLoadError('No active tenant workspace is selected.')
      setLoading(false)
      return
    }
    if (!supabase) {
      setLoadError('Supabase is not configured for this environment.')
      setLoading(false)
      return
    }
    if (!canViewFinance) {
      setLoadError('Your current role cannot view finance records.')
      setLoading(false)
      return
    }

    setLoading(true)
    setLoadError('')
    try {
      const tenantId = activeTenant.id
      const restrictedEmptyResult = Promise.resolve({ data: [], error: null })
      const [
        invoiceResult,
        patientResult,
        partyResult,
        medicalInformationResult,
        sessionResult,
        procedureResult,
        eventResult,
        therapistResult,
        locationResult,
        accountResult,
        paymentResult,
        allocationResult,
        creditResult,
        receiptResult,
        documentResult,
        paymentHistoryResult,
        paymentWorkflowResult,
        patientHistoryResult,
        billingSettingsResult,
      ] = await Promise.all([
        supabase.from('invoices').select('*').eq('tenant_id', tenantId).is('deleted_at', null).order('created_at', { ascending: false }),
        supabase.from('patients').select('*').eq('tenant_id', tenantId).is('deleted_at', null),
        supabase.from('responsible_parties').select('*').eq('tenant_id', tenantId).is('deleted_at', null),
        canReadCareDetails
          ? supabase.from('patient_medical_information').select('id, tenant_id, patient_id, has_medical_aid, medical_aid_name, medical_aid_number, medical_aid_dependant_code, medical_aid_plan, main_member_name, main_member_id_number, referring_professional, referring_practice, medical_conditions, current_medication, medical_notes, metadata, created_by_profile_id, updated_by_profile_id, deleted_at, created_at, updated_at').eq('tenant_id', tenantId).is('deleted_at', null)
          : restrictedEmptyResult,
        supabase.from('sessions').select('*').eq('tenant_id', tenantId).is('deleted_at', null).order('completed_at', { ascending: false }),
        supabase.from('session_procedures').select('*').eq('tenant_id', tenantId).is('deleted_at', null),
        supabase.from('session_workflow_events').select('*').eq('tenant_id', tenantId).eq('event_type', 'draft_invoice_requested').is('deleted_at', null).order('created_at', { ascending: false }),
        supabase.from('therapist_profiles').select('*').eq('tenant_id', tenantId).is('deleted_at', null),
        supabase.from('practice_locations').select('*').eq('tenant_id', tenantId).is('deleted_at', null),
        supabase.from('financial_accounts').select('*').eq('tenant_id', tenantId).is('deleted_at', null).order('account_name'),
        supabase.from('payments').select('*').eq('tenant_id', tenantId).is('deleted_at', null).order('payment_date', { ascending: false }),
        supabase.from('payment_allocations').select('*').eq('tenant_id', tenantId).is('deleted_at', null).order('allocated_at', { ascending: false }),
        supabase.from('account_credits').select('*').eq('tenant_id', tenantId).is('deleted_at', null).order('created_at', { ascending: false }),
        supabase.from('receipts').select('*').eq('tenant_id', tenantId).is('deleted_at', null).order('issued_at', { ascending: false }),
        supabase.from('document_files').select('*').eq('tenant_id', tenantId).in('document_category', ['invoice_pdf', 'receipt_pdf', 'statement_pdf', 'proof_of_payment']).is('deleted_at', null).order('created_at', { ascending: false }),
        supabase.from('payment_status_history').select('*').eq('tenant_id', tenantId).is('deleted_at', null).order('created_at', { ascending: false }),
        supabase.from('payment_workflow_events').select('*').eq('tenant_id', tenantId).is('deleted_at', null).order('created_at', { ascending: false }),
        supabase.from('patient_history_events').select('*').eq('tenant_id', tenantId).is('deleted_at', null).in('source_table', ['invoices', 'payments', 'payment_allocations', 'receipts']).order('occurred_at', { ascending: false }),
        supabase.from('billing_settings').select('metadata').eq('tenant_id', tenantId).is('deleted_at', null).maybeSingle(),
      ])

      if (invoiceResult.error) throw invoiceResult.error
      if (patientResult.error) throw patientResult.error
      if (partyResult.error) throw partyResult.error
      if (medicalInformationResult.error) throw medicalInformationResult.error
      if (sessionResult.error) throw sessionResult.error
      if (procedureResult.error) throw procedureResult.error
      if (eventResult.error) throw eventResult.error
      if (therapistResult.error) throw therapistResult.error
      if (locationResult.error) throw locationResult.error
      if (accountResult.error) throw accountResult.error
      if (paymentResult.error) throw paymentResult.error
      if (allocationResult.error) throw allocationResult.error
      if (creditResult.error) throw creditResult.error
      if (receiptResult.error) throw receiptResult.error
      if (documentResult.error) throw documentResult.error
      if (paymentHistoryResult.error) throw paymentHistoryResult.error
      if (paymentWorkflowResult.error) throw paymentWorkflowResult.error
      if (patientHistoryResult.error) throw patientHistoryResult.error
      if (billingSettingsResult.error) throw billingSettingsResult.error

      setInvoices(invoiceResult.data ?? [])
      setPatients(patientResult.data ?? [])
      setResponsibleParties(partyResult.data ?? [])
      setPatientMedicalInformation((medicalInformationResult.data ?? []) as PatientMedicalInformationRow[])
      setSessions(sessionResult.data ?? [])
      setSessionProcedures(procedureResult.data ?? [])
      setSessionEvents(eventResult.data ?? [])
      setTherapists(therapistResult.data ?? [])
      setLocations(locationResult.data ?? [])
      setFinancialAccounts(accountResult.data ?? [])
      setPayments(paymentResult.data ?? [])
      setPaymentAllocations(allocationResult.data ?? [])
      setAccountCredits(creditResult.data ?? [])
      setReceipts(receiptResult.data ?? [])
      setDocumentFiles(documentResult.data ?? [])
      setPaymentStatusHistory(paymentHistoryResult.data ?? [])
      setPaymentWorkflowEvents(paymentWorkflowResult.data ?? [])
      setPatientHistoryEvents(patientHistoryResult.data ?? [])
      setBillingFlagMetadata(billingSettingsResult.data?.metadata ?? null)
    } catch (error) {
      setLoadError(getFriendlyFinanceError(error, 'Finance records could not be loaded.'))
    } finally {
      setLoading(false)
    }
  }, [activeTenant?.id, canReadCareDetails, canViewFinance])

  const loadInvoiceDetail = useCallback(async (invoiceId: string) => {
    if (!activeTenant?.id || !supabase || !invoiceId) {
      setSelectedInvoiceDetail(null)
      return
    }
    setDetailLoading(true)
    setActionError('')
    try {
      const tenantId = activeTenant.id
      const [
        invoiceResult,
        lineResult,
        partySnapshotResult,
        issuerSnapshotResult,
        historyResult,
        workflowResult,
      ] = await Promise.all([
        supabase.from('invoices').select('*').eq('id', invoiceId).eq('tenant_id', tenantId).is('deleted_at', null).single(),
        supabase.from('invoice_lines').select('*').eq('invoice_id', invoiceId).eq('tenant_id', tenantId).is('deleted_at', null).order('line_order'),
        supabase.from('invoice_party_snapshots').select('*').eq('invoice_id', invoiceId).eq('tenant_id', tenantId).is('deleted_at', null).maybeSingle(),
        supabase.from('invoice_issuer_snapshots').select('*').eq('invoice_id', invoiceId).eq('tenant_id', tenantId).is('deleted_at', null).maybeSingle(),
        supabase.from('invoice_status_history').select('*').eq('invoice_id', invoiceId).eq('tenant_id', tenantId).is('deleted_at', null).order('created_at', { ascending: false }),
        supabase.from('invoice_workflow_events').select('*').eq('invoice_id', invoiceId).eq('tenant_id', tenantId).is('deleted_at', null).order('created_at', { ascending: false }),
      ])

      if (invoiceResult.error) throw invoiceResult.error
      if (lineResult.error) throw lineResult.error
      if (partySnapshotResult.error) throw partySnapshotResult.error
      if (issuerSnapshotResult.error) throw issuerSnapshotResult.error
      if (historyResult.error) throw historyResult.error
      if (workflowResult.error) throw workflowResult.error

      const detail = {
        invoice: invoiceResult.data,
        lines: lineResult.data ?? [],
        partySnapshot: partySnapshotResult.data ?? null,
        issuerSnapshot: issuerSnapshotResult.data ?? null,
        statusHistory: historyResult.data ?? [],
        workflowEvents: workflowResult.data ?? [],
      }
      setSelectedInvoiceDetail(detail)
      setInvoiceForm(getEmptyInvoiceForm(detail))
      setLineDrafts((lineResult.data ?? []).map((line, index) => getInitialLineDraft(line, index + 1)))
    } catch (error) {
      setActionError(getFriendlyFinanceError(error, 'Invoice details could not be loaded.'))
    } finally {
      setDetailLoading(false)
    }
  }, [activeTenant?.id])

  useEffect(() => {
    refreshWorkspace()
  }, [refreshWorkspace])

  useEffect(() => {
    if (!embeddedPatientAccountId) return
    setAccountPatientFilter(embeddedPatientAccountId)
    setInvoicePatientFilter(embeddedPatientAccountId)
    setActiveSection('accounts')
    setPatientAccountView('invoices')
  }, [embeddedPatientAccountId])

  useEffect(() => {
    const fallbackInvoiceId = filteredInvoices[0]?.id ?? invoices[0]?.id ?? ''
    if (!selectedInvoiceId && fallbackInvoiceId) setSelectedInvoiceId(fallbackInvoiceId)
    if (selectedInvoiceId && invoices.length && !invoices.some((invoice) => invoice.id === selectedInvoiceId) && fallbackInvoiceId) {
      setSelectedInvoiceId(fallbackInvoiceId)
    }
  }, [filteredInvoices, invoices, selectedInvoiceId])

  useEffect(() => {
    if (!selectedPaymentId && payments[0]) setSelectedPaymentId(payments[0].id)
    if (selectedPaymentId && payments.length && !payments.some((payment) => payment.id === selectedPaymentId)) setSelectedPaymentId(payments[0].id)
  }, [payments, selectedPaymentId])

  useEffect(() => {
    if (selectedInvoiceId && invoices.some((invoice) => invoice.id === selectedInvoiceId)) return
    if (filteredInvoices.length && selectedInvoiceId && !filteredInvoices.some((invoice) => invoice.id === selectedInvoiceId)) {
      setSelectedInvoiceId(filteredInvoices[0].id)
    }
  }, [filteredInvoices, invoices, selectedInvoiceId])

  useEffect(() => {
    if (selectedInvoiceId) {
      setSearchParams((current) => {
        const next = new URLSearchParams(current)
        next.set('invoice', selectedInvoiceId)
        if (selectedPaymentId) next.set('payment', selectedPaymentId)
        return next
      }, { replace: true })
      loadInvoiceDetail(selectedInvoiceId)
    } else {
      setSearchParams((current) => {
        const next = new URLSearchParams(current)
        next.delete('invoice')
        if (selectedPaymentId) next.set('payment', selectedPaymentId)
        return next
      }, { replace: true })
      setSelectedInvoiceDetail(null)
    }
  }, [loadInvoiceDetail, selectedInvoiceId, selectedPaymentId, setSearchParams])

  useEffect(() => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current)
      if (selectedPaymentId) next.set('payment', selectedPaymentId)
      else next.delete('payment')
      if (selectedInvoiceId) next.set('invoice', selectedInvoiceId)
      return next
    }, { replace: true })
  }, [selectedInvoiceId, selectedPaymentId, setSearchParams])

  const refreshSelectedInvoice = async (invoiceId = selectedInvoiceId) => {
    await refreshWorkspace()
    if (invoiceId) await loadInvoiceDetail(invoiceId)
  }

  const refreshFinanceState = async (invoiceId = selectedInvoiceId) => {
    await refreshWorkspace()
    if (invoiceId) await loadInvoiceDetail(invoiceId)
  }

  const loadFreshInvoice = async (invoiceId: string) => {
    if (!supabase || !activeTenant?.id) throw new Error('Invoice workspace is not ready.')
    const result = await supabase
      .from('invoices')
      .select('*')
      .eq('id', invoiceId)
      .eq('tenant_id', activeTenant.id)
      .is('deleted_at', null)
      .single()
    if (result.error) throw result.error
    return result.data
  }

  const loadFreshPayment = async (paymentId: string) => {
    if (!supabase || !activeTenant?.id) throw new Error('Payment workspace is not ready.')
    const result = await supabase
      .from('payments')
      .select('*')
      .eq('id', paymentId)
      .eq('tenant_id', activeTenant.id)
      .is('deleted_at', null)
      .single()
    if (result.error) throw result.error
    return result.data
  }

  const loadFreshInvoices = async (invoiceIds: string[]) => {
    const uniqueIds = Array.from(new Set(invoiceIds.filter(Boolean)))
    if (!uniqueIds.length) return new Map<string, InvoiceRow>()
    if (!supabase || !activeTenant?.id) throw new Error('Invoice workspace is not ready.')
    const result = await supabase
      .from('invoices')
      .select('*')
      .eq('tenant_id', activeTenant.id)
      .in('id', uniqueIds)
      .is('deleted_at', null)
    if (result.error) throw result.error
    return new Map((result.data ?? []).map((invoice) => [invoice.id, invoice]))
  }

  const openGeneratedDocument = async (documentFile: DocumentFileRow | null) => {
    if (!supabase || !documentFile) return
    setActionError('')
    const targetWindow = window.open('', '_blank')
    try {
      const url = await createSignedDocumentUrl(supabase, documentFile.bucket_id, documentFile.object_path)
      if (targetWindow) targetWindow.location.href = url
      else window.location.href = url
    } catch (error) {
      targetWindow?.close()
      setActionError(getFriendlyFinanceError(error, 'Generated document could not be opened.'))
    }
  }

  const uploadGeneratedPdf = async (
    file: File,
    documentCategory: 'invoice_pdf' | 'receipt_pdf' | 'statement_pdf',
    context: {
      patientId?: string | null
      invoiceId?: string | null
      paymentId?: string | null
      metadata: Json
    },
  ) => {
    if (!supabase || !activeTenant?.id) throw new Error('Generated document storage is not ready.')
    return uploadDocumentFile(supabase, {
      tenantId: activeTenant.id,
      bucketId: 'generated-documents',
      documentCategory,
      file,
      patientId: context.patientId ?? null,
      invoiceId: context.invoiceId ?? null,
      paymentId: context.paymentId ?? null,
      sharingScope: 'internal',
      metadata: context.metadata,
    })
  }

  const generateInvoicePdf = async () => {
    if (!selectedInvoiceDetail || !selectedInvoice || !canManageFinance || saving || documentActionId) return
    if (!['issued', 'awaiting_payment', 'partially_paid', 'paid', 'overdue'].includes(selectedInvoice.invoice_status)) {
      setActionError('Issue the invoice before generating the official invoice PDF.')
      return
    }
    setDocumentActionId(`invoice:${selectedInvoice.id}`)
    setActionError('')
    setSuccessMessage('')
    try {
      const freshInvoice = await loadFreshInvoice(selectedInvoice.id)
      if (freshInvoice.updated_at !== selectedInvoice.updated_at || freshInvoice.invoice_status !== selectedInvoice.invoice_status) {
        await refreshSelectedInvoice(selectedInvoice.id)
        throw new Error('This invoice changed before PDF generation. The latest invoice has been loaded; please review and generate again.')
      }
      const detail = selectedInvoiceDetail
      const invoiceName = getInvoiceDisplay(freshInvoice)
      const issuer = detail.issuerSnapshot
      const party = detail.partySnapshot
      const snapshottedMainLocation = getMetadataValue(issuer?.snapshot ?? {}, 'main_location')
      const snapshottedMainAddress = getMetadataValue(snapshottedMainLocation, 'address')
      const practiceName = issuer?.practice_trading_name
        || issuer?.practice_legal_name
        || getMetadataText(issuer?.branding ?? {}, 'patient_facing_display_name')
        || 'Practice details not captured'
      const practiceAddress = formatJsonAddress(snapshottedMainAddress)
        || formatJsonAddress(issuer?.practice_address ?? {})
        || formatJsonAddress(issuer?.location_address ?? {})
      const practiceLocationName = getMetadataText(snapshottedMainLocation, 'name') || issuer?.location_name || ''
      const practiceEmail = getMetadataText(snapshottedMainLocation, 'email') || issuer?.practice_email || ''
      const practicePhone = getMetadataText(snapshottedMainLocation, 'phone') || issuer?.practice_phone || ''
      const billingAddress = formatJsonAddress(party?.billing_address ?? {})
      const file = buildFinancialPdfFile({
        title: 'Invoice',
        subtitle: practiceName,
        documentNumber: invoiceName,
        generatedAt: formatDateTime(new Date().toISOString()),
        sections: [
          {
            title: 'To',
            rows: [
              ['Responsible party', detail.partySnapshot?.responsible_party_name || detail.partySnapshot?.patient_full_name || 'Not set'],
              ['Billing email', detail.partySnapshot?.billing_email ?? 'Not set'],
              ['Billing phone', detail.partySnapshot?.billing_phone ?? 'Not set'],
              ['Billing address', formatJsonAddress(detail.partySnapshot?.billing_address ?? {}) || 'Not set'],
              ['Patient', detail.partySnapshot?.patient_full_name ?? 'Not captured'],
              ['Patient number', detail.partySnapshot?.patient_number ?? 'Not set'],
              ['DOB', formatDate(detail.partySnapshot?.patient_date_of_birth)],
              ['ICD-10', detail.partySnapshot?.patient_icd10_code ?? 'Not set'],
            ],
          },
          {
            title: 'From',
            rows: [
              ['Practice', detail.issuerSnapshot?.practice_trading_name || detail.issuerSnapshot?.practice_legal_name || 'Not set'],
              ['Address', practiceAddress || 'Not captured'],
              ['Email', detail.issuerSnapshot?.practice_email ?? 'Not set'],
              ['Phone', detail.issuerSnapshot?.practice_phone ?? 'Not set'],
              ['Therapist', detail.issuerSnapshot?.therapist_name ?? 'Not captured'],
              ['Practice number', detail.issuerSnapshot?.therapist_practice_number ?? 'Not set'],
              ['Banking', [detail.issuerSnapshot?.bank_account_holder, detail.issuerSnapshot?.bank_name, detail.issuerSnapshot?.bank_account_number, detail.issuerSnapshot?.bank_branch_code].filter(Boolean).join(' | ') || 'Not set'],
            ],
          },
          {
            title: 'Invoice dates',
            rows: [
              ['Invoice date', formatDate(freshInvoice.invoice_date)],
              ['Due date', formatDate(freshInvoice.due_date)],
              ['Status', formatLabel(freshInvoice.invoice_status)],
              ['Payment status', formatLabel(freshInvoice.payment_status)],
            ],
          },
        ],
        table: {
          headers: ['Item description', 'Unit price', 'Qty', 'Total'],
          rows: detail.lines.map((line) => ({
            columns: [
              [
                line.procedure_name,
                line.description,
                [formatDate(line.service_date), line.procedure_code, line.icd10_code ?? party?.patient_icd10_code]
                  .filter(Boolean)
                  .join(' | '),
              ].filter(Boolean).join(' - '),
              formatMoney(line.unit_price, line.currency_code),
              String(line.quantity),
              formatMoney(line.line_total, line.currency_code),
            ],
          })),
        },
        totals: [
          ['Subtotal', formatMoney(freshInvoice.subtotal_amount, freshInvoice.currency_code)],
          ['Tax', formatMoney(freshInvoice.tax_total, freshInvoice.currency_code)],
          ['Total', formatMoney(freshInvoice.total_amount, freshInvoice.currency_code)],
          ['Paid', formatMoney(freshInvoice.amount_paid, freshInvoice.currency_code)],
          ['Balance', formatMoney(freshInvoice.balance_due, freshInvoice.currency_code)],
        ],
        footer: issuer?.invoice_footer ?? issuer?.payment_instructions ?? 'Thank you for choosing our practice.',
        invoiceLayout: {
          practiceName,
          practiceDetails: [
            practiceLocationName ? `Main location: ${practiceLocationName}` : '',
            practiceAddress,
            practiceEmail,
            practicePhone,
            issuer?.practice_website ?? '',
            [
              issuer?.practice_registration_number ? `Registration: ${issuer.practice_registration_number}` : '',
              issuer?.practice_vat_number ? `VAT: ${issuer.practice_vat_number}` : '',
            ].filter(Boolean).join(' | '),
          ],
          recipientName: party?.responsible_party_name || party?.patient_full_name || 'Billing party not captured',
          recipientDetails: [
            billingAddress,
            party?.billing_email ?? '',
            party?.billing_phone ?? '',
            party?.patient_full_name ? `Patient: ${party.patient_full_name}` : '',
            party?.patient_number ? `Patient no: ${party.patient_number}` : '',
          ],
          invoiceDate: formatDate(freshInvoice.invoice_date),
          dueDate: formatDate(freshInvoice.due_date),
          amountDue: formatMoney(freshInvoice.balance_due, freshInvoice.currency_code),
          paymentDetails: [
            issuer?.bank_account_holder ? `Account holder: ${issuer.bank_account_holder}` : '',
            issuer?.bank_name ? `Bank: ${issuer.bank_name}` : '',
            issuer?.bank_account_number ? `Account number: ${issuer.bank_account_number}` : '',
            issuer?.bank_branch_code ? `Branch code: ${issuer.bank_branch_code}` : '',
            issuer?.bank_account_type ? `Account type: ${formatLabel(issuer.bank_account_type)}` : '',
            `Reference: ${invoiceName}`,
          ],
          terms: issuer?.invoice_footer ?? issuer?.payment_instructions ?? 'Payment is due by the date shown above.',
          accentColour: getMetadataText(issuer?.branding ?? {}, 'primary_colour') || '#2B9A9A',
        },
      }, getSafePdfFilename(`invoice-${invoiceName}`))
      await uploadGeneratedPdf(file, 'invoice_pdf', {
        patientId: freshInvoice.patient_id,
        invoiceId: freshInvoice.id,
        metadata: {
          document_type: 'invoice_pdf',
          invoice_id: freshInvoice.id,
          invoice_number: freshInvoice.invoice_number,
          generated_from: 'finance_workspace',
        },
      })
      const downloadUrl = URL.createObjectURL(file)
      const downloadLink = document.createElement('a')
      downloadLink.href = downloadUrl
      downloadLink.download = file.name
      document.body.appendChild(downloadLink)
      downloadLink.click()
      downloadLink.remove()
      URL.revokeObjectURL(downloadUrl)
      await refreshFinanceState(freshInvoice.id)
      setSuccessMessage(`Invoice PDF generated and downloaded for ${invoiceName}.`)
    } catch (error) {
      setActionError(getFriendlyFinanceError(error, 'Invoice PDF could not be generated.'))
    } finally {
      setDocumentActionId('')
    }
  }

  const ensureReceiptForPayment = async (payment: PaymentRow) => {
    const existingReceipt = receiptByPaymentId.get(payment.id)
    if (existingReceipt) return existingReceipt
    if (!supabase) throw new Error('Receipt generation is not ready.')
    const result = await supabase.rpc('create_receipt_for_payment', { target_payment_id: payment.id })
    if (result.error) throw result.error
    const receiptId = result.data
    await refreshWorkspace()
    const receiptResult = await supabase
      .from('receipts')
      .select('*')
      .eq('id', receiptId)
      .eq('payment_id', payment.id)
      .single()
    if (receiptResult.error) throw receiptResult.error
    return receiptResult.data
  }

  const generateReceiptPdf = async (payment = selectedPayment) => {
    if (!payment || !canManageFinance || saving || documentActionId) return
    if (payment.payment_status === 'reversed') {
      setActionError('Reversed payments cannot generate active receipt PDFs.')
      return
    }
    setDocumentActionId(`receipt:${payment.id}`)
    setActionError('')
    setSuccessMessage('')
    try {
      const freshPayment = await loadFreshPayment(payment.id)
      const receipt = await ensureReceiptForPayment(freshPayment)
      const allocations = allocationsByPaymentId.get(freshPayment.id) ?? []
      const file = buildFinancialPdfFile({
        title: 'Receipt',
        subtitle: receipt.receipt_number,
        documentNumber: getPaymentDisplay(freshPayment),
        generatedAt: formatDateTime(new Date().toISOString()),
        sections: [
          {
            title: 'Payment received',
            rows: [
              ['Payer', freshPayment.payer_name],
              ['Patient', formatPatientName(freshPayment.patient_id ? patientById.get(freshPayment.patient_id) : null)],
              ['Responsible party', freshPayment.responsible_party_id ? responsiblePartyById.get(freshPayment.responsible_party_id)?.full_name ?? 'Not set' : 'Not set'],
              ['Payment date', formatDate(freshPayment.payment_date)],
              ['Method', formatLabel(freshPayment.payment_method)],
              ['Reference', freshPayment.payment_reference ?? freshPayment.external_transaction_reference ?? 'Not set'],
              ['Status', formatLabel(freshPayment.payment_status)],
            ],
          },
        ],
        table: {
          headers: ['Date', 'Code', 'Description', 'Invoice', 'Amount'],
          rows: allocations.length ? allocations.map((allocation) => {
            const invoice = invoices.find((item) => item.id === allocation.invoice_id)
            return {
              columns: [
                formatDate(allocation.allocated_at),
                'Payment',
                `Allocated to ${invoice ? getInvoiceDisplay(invoice) : allocation.invoice_id.slice(0, 8)}`,
                invoice ? getInvoiceDisplay(invoice) : allocation.invoice_id.slice(0, 8),
                formatMoney(allocation.allocated_amount, allocation.currency_code),
              ],
            }
          }) : [{
            columns: [
              formatDate(freshPayment.payment_date),
              'Payment',
              'Unallocated payment received',
              'Not allocated',
              formatMoney(freshPayment.unallocated_amount, freshPayment.currency_code),
            ],
          }],
        },
        totals: [
          ['Payment', formatMoney(freshPayment.amount, freshPayment.currency_code)],
          ['Allocated', formatMoney(freshPayment.allocated_amount, freshPayment.currency_code)],
          ['Unallocated', formatMoney(freshPayment.unallocated_amount, freshPayment.currency_code)],
        ],
        footer: 'Receipt generated by AlliDesk from the recorded payment and allocation history.',
      }, getSafePdfFilename(`receipt-${receipt.receipt_number}`))
      await uploadGeneratedPdf(file, 'receipt_pdf', {
        patientId: freshPayment.patient_id,
        paymentId: freshPayment.id,
        metadata: {
          document_type: 'receipt_pdf',
          payment_id: freshPayment.id,
          receipt_id: receipt.id,
          receipt_number: receipt.receipt_number,
          generated_from: 'finance_workspace',
        },
      })
      await refreshFinanceState()
      setSelectedPaymentId(freshPayment.id)
      setSuccessMessage(`Receipt PDF generated for ${receipt.receipt_number}.`)
    } catch (error) {
      setActionError(getFriendlyFinanceError(error, 'Receipt PDF could not be generated.'))
    } finally {
      setDocumentActionId('')
    }
  }

  const generateStatementPdf = async (account: FinancialAccountRow) => {
    if (!canManageFinance || saving || documentActionId) return
    setDocumentActionId(`statement:${account.id}`)
    setActionError('')
    setSuccessMessage('')
    try {
      const accountInvoices = invoices
        .filter((invoice) => (
          ((account.patient_id && invoice.patient_id === account.patient_id)
          || (account.responsible_party_id && invoice.responsible_party_id === account.responsible_party_id))
          && !['draft', 'review_required', 'ready_to_confirm', 'cancelled', 'voided'].includes(invoice.invoice_status)
        ))
        .sort((a, b) => a.invoice_date.localeCompare(b.invoice_date))
      const accountPayments = payments
        .filter((payment) => payment.financial_account_id === account.id && payment.payment_status !== 'reversed')
        .sort((a, b) => a.payment_date.localeCompare(b.payment_date))
      const patient = account.patient_id ? patientById.get(account.patient_id) ?? null : null
      const party = account.responsible_party_id ? responsiblePartyById.get(account.responsible_party_id) ?? null : null
      const outstanding = accountInvoices.reduce((total, invoice) => total + Number(invoice.balance_due ?? 0), 0)
      const paid = accountInvoices.reduce((total, invoice) => total + Number(invoice.amount_paid ?? 0), 0)
      const total = accountInvoices.reduce((runningTotal, invoice) => runningTotal + Number(invoice.total_amount ?? 0), 0)
      const file = buildFinancialPdfFile({
        title: 'Patient Statement',
        subtitle: account.account_name,
        documentNumber: `Statement ${new Date().toISOString().slice(0, 10)}`,
        generatedAt: formatDateTime(new Date().toISOString()),
        sections: [
          {
            title: 'Account',
            rows: [
              ['Account', account.account_name],
              ['Responsible party', party?.full_name ?? 'Not set'],
              ['Patient', formatPatientName(patient)],
              ['Currency', account.currency_code],
              ['Status', formatLabel(account.account_status)],
            ],
          },
          {
            title: 'Payment summary',
            rows: [
              ['Invoices included', String(accountInvoices.length)],
              ['Payments recorded', String(accountPayments.length)],
              ['Total invoiced', formatMoney(total, account.currency_code)],
              ['Total paid', formatMoney(paid, account.currency_code)],
              ['Outstanding balance', formatMoney(outstanding, account.currency_code)],
            ],
          },
        ],
        table: {
          headers: ['Date', 'Code', 'Description', 'Status', 'Balance'],
          rows: accountInvoices.length ? accountInvoices.map((invoice) => ({
            columns: [
              formatDate(invoice.invoice_date),
              invoice.invoice_number ?? invoice.draft_reference,
              `Invoice total ${formatMoney(invoice.total_amount, invoice.currency_code)} | paid ${formatMoney(invoice.amount_paid, invoice.currency_code)}`,
              formatLabel(invoice.payment_status),
              formatMoney(invoice.balance_due, invoice.currency_code),
            ],
          })) : [{
            columns: [formatDate(new Date().toISOString()), 'None', 'No issued invoices are currently linked to this account.', 'Clear', formatMoney(0, account.currency_code)],
          }],
        },
        totals: [
          ['Total', formatMoney(total, account.currency_code)],
          ['Paid', formatMoney(paid, account.currency_code)],
          ['Outstanding', formatMoney(outstanding, account.currency_code)],
        ],
        footer: 'Statement generated by AlliDesk from live invoice and payment balances.',
      }, getSafePdfFilename(`statement-${account.account_name}-${new Date().toISOString().slice(0, 10)}`))
      await uploadGeneratedPdf(file, 'statement_pdf', {
        patientId: account.patient_id,
        metadata: {
          document_type: 'statement_pdf',
          financial_account_id: account.id,
          responsible_party_id: account.responsible_party_id,
          statement_date: new Date().toISOString(),
          generated_from: 'finance_workspace',
        },
      })
      await refreshWorkspace()
      setSuccessMessage(`Statement PDF generated for ${account.account_name}.`)
    } catch (error) {
      setActionError(getFriendlyFinanceError(error, 'Statement PDF could not be generated.'))
    } finally {
      setDocumentActionId('')
    }
  }

  const validateAccountContext = (accountId: string, patientId: string, responsiblePartyId: string) => {
    if (!accountId) return ''
    const account = financialAccountById.get(accountId)
    if (!account) return 'Selected financial account is no longer available.'
    if (account.account_status !== 'active') return 'Selected financial account is not active.'
    if (account.patient_id && patientId && account.patient_id !== patientId) return 'Selected financial account belongs to a different patient.'
    if (account.responsible_party_id && responsiblePartyId && account.responsible_party_id !== responsiblePartyId) return 'Selected financial account belongs to a different responsible party.'
    return ''
  }

  const validateAllocationSet = async (allocations: AllocationDraft[], currencyCode: string, availableAmount: number, paymentId?: string) => {
    const allocationPayload = getAllocationJson(allocations)
    if (!allocationPayload.length) return { error: '', allocations: allocationPayload }
    const freshInvoices = await loadFreshInvoices(allocationPayload.map((allocation) => allocation.invoice_id))
    const seenKeys = new Set<string>()
    let runningTotal = 0

    for (const allocation of allocationPayload) {
      const invoice = freshInvoices.get(allocation.invoice_id)
      if (!invoice) return { error: 'One of the selected invoices is no longer available.', allocations: allocationPayload }
      if (!payableInvoiceStatuses.includes(invoice.invoice_status)) return { error: `${getInvoiceDisplay(invoice)} is not eligible for payment allocation.`, allocations: allocationPayload }
      if (Number(invoice.balance_due ?? 0) <= 0) return { error: `${getInvoiceDisplay(invoice)} has no outstanding balance.`, allocations: allocationPayload }
      if (invoice.currency_code !== currencyCode) return { error: `${getInvoiceDisplay(invoice)} uses ${invoice.currency_code}, which does not match this payment currency.`, allocations: allocationPayload }
      if (allocation.amount > Number(invoice.balance_due ?? 0)) return { error: `Allocation for ${getInvoiceDisplay(invoice)} exceeds the current invoice balance.`, allocations: allocationPayload }
      if (paymentId) {
        const key = getActiveAllocationKey(paymentId, invoice.id)
        if (seenKeys.has(key)) return { error: `Duplicate allocation entry for ${getInvoiceDisplay(invoice)}.`, allocations: allocationPayload }
        if (paymentAllocations.some((existing) => existing.payment_id === paymentId && existing.invoice_id === invoice.id && existing.allocation_status === 'active')) {
          return { error: `${getInvoiceDisplay(invoice)} already has an active allocation from this payment.`, allocations: allocationPayload }
        }
        seenKeys.add(key)
      }
      runningTotal += allocation.amount
    }

    if (runningTotal > availableAmount) return { error: 'Allocation total exceeds the available payment amount.', allocations: allocationPayload }
    return { error: '', allocations: allocationPayload }
  }

  const createDraftFromSession = async (sessionId: string) => {
    if (!supabase || !canManageFinance || saving) return
    setSaving(true)
    setActionError('')
    setSuccessMessage('')
    try {
      const sourceSession = sessions.find((session) => session.id === sessionId)
      if (!sourceSession || sourceSession.session_status !== 'completed') throw new Error('Only completed sessions can create draft invoices.')
      if (invoiceBySessionId.has(sessionId)) {
        const existingInvoice = invoiceBySessionId.get(sessionId)
        if (existingInvoice) {
          setSelectedInvoiceId(existingInvoice.id)
          setSuccessMessage('Existing draft invoice opened.')
          return
        }
      }
      const result = await supabase.rpc('create_draft_invoice_from_session', { target_session_id: sessionId })
      if (result.error) throw result.error
      const row = result.data?.[0]
      if (!row?.invoice_id) throw new Error('Draft invoice was not returned by Supabase.')
      await refreshWorkspace()
      setSelectedInvoiceId(row.invoice_id)
      setSuccessMessage(row.created_invoice ? 'Draft invoice created from completed session.' : 'Existing draft invoice opened.')
    } catch (error) {
      setActionError(getFriendlyFinanceError(error, 'Draft invoice could not be created.'))
    } finally {
      setSaving(false)
    }
  }

  const saveInvoiceDraft = async () => {
    if (!supabase || !activeTenant?.id || !selectedInvoiceDetail || !selectedIsEditable || saving) return
    const invoice = selectedInvoiceDetail.invoice
    const paymentTerms = Math.max(0, Math.round(toNumber(invoiceForm.payment_terms_days, invoice.payment_terms_days)))
    if (!invoiceForm.due_date) {
      setActionError('Add a due date before saving the draft invoice.')
      return
    }
    if (!invoiceForm.patient_full_name.trim()) {
      setActionError('Recipient snapshot requires a patient name.')
      return
    }
    setSaving(true)
    setActionError('')
    setSuccessMessage('')
    try {
      const freshInvoice = await loadFreshInvoice(invoice.id)
      if (freshInvoice.updated_at !== invoice.updated_at || freshInvoice.invoice_status !== invoice.invoice_status) {
        await refreshSelectedInvoice(invoice.id)
        throw new Error('This invoice changed while you were reviewing it. The latest invoice has been loaded; please review before saving again.')
      }
      if (immutableStatuses.includes(freshInvoice.invoice_status)) throw new Error('Confirmed, cancelled or voided invoices cannot be edited.')
      if (!hasMeaningfulInvoiceChanges(selectedInvoiceDetail, invoiceForm)) {
        setSuccessMessage('No draft detail changes to save.')
        return
      }
      const metadata = {
        ...(invoice.metadata && typeof invoice.metadata === 'object' && !Array.isArray(invoice.metadata) ? invoice.metadata : {}),
        invoice_notes: invoiceForm.invoice_notes.trim(),
      } satisfies Json

      const invoicePayload: InvoiceUpdate = {
        due_date: invoiceForm.due_date,
        payment_terms_days: paymentTerms,
        metadata,
        manually_edited: true,
        manual_edit_reason: invoiceForm.manual_edit_reason.trim() || 'Draft invoice review',
        updated_by_profile_id: profile?.id ?? null,
      }

      const invoiceResult = await supabase.from('invoices').update(invoicePayload).eq('id', invoice.id).eq('tenant_id', activeTenant.id)
      if (invoiceResult.error) throw invoiceResult.error

      if (selectedInvoiceDetail.partySnapshot) {
        const partyPayload: InvoicePartySnapshotUpdate = {
          patient_full_name: invoiceForm.patient_full_name.trim(),
          responsible_party_name: invoiceForm.responsible_party_name.trim() || null,
          relationship_to_patient: invoiceForm.relationship_to_patient.trim() || null,
          billing_email: invoiceForm.billing_email.trim() || null,
          billing_phone: invoiceForm.billing_phone.trim() || null,
          billing_address: parseAddress(invoiceForm.billing_address),
          organisation_name: invoiceForm.organisation_name.trim() || null,
          updated_by_profile_id: profile?.id ?? null,
        }
        const partyResult = await supabase.from('invoice_party_snapshots').update(partyPayload).eq('id', selectedInvoiceDetail.partySnapshot.id).eq('tenant_id', activeTenant.id)
        if (partyResult.error) throw partyResult.error
      }

      if (selectedInvoiceDetail.issuerSnapshot) {
        const issuerPayload: InvoiceIssuerSnapshotUpdate = {
          practice_trading_name: invoiceForm.practice_name.trim() || null,
          practice_email: invoiceForm.practice_email.trim() || null,
          practice_phone: invoiceForm.practice_phone.trim() || null,
          therapist_name: invoiceForm.therapist_name.trim() || null,
          therapist_practice_number: invoiceForm.therapist_practice_number.trim() || null,
          payment_instructions: invoiceForm.payment_instructions.trim() || null,
          invoice_footer: invoiceForm.invoice_footer.trim() || null,
          payment_terms_days: paymentTerms,
          updated_by_profile_id: profile?.id ?? null,
        }
        const issuerResult = await supabase.from('invoice_issuer_snapshots').update(issuerPayload).eq('id', selectedInvoiceDetail.issuerSnapshot.id).eq('tenant_id', activeTenant.id)
        if (issuerResult.error) throw issuerResult.error
      }

      const historyPayload: InvoiceStatusHistoryInsert = {
        tenant_id: activeTenant.id,
        invoice_id: invoice.id,
        session_id: invoice.session_id,
        booking_id: invoice.booking_id,
        patient_id: invoice.patient_id,
        from_status: invoice.invoice_status,
        to_status: invoice.invoice_status,
        event_type: 'draft_invoice_updated',
        event_reason: invoiceForm.manual_edit_reason.trim() || 'Draft invoice reviewed',
        created_by_profile_id: profile?.id ?? null,
      }
      const historyResult = await supabase.from('invoice_status_history').insert(historyPayload)
      if (historyResult.error) throw historyResult.error

      await refreshSelectedInvoice(invoice.id)
      setSuccessMessage('Draft invoice saved. Totals remain database-authoritative.')
    } catch (error) {
      setActionError(getFriendlyFinanceError(error, 'Draft invoice could not be saved.'))
    } finally {
      setSaving(false)
    }
  }

  const saveLineDraft = async (draft: LineDraft) => {
    if (!supabase || !activeTenant?.id || !selectedInvoiceDetail || !selectedIsEditable || saving) return
    const existingLine = draft.id ? selectedInvoiceDetail.lines.find((line) => line.id === draft.id) : undefined
    if (draft.id && !hasMeaningfulLineChanges(existingLine, draft)) {
      setSuccessMessage('No invoice line changes to save.')
      setActionError('')
      return
    }
    const validationMessage = validateLineDraft(draft)
    if (validationMessage) {
      setActionError(validationMessage)
      return
    }
    setSaving(true)
    setActionError('')
    setSuccessMessage('')
    try {
      const freshInvoice = await loadFreshInvoice(selectedInvoiceDetail.invoice.id)
      if (freshInvoice.updated_at !== selectedInvoiceDetail.invoice.updated_at || freshInvoice.invoice_status !== selectedInvoiceDetail.invoice.invoice_status) {
        await refreshSelectedInvoice(selectedInvoiceDetail.invoice.id)
        throw new Error('This invoice changed while you were editing a line. The latest invoice has been loaded; please review before saving again.')
      }
      if (immutableStatuses.includes(freshInvoice.invoice_status)) throw new Error('Confirmed, cancelled or voided invoices cannot be edited.')
      const commonPayload = {
        tenant_id: activeTenant.id,
        invoice_id: selectedInvoiceDetail.invoice.id,
        service_date: draft.service_date || null,
        procedure_name: draft.procedure_name.trim(),
        procedure_code: draft.procedure_code.trim() || null,
        description: draft.description.trim() || null,
        icd10_code: draft.icd10_code.trim() || null,
        quantity: toNumber(draft.quantity, 1),
        unit_price: toMoneyNumber(draft.unit_price),
        discount_amount: toMoneyNumber(draft.discount_amount),
        adjustment_amount: toMoneyNumber(draft.adjustment_amount),
        tax_rate: toNumber(draft.tax_rate),
        line_order: Math.max(1, Math.round(toNumber(draft.line_order, selectedInvoiceDetail.lines.length + 1))),
        differs_from_source: true,
        change_reason: draft.change_reason.trim() || 'Draft invoice review',
        updated_by_profile_id: profile?.id ?? null,
      }

      const result = draft.id
        ? await supabase.from('invoice_lines').update(commonPayload satisfies InvoiceLineUpdate).eq('id', draft.id).eq('tenant_id', activeTenant.id)
        : await supabase.from('invoice_lines').insert({
            ...commonPayload,
            line_type: 'manual',
            currency_code: selectedInvoiceDetail.invoice.currency_code,
            created_by_profile_id: profile?.id ?? null,
          } satisfies InvoiceLineInsert)
      if (result.error) throw result.error

      await refreshSelectedInvoice(selectedInvoiceDetail.invoice.id)
      setSuccessMessage('Invoice line saved and totals refreshed from the database.')
    } catch (error) {
      setActionError(getFriendlyFinanceError(error, 'Invoice line could not be saved.'))
    } finally {
      setSaving(false)
    }
  }

  const removeLineDraft = async (draft: LineDraft) => {
    if (!supabase || !activeTenant?.id || !selectedInvoiceDetail || !selectedIsEditable || saving) return
    if (!draft.id) {
      setLineDrafts((current) => current.filter((item) => item !== draft))
      return
    }
    setSaving(true)
    setActionError('')
    setSuccessMessage('')
    try {
      const freshInvoice = await loadFreshInvoice(selectedInvoiceDetail.invoice.id)
      if (freshInvoice.updated_at !== selectedInvoiceDetail.invoice.updated_at || freshInvoice.invoice_status !== selectedInvoiceDetail.invoice.invoice_status) {
        await refreshSelectedInvoice(selectedInvoiceDetail.invoice.id)
        throw new Error('This invoice changed while you were removing a line. The latest invoice has been loaded; please review before saving again.')
      }
      if (immutableStatuses.includes(freshInvoice.invoice_status)) throw new Error('Confirmed, cancelled or voided invoices cannot be edited.')
      const result = await supabase.rpc('soft_delete_invoice_line', {
        p_invoice_line_id: draft.id,
        p_change_reason: draft.change_reason.trim() || 'Draft invoice line removed',
      })
      if (result.error) throw result.error
      await refreshSelectedInvoice(selectedInvoiceDetail.invoice.id)
      setSuccessMessage('Invoice line removed from the draft and totals refreshed.')
    } catch (error) {
      setActionError(getFriendlyFinanceError(error, 'Invoice line could not be removed.'))
    } finally {
      setSaving(false)
    }
  }

  const markInvoiceReadyToConfirm = async () => {
    if (!supabase || !selectedInvoice || !canManageFinance || saving) return
    setSaving(true)
    setActionError('')
    setSuccessMessage('')
    try {
      const freshInvoice = await loadFreshInvoice(selectedInvoice.id)
      if (freshInvoice.updated_at !== selectedInvoice.updated_at || freshInvoice.invoice_status !== selectedInvoice.invoice_status) {
        await refreshSelectedInvoice(selectedInvoice.id)
        throw new Error('This invoice changed before review. The latest invoice has been loaded; please review again.')
      }
      if (freshInvoice.invoice_status !== 'review_required') {
        throw new Error('Only review-required invoices can be marked ready to confirm.')
      }
      const result = await supabase.rpc('resolve_invoice_review', { p_invoice_id: selectedInvoice.id })
      if (result.error) throw result.error
      const row = result.data?.[0]
      if (!row?.invoice_id || row.invoice_status !== 'ready_to_confirm') {
        await refreshSelectedInvoice(selectedInvoice.id)
        throw new Error(row?.review_required_reason || 'The invoice is still waiting for billing or banking details.')
      }
      await refreshSelectedInvoice(row.invoice_id)
      setSuccessMessage('Invoice marked ready to confirm.')
    } catch (error) {
      setActionError(getFriendlyFinanceError(error, 'Invoice review could not be completed.'))
    } finally {
      setSaving(false)
    }
  }

  const voidSelectedInvoice = async () => {
    if (!supabase || !selectedInvoice || !canManageFinance || saving) return
    setSaving(true)
    setActionError('')
    setSuccessMessage('')
    try {
      const freshInvoice = await loadFreshInvoice(selectedInvoice.id)
      if (freshInvoice.updated_at !== selectedInvoice.updated_at || freshInvoice.invoice_status !== selectedInvoice.invoice_status) {
        await refreshSelectedInvoice(selectedInvoice.id)
        throw new Error('This invoice changed before voiding. The latest invoice has been loaded; please review and try again.')
      }
      if (!voidableStatuses.includes(freshInvoice.invoice_status)) throw new Error('This invoice cannot be voided in its current status.')
      if (Number(freshInvoice.amount_paid ?? 0) > 0 || selectedInvoicePaymentRows.length > 0) {
        throw new Error('Reverse payments before voiding this invoice.')
      }
      const result = await supabase.rpc('void_invoice', {
        p_invoice_id: selectedInvoice.id,
        p_reason: voidReason.trim() || undefined,
      })
      if (result.error) throw result.error
      const row = result.data?.[0]
      if (!row?.invoice_id || row.invoice_status !== 'voided') {
        await refreshSelectedInvoice(selectedInvoice.id)
        throw new Error('The invoice was not returned as voided. Please refresh and review its current status.')
      }
      await refreshFinanceState(row.invoice_id)
      setVoidDialogOpen(false)
      setVoidReason('')
      setSuccessMessage(row.voided_invoice ? 'Invoice voided.' : 'Invoice was already voided.')
    } catch (error) {
      setActionError(getFriendlyFinanceError(error, 'Invoice could not be voided.'))
    } finally {
      setSaving(false)
    }
  }

  const confirmInvoice = async () => {
    if (!supabase || !selectedInvoice || !canManageFinance || saving) return
    const validationMessage = validateReadyToConfirm(selectedInvoiceDetail, invoiceForm, lineDrafts)
    if (validationMessage) {
      setActionError(validationMessage)
      return
    }
    setSaving(true)
    setActionError('')
    setSuccessMessage('')
    try {
      const freshInvoice = await loadFreshInvoice(selectedInvoice.id)
      if (freshInvoice.updated_at !== selectedInvoice.updated_at || freshInvoice.invoice_status !== selectedInvoice.invoice_status) {
        await refreshSelectedInvoice(selectedInvoice.id)
        throw new Error('This invoice changed before confirmation. The latest invoice has been loaded; please review and confirm again.')
      }
      if (!confirmableStatuses.includes(freshInvoice.invoice_status)) throw new Error('Only draft or ready-to-confirm invoices can be confirmed.')
      if (freshInvoice.reconciliation_required) throw new Error('Invoice requires reconciliation before confirmation.')
      const result = await supabase.rpc('confirm_invoice', { target_invoice_id: selectedInvoice.id })
      if (result.error) throw result.error
      const row = result.data?.[0]
      if (!row?.invoice_id) throw new Error('Invoice confirmation did not return an invoice.')
      const confirmedInvoice = await loadFreshInvoice(row.invoice_id)
      if (!confirmedInvoice.invoice_number || confirmedInvoice.invoice_status !== 'confirmed') {
        await refreshSelectedInvoice(row.invoice_id)
        throw new Error('The invoice confirmation response was received, but the invoice is not confirmed yet. Please refresh and review the invoice status.')
      }
      await refreshSelectedInvoice(row.invoice_id)
      setConfirmReviewOpen(false)
      setSuccessMessage(row.confirmed_invoice ? `Invoice confirmed as ${row.invoice_number}.` : `Invoice already confirmed as ${row.invoice_number}.`)
    } catch (error) {
      setActionError(getFriendlyFinanceError(error, 'Invoice could not be confirmed.'))
    } finally {
      setSaving(false)
    }
  }

  const shareSelectedInvoice = async () => {
    if (!supabase || !selectedInvoice || !canManageFinance || saving) return
    if (!shareableInvoiceStatuses.includes(selectedInvoice.invoice_status)) {
      setActionError('Confirm the invoice before sharing it.')
      return
    }
    if (selectedInvoice.reconciliation_required) {
      setActionError('Resolve invoice reconciliation before issuing this invoice.')
      return
    }
    setSaving(true)
    setActionError('')
    setSuccessMessage('')
    try {
      const freshInvoice = await loadFreshInvoice(selectedInvoice.id)
      if (freshInvoice.updated_at !== selectedInvoice.updated_at || freshInvoice.invoice_status !== selectedInvoice.invoice_status) {
        await refreshSelectedInvoice(selectedInvoice.id)
        throw new Error('This invoice changed before issuing. The latest invoice has been loaded; please review and issue again.')
      }
      const result = await supabase.rpc('issue_invoice', { target_invoice_id: selectedInvoice.id })
      if (result.error) throw result.error
      const row = result.data?.[0]
      if (!row?.invoice_id) throw new Error('Invoice issuing did not return an invoice.')
      const issuedInvoice = await loadFreshInvoice(row.invoice_id)
      if (!issuedInvoice.issued_at || !['issued', 'awaiting_payment', 'partially_paid', 'paid', 'overdue'].includes(issuedInvoice.invoice_status)) {
        await refreshSelectedInvoice(row.invoice_id)
        throw new Error('The invoice was not returned in an issued payment state. Please refresh and review before continuing.')
      }
      await refreshFinanceState(row.invoice_id)
      setSuccessMessage(row.issued_invoice
        ? 'Invoice shared to Patient Link and added to the patient history.'
        : 'Invoice is already shared in Patient Link and the patient history.')
    } catch (error) {
      setActionError(getFriendlyFinanceError(error, 'Invoice could not be shared.'))
    } finally {
      setSaving(false)
    }
  }

  const openPaymentFormForInvoice = (invoice: InvoiceRow) => {
    const patient = patientById.get(invoice.patient_id) ?? null
    const party = invoice.responsible_party_id ? responsiblePartyById.get(invoice.responsible_party_id) ?? null : null
    const account = financialAccounts.find((item) => (
      (invoice.responsible_party_id && item.responsible_party_id === invoice.responsible_party_id)
      || item.patient_id === invoice.patient_id
    ))
    setPaymentForm({
      ...getEmptyPaymentForm(invoice, patient, party),
      financial_account_id: account?.id ?? '',
    })
    setPaymentProofFile(null)
    setShowPaymentForm(false)
    setInvoicePaymentOpen(true)
    setActionError('')
    setSuccessMessage('')
  }

  const closeInvoicePayment = () => {
    if (saving) return
    setInvoicePaymentOpen(false)
    setPaymentProofFile(null)
    setPaymentForm(getEmptyPaymentForm(null))
  }

  const updateInvoicePaymentAmount = (value: string) => {
    const amount = toMoneyNumber(value)
    const balanceDue = Number(selectedInvoice?.balance_due ?? 0)
    const allocatedAmount = Math.min(amount, balanceDue)
    setPaymentForm((current) => ({
      ...current,
      amount: value,
      allocations: current.primary_invoice_id
        ? [{ invoice_id: current.primary_invoice_id, amount: allocatedAmount > 0 ? String(allocatedAmount) : '' }]
        : [],
    }))
  }

  const addPaymentAllocationDraft = () => {
    setPaymentForm((current) => ({
      ...current,
      allocations: [...current.allocations, { invoice_id: '', amount: '' }],
    }))
  }

  const updatePaymentAllocationDraft = (index: number, field: keyof AllocationDraft, value: string) => {
    setPaymentForm((current) => ({
      ...current,
      allocations: current.allocations.map((allocation, allocationIndex) => allocationIndex === index ? { ...allocation, [field]: value } : allocation),
    }))
  }

  const removePaymentAllocationDraft = (index: number) => {
    setPaymentForm((current) => ({
      ...current,
      allocations: current.allocations.filter((_, allocationIndex) => allocationIndex !== index),
    }))
  }

  const savePayment = async () => {
    if (!supabase || !activeTenant?.id || !canManageFinance || saving) return
    const amount = toMoneyNumber(paymentForm.amount)
    const currencyCode = paymentForm.currency_code.trim().toUpperCase() || 'ZAR'
    if (!paymentForm.payer_name.trim()) {
      setActionError('Payer name is required.')
      return
    }
    if (amount <= 0) {
      setActionError('Payment amount must be greater than zero.')
      return
    }
    if (!paymentForm.payment_date) {
      setActionError('Payment date is required.')
      return
    }
    if (!isValidIsoDate(paymentForm.payment_date)) {
      setActionError('Payment date must be a valid date.')
      return
    }
    if (paymentForm.payment_date > getLocalIsoDate()) {
      setActionError('Payment date cannot be in the future.')
      return
    }
    if (!paymentMethodOptions.includes(paymentForm.payment_method)) {
      setActionError('Choose a valid payment method.')
      return
    }
    if (paymentReferenceRequiredMethods.includes(paymentForm.payment_method) && !paymentForm.payment_reference.trim() && !paymentForm.external_transaction_reference.trim()) {
      setActionError('This payment method requires a payment reference or external transaction reference.')
      return
    }
    if (currencyCode.length !== 3) {
      setActionError('Payment currency must be a valid three-letter code.')
      return
    }
    if (paymentProofFile && !['application/pdf', 'image/jpeg', 'image/png'].includes(paymentProofFile.type)) {
      setActionError('Proof of payment must be a PDF, JPG or PNG file.')
      return
    }
    if (paymentProofFile && paymentProofFile.size > 15 * 1024 * 1024) {
      setActionError('Proof of payment must be 15 MB or smaller.')
      return
    }
    const contextError = validateAccountContext(paymentForm.financial_account_id, paymentForm.patient_id, paymentForm.responsible_party_id)
    if (contextError) {
      setActionError(contextError)
      return
    }
    setSaving(true)
    setActionError('')
    setSuccessMessage('')
    try {
      const duplicateExternalReference = paymentForm.external_transaction_reference.trim()
        ? payments.some((payment) => (
            payment.external_transaction_reference === paymentForm.external_transaction_reference.trim()
            && payment.payment_status !== 'reversed'
          ))
        : false
      if (duplicateExternalReference) throw new Error('This external transaction reference has already been recorded.')

      const validation = await validateAllocationSet(paymentForm.allocations, currencyCode, amount)
      if (validation.error) throw new Error(validation.error)

      const result = await supabase.rpc('record_payment', {
        target_tenant_id: activeTenant.id,
        financial_account_id_input: (paymentForm.financial_account_id || null) as unknown as string,
        patient_id_input: (paymentForm.patient_id || null) as unknown as string,
        responsible_party_id_input: (paymentForm.responsible_party_id || null) as unknown as string,
        primary_invoice_id_input: (paymentForm.primary_invoice_id || null) as unknown as string,
        payer_name_input: paymentForm.payer_name.trim(),
        payment_date_input: paymentForm.payment_date,
        amount_input: amount,
        currency_code_input: currencyCode,
        payment_method_input: paymentForm.payment_method,
        payment_reference_input: paymentForm.payment_reference.trim() || undefined,
        external_transaction_reference_input: paymentForm.external_transaction_reference.trim() || undefined,
        bank_account_id_input: undefined,
        therapist_profile_id_input: undefined,
        practice_location_id_input: undefined,
        notes_input: paymentForm.notes.trim() || undefined,
        allocations_input: validation.allocations as Json,
      })
      if (result.error) throw result.error
      const row = result.data?.[0]
      if (!row?.payment_id) throw new Error('Payment recording did not return a payment.')
      const verifiedPayment = await loadFreshPayment(row.payment_id)
      if (verifiedPayment.payment_status !== row.payment_status) throw new Error('Payment was recorded, but the reloaded payment status did not match the RPC result. Please refresh and review before continuing.')
      if (Number(verifiedPayment.amount) !== amount) throw new Error('Payment was recorded, but the reloaded amount did not match the submitted amount. Please review the payment before continuing.')
      let proofUploadError = ''
      if (paymentProofFile) {
        try {
          await uploadDocumentFile(supabase, {
            tenantId: activeTenant.id,
            bucketId: 'clinical-attachments',
            documentCategory: 'proof_of_payment',
            file: paymentProofFile,
            patientId: verifiedPayment.patient_id,
            paymentId: verifiedPayment.id,
            sharingScope: 'internal',
            metadata: {
              document_type: 'proof_of_payment',
              payment_id: verifiedPayment.id,
              invoice_id: paymentForm.primary_invoice_id || null,
              uploaded_from: 'invoice_payment',
            },
          })
        } catch (error) {
          proofUploadError = getFriendlyFinanceError(error, 'the proof of payment could not be uploaded')
        }
      }
      await refreshFinanceState(paymentForm.primary_invoice_id || selectedInvoiceId)
      const refreshedInvoice = paymentForm.primary_invoice_id
        ? await loadFreshInvoice(paymentForm.primary_invoice_id)
        : null
      setSelectedPaymentId(row.payment_id)
      setShowPaymentForm(false)
      setInvoicePaymentOpen(false)
      setPaymentProofFile(null)
      setPaymentForm(getEmptyPaymentForm(null))
      const remainingBalance = Number(refreshedInvoice?.balance_due ?? 0)
      const paymentResult = remainingBalance > 0
        ? ` Short payment recorded; ${formatMoney(remainingBalance, refreshedInvoice?.currency_code ?? currencyCode)} remains outstanding.`
        : ' The invoice is paid in full.'
      if (proofUploadError) {
        setActionError(`Payment was recorded successfully, but ${proofUploadError}.`)
      } else {
        setSuccessMessage(`Payment recorded.${paymentResult}${paymentProofFile ? ' Proof of payment uploaded.' : ''}`)
      }
    } catch (error) {
      setActionError(getFriendlyFinanceError(error, 'Payment could not be recorded.'))
    } finally {
      setSaving(false)
    }
  }

  const addAllocationDraft = () => {
    setAllocationDrafts((current) => [...current, { invoice_id: '', amount: '' }])
  }

  const updateAllocationDraft = (index: number, field: keyof AllocationDraft, value: string) => {
    setAllocationDrafts((current) => current.map((allocation, allocationIndex) => allocationIndex === index ? { ...allocation, [field]: value } : allocation))
  }

  const removeAllocationDraft = (index: number) => {
    setAllocationDrafts((current) => current.filter((_, allocationIndex) => allocationIndex !== index))
  }

  const allocateSelectedPayment = async () => {
    if (!supabase || !selectedPayment || !canManageFinance || saving) return
    if (selectedPayment.payment_status === 'reversed') {
      setActionError('Reversed payments cannot receive allocations.')
      return
    }
    setSaving(true)
    setActionError('')
    setSuccessMessage('')
    try {
      const freshPayment = await loadFreshPayment(selectedPayment.id)
      if (freshPayment.updated_at !== selectedPayment.updated_at || freshPayment.payment_status !== selectedPayment.payment_status || Number(freshPayment.unallocated_amount) !== Number(selectedPayment.unallocated_amount)) {
        await refreshFinanceState()
        throw new Error('This payment changed while you were reviewing it. The latest payment has been loaded; please review before allocating again.')
      }
      const validation = await validateAllocationSet(allocationDrafts, freshPayment.currency_code, Number(freshPayment.unallocated_amount), freshPayment.id)
      if (!validation.allocations.length) throw new Error('Add at least one invoice allocation.')
      if (validation.error) throw new Error(validation.error)
      const result = await supabase.rpc('allocate_payment', {
        target_payment_id: selectedPayment.id,
        allocations: validation.allocations as Json,
      })
      if (result.error) throw result.error
      const row = result.data?.[0]
      if (!row?.payment_id) throw new Error('Payment allocation did not return a payment.')
      const verifiedPayment = await loadFreshPayment(row.payment_id)
      if (verifiedPayment.payment_status !== row.payment_status || Number(verifiedPayment.unallocated_amount) !== Number(row.unallocated_amount)) {
        throw new Error('Payment allocation completed, but the reloaded payment status or balance did not match the RPC result. Please refresh and review.')
      }
      await refreshFinanceState()
      setAllocationDrafts([])
      setSuccessMessage(`Payment allocation saved. Status: ${formatLabel(row.payment_status)}.`)
    } catch (error) {
      setActionError(getFriendlyFinanceError(error, 'Payment could not be allocated.'))
    } finally {
      setSaving(false)
    }
  }

  const reverseSelectedPayment = async () => {
    if (!supabase || !selectedPayment || !canManageFinance || saving) return
    if (selectedPayment.payment_status === 'reversed') {
      setActionError('This payment has already been reversed.')
      return
    }
    if (!reversalReason.trim()) {
      setActionError('A reversal reason is required.')
      return
    }
    const confirmed = window.confirm('Reverse this payment and all active allocations? This keeps an auditable reversal history.')
    if (!confirmed) return
    setSaving(true)
    setActionError('')
    setSuccessMessage('')
    try {
      const freshPayment = await loadFreshPayment(selectedPayment.id)
      if (freshPayment.updated_at !== selectedPayment.updated_at || freshPayment.payment_status !== selectedPayment.payment_status) {
        await refreshFinanceState()
        throw new Error('This payment changed while you were reviewing it. The latest payment has been loaded; please review before reversing again.')
      }
      const result = await supabase.rpc('reverse_payment', {
        target_payment_id: selectedPayment.id,
        reversal_reason_input: reversalReason.trim(),
      })
      if (result.error) throw result.error
      const row = result.data?.[0]
      if (!row?.payment_id) throw new Error('Payment reversal did not return a payment.')
      const verifiedPayment = await loadFreshPayment(row.payment_id)
      if (verifiedPayment.payment_status !== 'reversed' || !verifiedPayment.reversed_at) throw new Error('Payment reversal returned, but the payment was not verified as reversed. Please refresh and review.')
      await refreshFinanceState()
      setReversalReason('')
      setSuccessMessage(row.reversed_payment ? 'Payment reversed and affected invoice balances refreshed.' : 'Payment was already reversed.')
    } catch (error) {
      setActionError(getFriendlyFinanceError(error, 'Payment could not be reversed.'))
    } finally {
      setSaving(false)
    }
  }

  const addManualLine = () => {
    setLineDrafts((current) => [...current, getInitialLineDraft(undefined, current.length + 1)])
  }

  const updateLineDraft = (index: number, field: keyof LineDraft, value: string) => {
    setLineDrafts((current) => current.map((draft, draftIndex) => draftIndex === index ? { ...draft, [field]: value } : draft))
  }

  if (loading) return <LoadingState title="Loading finance workspace" description="Preparing invoices, draft queue and billing context." />
  if (loadError) return <ErrorState description={loadError} actions={<Button variant="secondary" onClick={refreshWorkspace}>Try again</Button>} />
  if (!canViewFinance) return <ErrorState title="Finance access required" description="Your current role cannot view invoice records." />

  return (
    <div className="finance-workspace">
      {(actionError || successMessage) && (
        <div className={`finance-message ${actionError ? 'error' : 'success'}`}>
          {actionError || successMessage}
        </div>
      )}

      {!embeddedPatientAccountId && <div className="page-toolbar finance-toolbar-row">
        <div className="segmented finance-tabs" role="tablist" aria-label="Finance workspace sections">
          {(['invoices', 'accounts'] satisfies FinanceSection[]).map((section) => (
            <button
              key={section}
              type="button"
              className={activeSection === section ? 'active' : ''}
              role="tab"
              aria-selected={activeSection === section}
              onClick={() => setActiveSection(section)}
            >
              {section === 'accounts' ? 'Patient Accounts' : formatLabel(section)}
            </button>
          ))}
        </div>
        <Button variant="secondary" onClick={refreshWorkspace} disabled={saving}>Refresh</Button>
      </div>}

      {activeSection === 'invoices' && (
      <div className="finance-grid">
        <div className="finance-left-column">
          <section className="finance-invoice-browser" aria-labelledby="finance-invoices-heading">
            <div className="finance-invoice-browser-header">
              <h3 id="finance-invoices-heading">Invoices</h3>
              <span className="finance-invoice-count" aria-label={`${filteredInvoices.length} invoices`}>{filteredInvoices.length}</span>
            </div>
            <div className="finance-filters finance-invoice-filters">
              <PatientFilterCombobox
                patients={patients}
                selectedPatientId={invoicePatientFilter}
                ariaLabel="Filter invoices by patient"
                onSelect={setInvoicePatientFilter}
              />
              <label>
                <span>Date</span>
                <select value={invoiceDateFilter} onChange={(event) => setInvoiceDateFilter(event.target.value as InvoiceDateFilter)}>
                  <option value="all">All dates</option>
                  <option value="last_week">Last week</option>
                  <option value="last_month">Last month</option>
                  <option value="custom">Custom date range</option>
                </select>
              </label>
              <label>
                <span>Payment</span>
                <select value={invoicePaymentFilter} onChange={(event) => setInvoicePaymentFilter(event.target.value as InvoicePaymentFilter)}>
                  <option value="all">All payment states</option>
                  <option value="outstanding">Outstanding</option>
                  <option value="paid">Paid</option>
                  <option value="late">Late</option>
                </select>
              </label>
              {invoiceDateFilter === 'custom' && <label><span>From</span><input type="date" value={customInvoiceStart} onChange={(event) => setCustomInvoiceStart(event.target.value)} /></label>}
              {invoiceDateFilter === 'custom' && <label><span>To</span><input type="date" value={customInvoiceEnd} onChange={(event) => setCustomInvoiceEnd(event.target.value)} /></label>}
            </div>
            <div className="invoice-record-list official-invoice-list">
              {filteredInvoices.length ? filteredInvoices.map((invoice) => {
                const patient = patientById.get(invoice.patient_id)
                const therapist = invoice.therapist_profile_id ? therapistById.get(invoice.therapist_profile_id) : null
                const paymentNotice = getInvoicePaymentNotice(invoice)
                return (
                  <button
                    key={invoice.id}
                    type="button"
                    className={invoice.id === selectedInvoiceId ? 'active' : ''}
                    onClick={() => setSelectedInvoiceId(invoice.id)}
                  >
                    <div>
                      <div className="official-invoice-card-heading">
                        <strong>{formatPatientName(patient)}</strong>
                        {invoice.source_type === 'session' && invoice.session_id && (
                          <span className="official-invoice-type">Session invoice</span>
                        )}
                        {paymentNotice && (
                          <span className={`official-invoice-payment-notice is-${paymentNotice}`}>
                            {paymentNotice === 'paid' ? 'Paid' : paymentNotice === 'late' ? 'Late' : 'Outstanding'}
                          </span>
                        )}
                      </div>
                      <span>{formatDateTime(invoice.confirmed_at ?? invoice.created_at)}</span>
                      <small>{therapist?.display_name ?? 'Therapist not recorded'}</small>
                    </div>
                    <b>{formatMoney(invoice.total_amount, invoice.currency_code)}</b>
                  </button>
                )
              }) : (
                <EmptyState title="No invoices found" description="Adjust the patient or date filter to view draft or confirmed invoices." />
              )}
            </div>
          </section>
        </div>

        <div className="finance-detail-column">
          {!selectedInvoice ? (
            <Card className="finance-panel">
              <EmptyState title="Select an invoice" description="Choose an invoice to view the official document." />
            </Card>
          ) : detailLoading || !selectedInvoiceDetail ? (
            <Card className="finance-panel">
              <LoadingState title="Loading invoice" description="Preparing the invoice workspace." />
            </Card>
          ) : (
            <>
              <div className="finance-actions-row finance-official-invoice-actions">
                <Button variant="secondary" onClick={shareSelectedInvoice} disabled={saving || !canManageFinance || !shareableInvoiceStatuses.includes(selectedInvoice.invoice_status)}>Share Invoice</Button>
                <Button variant="secondary" onClick={() => openPaymentFormForInvoice(selectedInvoice)} disabled={saving || !canManageFinance || !payableInvoiceStatuses.includes(selectedInvoice.invoice_status) || Number(selectedInvoice.balance_due ?? 0) <= 0}>Add Payment</Button>
                <Button variant="secondary" onClick={generateInvoicePdf} disabled={saving || Boolean(documentActionId) || !canManageFinance || !['issued', 'awaiting_payment', 'partially_paid', 'paid', 'overdue'].includes(selectedInvoice.invoice_status)}>
                  {documentActionId === `invoice:${selectedInvoice.id}` ? 'Generating...' : 'Generate PDF'}
                </Button>
                {canManageFinance && selectedInvoice.invoice_status === 'review_required' && (
                  <Button variant="secondary" onClick={() => void markInvoiceReadyToConfirm()} disabled={saving}>
                    Mark Ready to Confirm
                  </Button>
                )}
                {selectedIsEditable && confirmableStatuses.includes(selectedInvoice.invoice_status) && (
                  <Button onClick={() => setConfirmReviewOpen(true)} disabled={saving}>Review and confirm</Button>
                )}
                {canManageFinance && voidableStatuses.includes(selectedInvoice.invoice_status) && (
                  <Button variant="secondary" onClick={() => setVoidDialogOpen(true)} disabled={saving || !selectedInvoiceCanVoid}>
                    Void Invoice
                  </Button>
                )}
              </div>
              {canManageFinance && voidableStatuses.includes(selectedInvoice.invoice_status) && !selectedInvoiceCanVoid && (
                <div className="finance-warning-box">
                  <strong>Voiding blocked</strong>
                  <span>Reverse all payments on this invoice before voiding it.</span>
                </div>
              )}
              {selectedInvoicePaymentRows.length > 0 && (
                <div className="invoice-payment-summary" aria-label="Invoice payments">
                  {selectedInvoicePaymentRows.map(({ allocation, payment, proof }) => (
                    <div className="invoice-payment-summary-row" key={allocation.id}>
                      <span className="invoice-payment-summary-status">Paid</span>
                      <span>{formatDate(payment.payment_date)}</span>
                      <strong>{formatMoney(allocation.allocated_amount, allocation.currency_code)}</strong>
                      {proof ? (
                        <button type="button" onClick={() => openGeneratedDocument(proof)} title={proof.original_filename}>
                          {proof.original_filename}
                        </button>
                      ) : (
                        <span className="invoice-payment-summary-empty">No document uploaded</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
              <OfficialInvoicePreview detail={selectedInvoiceDetail} />
              {selectedInvoice.invoice_status === 'review_required' && (
                <div className="finance-warning-box">
                  <strong>Review required</strong>
                  <span>{selectedInvoice.review_required_reason ?? 'Billing or banking details still need review before this invoice can be confirmed.'}</span>
                </div>
              )}
              {selectedIsEditable && (
                <>
              <Card className="finance-panel">
                <div className="finance-panel-header">
                  <div>
                    <p>Draft review</p>
                    <h3>Recipient, issuer and terms</h3>
                  </div>
                </div>
                <div className="invoice-edit-grid">
                  <label><span>Due date</span><input type="date" value={invoiceForm.due_date} disabled={!selectedIsEditable} onChange={(event) => setInvoiceForm((current) => ({ ...current, due_date: event.target.value }))} /></label>
                  <label><span>Payment terms days</span><input type="number" min="0" value={invoiceForm.payment_terms_days} disabled={!selectedIsEditable} onChange={(event) => setInvoiceForm((current) => ({ ...current, payment_terms_days: event.target.value }))} /></label>
                  <label><span>Patient snapshot</span><input value={invoiceForm.patient_full_name} disabled={!selectedIsEditable} onChange={(event) => setInvoiceForm((current) => ({ ...current, patient_full_name: event.target.value }))} /></label>
                  <label><span>Responsible party snapshot</span><input value={invoiceForm.responsible_party_name} disabled={!selectedIsEditable} onChange={(event) => setInvoiceForm((current) => ({ ...current, responsible_party_name: event.target.value }))} /></label>
                  <label><span>Relationship</span><input value={invoiceForm.relationship_to_patient} disabled={!selectedIsEditable} onChange={(event) => setInvoiceForm((current) => ({ ...current, relationship_to_patient: event.target.value }))} /></label>
                  <label><span>Billing email</span><input type="email" value={invoiceForm.billing_email} disabled={!selectedIsEditable} onChange={(event) => setInvoiceForm((current) => ({ ...current, billing_email: event.target.value }))} /></label>
                  <label><span>Billing phone</span><input value={invoiceForm.billing_phone} disabled={!selectedIsEditable} onChange={(event) => setInvoiceForm((current) => ({ ...current, billing_phone: event.target.value }))} /></label>
                  <label><span>Organisation</span><input value={invoiceForm.organisation_name} disabled={!selectedIsEditable} onChange={(event) => setInvoiceForm((current) => ({ ...current, organisation_name: event.target.value }))} /></label>
                  <label className="wide-field"><span>Billing address snapshot</span><textarea value={invoiceForm.billing_address} disabled={!selectedIsEditable} onChange={(event) => setInvoiceForm((current) => ({ ...current, billing_address: event.target.value }))} /></label>
                  <label><span>Practice display</span><input value={invoiceForm.practice_name} disabled={!selectedIsEditable} onChange={(event) => setInvoiceForm((current) => ({ ...current, practice_name: event.target.value }))} /></label>
                  <label><span>Practice email</span><input type="email" value={invoiceForm.practice_email} disabled={!selectedIsEditable} onChange={(event) => setInvoiceForm((current) => ({ ...current, practice_email: event.target.value }))} /></label>
                  <label><span>Practice phone</span><input value={invoiceForm.practice_phone} disabled={!selectedIsEditable} onChange={(event) => setInvoiceForm((current) => ({ ...current, practice_phone: event.target.value }))} /></label>
                  <label><span>Therapist name</span><input value={invoiceForm.therapist_name} disabled={!selectedIsEditable} onChange={(event) => setInvoiceForm((current) => ({ ...current, therapist_name: event.target.value }))} /></label>
                  <label><span>Therapist practice number</span><input value={invoiceForm.therapist_practice_number} disabled={!selectedIsEditable} onChange={(event) => setInvoiceForm((current) => ({ ...current, therapist_practice_number: event.target.value }))} /></label>
                  <label className="wide-field"><span>Payment instructions</span><textarea value={invoiceForm.payment_instructions} disabled={!selectedIsEditable} onChange={(event) => setInvoiceForm((current) => ({ ...current, payment_instructions: event.target.value }))} /></label>
                  <label className="wide-field"><span>Invoice notes</span><textarea value={invoiceForm.invoice_notes} disabled={!selectedIsEditable} onChange={(event) => setInvoiceForm((current) => ({ ...current, invoice_notes: event.target.value }))} /></label>
                  <label className="wide-field"><span>Draft edit reason</span><input value={invoiceForm.manual_edit_reason} disabled={!selectedIsEditable} onChange={(event) => setInvoiceForm((current) => ({ ...current, manual_edit_reason: event.target.value }))} /></label>
                </div>
                <div className="finance-actions-row">
                  <Button variant="secondary" onClick={saveInvoiceDraft} disabled={saving}>Save draft details</Button>
                  {selectedInvoice.invoice_status === 'review_required' && (
                    <Button variant="secondary" onClick={() => void markInvoiceReadyToConfirm()} disabled={saving}>Mark Ready to Confirm</Button>
                  )}
                  <Button onClick={() => setConfirmReviewOpen(true)} disabled={saving || !confirmableStatuses.includes(selectedInvoice.invoice_status)}>Review and confirm</Button>
                  {canManageFinance && (
                    <Button variant="secondary" onClick={() => setVoidDialogOpen(true)} disabled={saving || !selectedInvoiceCanVoid}>Void Invoice</Button>
                  )}
                </div>
                {selectedIsEditable && confirmationBlocker && selectedInvoice.invoice_status !== 'review_required' && (
                  <div className="finance-warning-box">
                    <strong>Before confirmation</strong>
                    <span>{confirmationBlocker}</span>
                  </div>
                )}
              </Card>

              <Card className="finance-panel">
                <div className="finance-panel-header">
                  <div>
                    <p>Invoice lines</p>
                    <h3>Delivered procedures and invoice-only adjustments</h3>
                  </div>
                  {selectedIsEditable && <Button variant="secondary" onClick={addManualLine}>Add line</Button>}
                </div>
                <div className="invoice-line-list">
                  {lineDrafts.length ? lineDrafts.map((draft, index) => (
                    <article key={draft.id ?? `new-${index}`} className="invoice-line-editor">
                      <div className="invoice-line-fields">
                        <label><span>Procedure</span><input value={draft.procedure_name} disabled={!selectedIsEditable} onChange={(event) => updateLineDraft(index, 'procedure_name', event.target.value)} /></label>
                        <label><span>Code</span><input value={draft.procedure_code} disabled={!selectedIsEditable} onChange={(event) => updateLineDraft(index, 'procedure_code', event.target.value)} /></label>
                        <label><span>Service date</span><input type="date" value={draft.service_date} disabled={!selectedIsEditable} onChange={(event) => updateLineDraft(index, 'service_date', event.target.value)} /></label>
                        <label><span>ICD-10</span><input value={draft.icd10_code} disabled={!selectedIsEditable} onChange={(event) => updateLineDraft(index, 'icd10_code', event.target.value)} /></label>
                        <label><span>Qty</span><input type="number" min="0.01" step="0.01" value={draft.quantity} disabled={!selectedIsEditable} onChange={(event) => updateLineDraft(index, 'quantity', event.target.value)} /></label>
                        <label><span>Unit price</span><input type="number" min="0" step="0.01" value={draft.unit_price} disabled={!selectedIsEditable} onChange={(event) => updateLineDraft(index, 'unit_price', event.target.value)} /></label>
                        <label><span>Discount</span><input type="number" min="0" step="0.01" value={draft.discount_amount} disabled={!selectedIsEditable} onChange={(event) => updateLineDraft(index, 'discount_amount', event.target.value)} /></label>
                        <label><span>Adjustment</span><input type="number" step="0.01" value={draft.adjustment_amount} disabled={!selectedIsEditable} onChange={(event) => updateLineDraft(index, 'adjustment_amount', event.target.value)} /></label>
                        <label><span>Tax %</span><input type="number" min="0" step="0.01" value={draft.tax_rate} disabled={!selectedIsEditable} onChange={(event) => updateLineDraft(index, 'tax_rate', event.target.value)} /></label>
                        <label><span>Order</span><input type="number" min="1" value={draft.line_order} disabled={!selectedIsEditable} onChange={(event) => updateLineDraft(index, 'line_order', event.target.value)} /></label>
                        <label className="wide-field"><span>Description</span><textarea value={draft.description} disabled={!selectedIsEditable} onChange={(event) => updateLineDraft(index, 'description', event.target.value)} /></label>
                        <label className="wide-field"><span>Change reason</span><input value={draft.change_reason} disabled={!selectedIsEditable} onChange={(event) => updateLineDraft(index, 'change_reason', event.target.value)} /></label>
                      </div>
                      <div className="invoice-line-actions">
                        <strong>{formatMoney(selectedInvoiceDetail.lines.find((line) => line.id === draft.id)?.line_total ?? getLinePreviewTotal(draft), selectedInvoice.currency_code)}</strong>
                        {selectedIsEditable && (
                          <>
                            <Button variant="secondary" onClick={() => saveLineDraft(draft)} disabled={saving}>Save line</Button>
                            <Button variant="ghost" onClick={() => removeLineDraft(draft)} disabled={saving}>Remove</Button>
                          </>
                        )}
                      </div>
                    </article>
                  )) : (
                    <EmptyState title="No invoice lines" description="Draft invoices require at least one invoice line before confirmation." />
                  )}
                </div>
              </Card>
                </>
              )}

              {voidDialogOpen && selectedInvoice && (
                <div className="modal-backdrop" role="presentation" onClick={() => setVoidDialogOpen(false)}>
                  <section className="modal-card invoice-confirm-modal" role="dialog" aria-modal="true" aria-labelledby="invoice-void-title" onClick={(event) => event.stopPropagation()}>
                    <ModalCloseButton label="Close invoice void confirmation" onClick={() => setVoidDialogOpen(false)} />
                    <p>Void invoice</p>
                    <h2 id="invoice-void-title">{getInvoiceDisplay(selectedInvoice)}</h2>
                    <p className="quiet">Voiding cancels this invoice. Reverse any payments first. This cannot be undone from the invoice workspace.</p>
                    {!selectedInvoiceCanVoid && (
                      <div className="finance-warning-box">
                        <strong>Payments must be reversed first</strong>
                        <span>This invoice still has an active payment or amount paid. Reverse those payments, then void the invoice.</span>
                      </div>
                    )}
                    <label className="wide-field">
                      <span>Void reason (optional)</span>
                      <textarea value={voidReason} onChange={(event) => setVoidReason(event.target.value)} placeholder="Why is this invoice being voided?" />
                    </label>
                    <div className="finance-actions-row">
                      <Button variant="secondary" onClick={() => setVoidDialogOpen(false)} disabled={saving}>Cancel</Button>
                      <Button onClick={() => void voidSelectedInvoice()} disabled={saving || !selectedInvoiceCanVoid}>Confirm void</Button>
                    </div>
                  </section>
                </div>
              )}

              {confirmReviewOpen && (
                <div className="modal-backdrop" role="presentation" onClick={() => setConfirmReviewOpen(false)}>
                  <section className="modal-card invoice-confirm-modal" role="dialog" aria-modal="true" aria-labelledby="invoice-confirm-title" onClick={(event) => event.stopPropagation()}>
                    <ModalCloseButton label="Close invoice confirmation" onClick={() => setConfirmReviewOpen(false)} />
                    <p>Confirm invoice</p>
                    <h2 id="invoice-confirm-title">{getInvoiceDisplay(selectedInvoice)}</h2>
                    <div className="invoice-confirm-summary">
                      <div><span>Recipient</span><strong>{invoiceForm.responsible_party_name || invoiceForm.patient_full_name}</strong></div>
                      <div><span>Issuer</span><strong>{invoiceForm.practice_name || invoiceForm.therapist_name || 'Not set'}</strong></div>
                      <div><span>Lines</span><strong>{selectedInvoiceDetail.lines.length}</strong></div>
                      <div><span>Total</span><strong>{formatMoney(selectedInvoice.total_amount, selectedInvoice.currency_code)}</strong></div>
                      <div><span>Due date</span><strong>{formatDate(invoiceForm.due_date)}</strong></div>
                      <div><span>Status</span><strong>{formatLabel(selectedInvoice.invoice_status)}</strong></div>
                    </div>
                    {confirmationBlocker && (
                      <div className="finance-warning-box">
                        <strong>Not ready yet</strong>
                        <span>{confirmationBlocker}</span>
                      </div>
                    )}
                    {selectedInvoice.reconciliation_required && (
                      <div className="finance-warning-box">
                        <strong>Reconciliation required</strong>
                        <span>{selectedInvoice.reconciliation_reason ?? 'Review the reopened session before confirming this invoice.'}</span>
                      </div>
                    )}
                    <p className="quiet">Confirmation allocates the official invoice number. Issue the invoice before generating the PDF or recording payment.</p>
                    <div className="finance-actions-row">
                      <Button variant="secondary" onClick={() => setConfirmReviewOpen(false)} disabled={saving}>Cancel</Button>
                      <Button onClick={confirmInvoice} disabled={saving || Boolean(confirmationBlocker) || selectedInvoice.reconciliation_required}>Confirm invoice</Button>
                    </div>
                  </section>
                </div>
              )}

              {showInvoiceTechnicalDetails && (
                <>
              <Card className="finance-panel invoice-detail-panel">
                <div className="invoice-detail-header">
                  <div>
                    <p>Invoice overview</p>
                    <h3>{getInvoiceDisplay(selectedInvoice)}</h3>
                    <span>{formatPatientName(selectedPatient)} · {selectedResponsibleParty?.full_name ?? 'No responsible party linked'}</span>
                  </div>
                  <div>
                    <StatusBadge tone={getStatusTone(selectedInvoice.invoice_status)}>{formatLabel(selectedInvoice.invoice_status)}</StatusBadge>
                    {selectedInvoice.reconciliation_required && <StatusBadge tone="warning">Reconciliation required</StatusBadge>}
                  </div>
                </div>
                <div className="invoice-overview-grid">
                  <div><span>Draft reference</span><strong>{selectedInvoice.draft_reference}</strong></div>
                  <div><span>Final number</span><strong>{selectedInvoice.invoice_number ?? 'Not allocated'}</strong></div>
                  <div><span>Session</span><strong>{selectedSession ? <Link to={`/bookings/sessions?session=${selectedSession.id}`}>View source session</Link> : 'No session'}</strong></div>
                  <div><span>Booking</span><strong>{selectedInvoice.booking_id ? selectedInvoice.booking_id.slice(0, 8) : 'No booking'}</strong></div>
                  <div><span>Source workflow</span><strong>{selectedInvoice.source_workflow_event_id ? selectedInvoice.source_workflow_event_id.slice(0, 8) : 'Not recorded'}</strong></div>
                  <div><span>Patient</span><strong><Link to="/patients">{formatPatientName(selectedPatient)}</Link></strong></div>
                  <div><span>Therapist</span><strong>{selectedTherapist?.display_name ?? selectedInvoiceDetail.issuerSnapshot?.therapist_name ?? 'Not set'}</strong></div>
                  <div><span>Location</span><strong>{selectedLocation?.location_name ?? selectedInvoiceDetail.issuerSnapshot?.location_name ?? 'Not set'}</strong></div>
                  <div><span>Currency</span><strong>{selectedInvoice.currency_code}</strong></div>
                  <div><span>Created</span><strong>{formatDateTime(selectedInvoice.created_at)}</strong></div>
                  <div><span>Updated</span><strong>{formatDateTime(selectedInvoice.updated_at)}</strong></div>
                  <div><span>Confirmed</span><strong>{formatDateTime(selectedInvoice.confirmed_at)}</strong></div>
                  <div><span>Issued</span><strong>{formatDateTime(selectedInvoice.issued_at)}</strong></div>
                  <div><span>Due date</span><strong>{formatDate(selectedInvoice.due_date)}</strong></div>
                  <div><span>Payment status</span><strong>{formatLabel(selectedInvoice.payment_status)}</strong></div>
                  <div><span>Amount paid</span><strong>{formatMoney(selectedInvoice.amount_paid, selectedInvoice.currency_code)}</strong></div>
                  <div><span>Balance due</span><strong>{formatMoney(selectedInvoice.balance_due, selectedInvoice.currency_code)}</strong></div>
                  <div><span>Allocations</span><strong>{selectedInvoiceAllocations.length}</strong></div>
                  <div><span>Overdue</span><strong>{selectedInvoiceOverdueDays > 0 ? `${selectedInvoiceOverdueDays} day${selectedInvoiceOverdueDays === 1 ? '' : 's'} overdue` : 'No'}</strong></div>
                  <div><span>Manual edit</span><strong>{selectedInvoice.manually_edited ? selectedInvoice.manual_edit_reason ?? 'Yes' : 'No'}</strong></div>
                </div>
                {selectedInvoiceOverdueDays > 0 && (
                  <div className="finance-warning-box">
                    <strong>Payment overdue</strong>
                    <span>This invoice is {selectedInvoiceOverdueDays} day{selectedInvoiceOverdueDays === 1 ? '' : 's'} overdue based on the database due date and balance due.</span>
                  </div>
                )}
                {selectedInvoice.reconciliation_required && (
                  <div className="finance-warning-box">
                    <strong>Reconciliation required</strong>
                    <span>{selectedInvoice.reconciliation_reason ?? 'The source session changed after invoice creation. Review before confirmation.'}</span>
                  </div>
                )}
                {selectedInvoice.invoice_status === 'review_required' && (
                  <div className="finance-warning-box">
                    <strong>Review required</strong>
                    <span>{selectedInvoice.review_required_reason ?? 'Billing or banking details still need review before this invoice can be confirmed.'}</span>
                  </div>
                )}
                <div className="finance-trace-note">
                  <strong>Traceability boundary</strong>
                  <span>Session procedures remain the delivered-care source. Invoice line edits change this invoice snapshot only and never rewrite the source session.</span>
                </div>
              </Card>

              <Card className="finance-panel totals-panel">
                <div className="finance-panel-header">
                  <div>
                    <p>Authoritative totals</p>
                    <h3>Database-calculated values</h3>
                  </div>
                  <StatusBadge tone="info">{selectedInvoice.currency_code}</StatusBadge>
                </div>
                <div className="totals-grid">
                  <div><span>Subtotal</span><strong>{formatMoney(selectedInvoice.subtotal_amount, selectedInvoice.currency_code)}</strong></div>
                  <div><span>Discount</span><strong>{formatMoney(selectedInvoice.discount_total, selectedInvoice.currency_code)}</strong></div>
                  <div><span>Adjustment</span><strong>{formatMoney(selectedInvoice.adjustment_total, selectedInvoice.currency_code)}</strong></div>
                  <div><span>Taxable</span><strong>{formatMoney(selectedInvoice.taxable_amount, selectedInvoice.currency_code)}</strong></div>
                  <div><span>Tax</span><strong>{formatMoney(selectedInvoice.tax_total, selectedInvoice.currency_code)}</strong></div>
                  <div><span>Rounding</span><strong>{formatMoney(selectedInvoice.rounding_adjustment, selectedInvoice.currency_code)}</strong></div>
                  <div><span>Total</span><strong>{formatMoney(selectedInvoice.total_amount, selectedInvoice.currency_code)}</strong></div>
                  <div><span>Paid</span><strong>{formatMoney(selectedInvoice.amount_paid, selectedInvoice.currency_code)}</strong></div>
                  <div><span>Balance due</span><strong>{formatMoney(selectedInvoice.balance_due, selectedInvoice.currency_code)}</strong></div>
                </div>
              </Card>

              <div className="finance-history-grid">
                <Card className="finance-panel">
                  <div className="finance-panel-header">
                    <div>
                      <p>Status history</p>
                      <h3>Invoice lifecycle</h3>
                    </div>
                  </div>
                  <div className="finance-event-list">
                    {selectedInvoiceDetail.statusHistory.length ? selectedInvoiceDetail.statusHistory.map((event) => (
                      <article key={event.id}>
                        <strong>{getEventLabel(event.event_type)}</strong>
                        <span>{formatLabel(event.from_status)} {'->'} {formatLabel(event.to_status)}</span>
                        <small>{formatDateTime(event.created_at)}{event.event_reason ? ` · ${event.event_reason}` : ''}</small>
                      </article>
                    )) : <EmptyState title="No history yet" description="Invoice status changes will appear here." />}
                  </div>
                </Card>

                <Card className="finance-panel">
                  <div className="finance-panel-header">
                    <div>
                      <p>Workflow events</p>
                      <h3>Automation readiness</h3>
                    </div>
                  </div>
                  <div className="finance-event-list">
                    {selectedInvoiceDetail.workflowEvents.length ? selectedInvoiceDetail.workflowEvents.map((event) => (
                      <article key={event.id}>
                        <strong>{getEventLabel(event.event_type)}</strong>
                        <span>{formatLabel(event.event_status)}</span>
                        <small>{formatDateTime(event.created_at)}{event.error_message ? ` · ${event.error_message}` : ''}</small>
                      </article>
                    )) : <EmptyState title="No workflow events yet" description="Invoice automation markers will appear here." />}
                  </div>
                </Card>

                <Card className="finance-panel">
                  <div className="finance-panel-header">
                    <div>
                      <p>Patient history</p>
                      <h3>Finance timeline verification</h3>
                    </div>
                  </div>
                  <div className="finance-event-list">
                    {selectedInvoicePatientHistory.length ? selectedInvoicePatientHistory.map((event) => (
                      <article key={event.id}>
                        <strong>{event.event_title}</strong>
                        <span>{event.event_body ?? formatLabel(event.event_type)}</span>
                        <small>{formatDateTime(event.occurred_at)} · {event.is_patient_visible ? 'Patient visible' : 'Internal only'}</small>
                      </article>
                    )) : <EmptyState title="No finance patient history" description="Invoice finance events written to patient history will appear here." />}
                  </div>
                </Card>
              </div>
                </>
              )}
            </>
          )}
        </div>
      </div>
      )}

      {activeSection === 'payments' && (
        <div className={`finance-grid ${embeddedPatientAccountId ? 'is-embedded-account' : ''}`}>
          {!embeddedPatientAccountId && <div className="finance-left-column">
            <Card className="finance-panel">
              <div className="finance-panel-header">
                <div>
                  <p>Payments</p>
                  <h3>Recorded payments</h3>
                </div>
                <div className="finance-actions-row compact">
                  <StatusBadge tone="neutral">{filteredPayments.length}</StatusBadge>
                  <Button onClick={() => {
                    setPaymentForm(getEmptyPaymentForm(selectedInvoice, selectedPatient, selectedResponsibleParty))
                    setPaymentProofFile(null)
                    setInvoicePaymentOpen(false)
                    setShowPaymentForm(true)
                  }} disabled={saving || !canManageFinance}>Record payment</Button>
                </div>
              </div>
              <div className="finance-filters payment-filters">
                <SearchBar label="Search payments" value={paymentSearch} placeholder="Payer, reference or patient" onChange={setPaymentSearch} />
                <label>
                  <span>Status</span>
                  <select value={paymentStatusFilter} onChange={(event) => setPaymentStatusFilter(event.target.value)}>
                    {paymentStatusOptions.map((status) => <option key={status} value={status}>{formatLabel(status)}</option>)}
                  </select>
                </label>
              </div>
              <div className="invoice-record-list">
                {filteredPayments.length ? filteredPayments.map((payment) => {
                  const patient = payment.patient_id ? patientById.get(payment.patient_id) : null
                  const allocations = allocationsByPaymentId.get(payment.id) ?? []
                  return (
                    <button
                      key={payment.id}
                      type="button"
                      className={payment.id === selectedPaymentId ? 'active' : ''}
                      onClick={() => setSelectedPaymentId(payment.id)}
                    >
                      <div>
                        <strong>{getPaymentDisplay(payment)}</strong>
                        <span>{payment.payer_name} · {formatPatientName(patient)}</span>
                        <small>{formatDate(payment.payment_date)} · {formatLabel(payment.payment_method)} · {allocations.length} allocation(s)</small>
                      </div>
                      <div>
                        <StatusBadge tone={getStatusTone(payment.payment_status)}>{formatLabel(payment.payment_status)}</StatusBadge>
                        <b>{formatMoney(payment.amount, payment.currency_code)}</b>
                        <small>Unallocated {formatMoney(payment.unallocated_amount, payment.currency_code)}</small>
                      </div>
                    </button>
                  )
                }) : (
                  <EmptyState title="No payments found" description="Recorded payments and allocation history will appear here." />
                )}
              </div>
            </Card>

            {showPaymentForm && (
              <Card className="finance-panel">
                <div className="finance-panel-header">
                  <div>
                    <p>Payment recording</p>
                    <h3>Capture payment and allocations</h3>
                  </div>
                  <Button variant="ghost" onClick={() => setShowPaymentForm(false)} disabled={saving}>Close</Button>
                </div>
                <div className="invoice-edit-grid">
                  <label><span>Payer</span><input value={paymentForm.payer_name} onChange={(event) => setPaymentForm((current) => ({ ...current, payer_name: event.target.value }))} /></label>
                  <label><span>Payment date</span><input type="date" max={getLocalIsoDate()} value={paymentForm.payment_date} onChange={(event) => setPaymentForm((current) => ({ ...current, payment_date: event.target.value }))} /></label>
                  <label><span>Amount</span><input type="number" min="0.01" step="0.01" value={paymentForm.amount} onChange={(event) => setPaymentForm((current) => ({ ...current, amount: event.target.value }))} /></label>
                  <label><span>Currency</span><input maxLength={3} value={paymentForm.currency_code} onChange={(event) => setPaymentForm((current) => ({ ...current, currency_code: event.target.value.toUpperCase() }))} /></label>
                  <label><span>Method</span><select value={paymentForm.payment_method} onChange={(event) => setPaymentForm((current) => ({ ...current, payment_method: event.target.value }))}>{paymentMethodOptions.map((method) => <option key={method} value={method}>{formatLabel(method)}</option>)}</select></label>
                  <label><span>Account</span><select value={paymentForm.financial_account_id} onChange={(event) => setPaymentForm((current) => ({ ...current, financial_account_id: event.target.value }))}><option value="">No account selected</option>{financialAccounts.map((account) => <option key={account.id} value={account.id}>{account.account_name}</option>)}</select></label>
                  <label><span>Patient</span><select value={paymentForm.patient_id} onChange={(event) => setPaymentForm((current) => ({ ...current, patient_id: event.target.value }))}><option value="">No patient</option>{patients.map((patient) => <option key={patient.id} value={patient.id}>{formatPatientName(patient)}</option>)}</select></label>
                  <label><span>Responsible party</span><select value={paymentForm.responsible_party_id} onChange={(event) => setPaymentForm((current) => ({ ...current, responsible_party_id: event.target.value }))}><option value="">No responsible party</option>{responsibleParties.map((party) => <option key={party.id} value={party.id}>{party.full_name}</option>)}</select></label>
                  <label><span>Primary invoice</span><select value={paymentForm.primary_invoice_id} onChange={(event) => setPaymentForm((current) => ({ ...current, primary_invoice_id: event.target.value }))}><option value="">No primary invoice</option>{payableInvoices.map((invoice) => <option key={invoice.id} value={invoice.id}>{getInvoiceDisplay(invoice)} · {formatMoney(invoice.balance_due, invoice.currency_code)}</option>)}</select></label>
                  <label><span>Reference</span><input value={paymentForm.payment_reference} onChange={(event) => setPaymentForm((current) => ({ ...current, payment_reference: event.target.value }))} /></label>
                  <label><span>External reference</span><input value={paymentForm.external_transaction_reference} onChange={(event) => setPaymentForm((current) => ({ ...current, external_transaction_reference: event.target.value }))} /></label>
                  <label className="wide-field"><span>Notes</span><textarea value={paymentForm.notes} onChange={(event) => setPaymentForm((current) => ({ ...current, notes: event.target.value }))} /></label>
                </div>
                <div className="finance-panel-header">
                  <div>
                    <p>Allocations</p>
                    <h3>Apply this payment to invoices</h3>
                  </div>
                  <Button variant="secondary" onClick={addPaymentAllocationDraft} disabled={saving}>Add allocation</Button>
                </div>
                <div className="allocation-draft-list">
                  {paymentForm.allocations.length ? paymentForm.allocations.map((allocation, index) => (
                    <article key={`${allocation.invoice_id}-${index}`} className="allocation-draft-row">
                      <label><span>Invoice</span><select value={allocation.invoice_id} onChange={(event) => updatePaymentAllocationDraft(index, 'invoice_id', event.target.value)}><option value="">Choose invoice</option>{payableInvoices.map((invoice) => <option key={invoice.id} value={invoice.id}>{getInvoiceDisplay(invoice)} · {formatMoney(invoice.balance_due, invoice.currency_code)}</option>)}</select></label>
                      <label><span>Amount</span><input type="number" min="0.01" step="0.01" value={allocation.amount} onChange={(event) => updatePaymentAllocationDraft(index, 'amount', event.target.value)} /></label>
                      <Button variant="ghost" onClick={() => removePaymentAllocationDraft(index)} disabled={saving}>Remove</Button>
                    </article>
                  )) : <EmptyState title="No allocations yet" description="Record an unallocated payment or add invoice allocations now." />}
                </div>
                <div className="finance-actions-row">
                  <Button variant="secondary" onClick={() => setShowPaymentForm(false)} disabled={saving}>Cancel</Button>
                  <Button onClick={savePayment} disabled={saving || !canManageFinance}>Save payment</Button>
                </div>
              </Card>
            )}
          </div>}

          <div className="finance-detail-column">
            {!selectedPayment ? (
              <Card className="finance-panel">
                <EmptyState title="Select a payment" description="Choose a payment to view allocations, receipt readiness and workflow events." />
              </Card>
            ) : (
              <>
                <Card className="finance-panel">
                  <div className="finance-panel-header">
                    <div>
                      <p>Payment detail</p>
                      <h3>{getPaymentDisplay(selectedPayment)}</h3>
                    </div>
                    <StatusBadge tone={getStatusTone(selectedPayment.payment_status)}>{formatLabel(selectedPayment.payment_status)}</StatusBadge>
                  </div>
                  <div className="invoice-overview-grid">
                    <div><span>Payer</span><strong>{selectedPayment.payer_name}</strong></div>
                    <div><span>Patient</span><strong>{formatPatientName(selectedPaymentPatient)}</strong></div>
                    <div><span>Responsible party</span><strong>{selectedPaymentResponsibleParty?.full_name ?? 'Not set'}</strong></div>
                    <div><span>Account</span><strong>{selectedPaymentAccount?.account_name ?? 'Not linked'}</strong></div>
                    <div><span>Method</span><strong>{formatLabel(selectedPayment.payment_method)}</strong></div>
                    <div><span>Payment date</span><strong>{formatDate(selectedPayment.payment_date)}</strong></div>
                    <div><span>Amount</span><strong>{formatMoney(selectedPayment.amount, selectedPayment.currency_code)}</strong></div>
                    <div><span>Allocated</span><strong>{formatMoney(selectedPayment.allocated_amount, selectedPayment.currency_code)}</strong></div>
                    <div><span>Unallocated</span><strong>{formatMoney(selectedPayment.unallocated_amount, selectedPayment.currency_code)}</strong></div>
                    <div><span>Receipt</span><strong>{selectedPaymentReceipt?.receipt_number ?? 'Not ready'}</strong></div>
                    <div><span>Reference</span><strong>{selectedPayment.payment_reference ?? 'Not set'}</strong></div>
                    <div><span>External ref</span><strong>{selectedPayment.external_transaction_reference ?? 'Not set'}</strong></div>
                  </div>
                  {selectedPayment.payment_status !== 'reversed' && (
                    <div className="finance-actions-row">
                      <input className="finance-inline-input" placeholder="Reason required before reversal" value={reversalReason} onChange={(event) => setReversalReason(event.target.value)} />
                      <Button variant="secondary" onClick={reverseSelectedPayment} disabled={saving || !canManageFinance}>Reverse payment</Button>
                      <Button variant="secondary" onClick={() => generateReceiptPdf(selectedPayment)} disabled={saving || Boolean(documentActionId) || !canManageFinance}>
                        {documentActionId === `receipt:${selectedPayment.id}` ? 'Generating...' : 'Generate receipt PDF'}
                      </Button>
                      <Button variant="ghost" onClick={() => openGeneratedDocument(selectedReceiptPdf)} disabled={!selectedReceiptPdf}>View PDF</Button>
                    </div>
                  )}
                </Card>

                <Card className="finance-panel">
                  <div className="finance-panel-header">
                    <div>
                      <p>Allocation history</p>
                      <h3>Invoice allocations</h3>
                    </div>
                    <Button variant="secondary" onClick={addAllocationDraft} disabled={saving || !canManageFinance || Number(selectedPayment.unallocated_amount ?? 0) <= 0}>Add allocation</Button>
                  </div>
                  <div className="finance-event-list">
                    {selectedPaymentAllocations.length ? selectedPaymentAllocations.map((allocation) => {
                      const invoice = invoices.find((item) => item.id === allocation.invoice_id)
                      return (
                        <article key={allocation.id}>
                          <strong>{invoice ? getInvoiceDisplay(invoice) : allocation.invoice_id.slice(0, 8)}</strong>
                          <span>{formatMoney(allocation.allocated_amount, allocation.currency_code)} · {formatLabel(allocation.allocation_status)}</span>
                          <small>{formatDateTime(allocation.allocated_at)}</small>
                        </article>
                      )
                    }) : <EmptyState title="No allocations yet" description="Unallocated payments can be applied to one or more invoices." />}
                  </div>
                  {allocationDrafts.length > 0 && (
                    <div className="allocation-draft-list">
                      {allocationDrafts.map((allocation, index) => (
                        <article key={`existing-allocation-${index}`} className="allocation-draft-row">
                          <label><span>Invoice</span><select value={allocation.invoice_id} onChange={(event) => updateAllocationDraft(index, 'invoice_id', event.target.value)}><option value="">Choose invoice</option>{payableInvoices.map((invoice) => <option key={invoice.id} value={invoice.id}>{getInvoiceDisplay(invoice)} · {formatMoney(invoice.balance_due, invoice.currency_code)}</option>)}</select></label>
                          <label><span>Amount</span><input type="number" min="0.01" step="0.01" value={allocation.amount} onChange={(event) => updateAllocationDraft(index, 'amount', event.target.value)} /></label>
                          <Button variant="ghost" onClick={() => removeAllocationDraft(index)} disabled={saving}>Remove</Button>
                        </article>
                      ))}
                      <div className="finance-actions-row">
                        <Button variant="secondary" onClick={() => setAllocationDrafts([])} disabled={saving}>Cancel allocations</Button>
                        <Button onClick={allocateSelectedPayment} disabled={saving || !canManageFinance}>Save allocations</Button>
                      </div>
                    </div>
                  )}
                </Card>

                <div className="finance-history-grid">
                  <Card className="finance-panel">
                    <div className="finance-panel-header"><div><p>Payment history</p><h3>Status changes</h3></div></div>
                    <div className="finance-event-list">
                      {selectedPaymentHistory.length ? selectedPaymentHistory.map((event) => (
                        <article key={event.id}>
                          <strong>{getEventLabel(event.event_type)}</strong>
                          <span>{formatLabel(event.from_status)} {'->'} {formatLabel(event.to_status)}</span>
                          <small>{formatDateTime(event.created_at)}{event.event_reason ? ` · ${event.event_reason}` : ''}</small>
                        </article>
                      )) : <EmptyState title="No payment history" description="Payment status changes will appear here." />}
                    </div>
                  </Card>
                  <Card className="finance-panel">
                    <div className="finance-panel-header"><div><p>Workflow events</p><h3>Finance event trail</h3></div></div>
                    <div className="finance-event-list">
                      {selectedPaymentEvents.length ? selectedPaymentEvents.map((event) => (
                        <article key={event.id}>
                          <strong>{getEventLabel(event.event_type)}</strong>
                          <span>{formatLabel(event.event_status)}</span>
                          <small>{formatDateTime(event.created_at)}{event.error_message ? ` · ${event.error_message}` : ''}</small>
                        </article>
                      )) : <EmptyState title="No workflow events" description="Payment workflow markers will appear here." />}
                    </div>
                  </Card>
                  <Card className="finance-panel">
                    <div className="finance-panel-header"><div><p>Patient history</p><h3>Payment timeline verification</h3></div></div>
                    <div className="finance-event-list">
                      {selectedPaymentPatientHistory.length ? selectedPaymentPatientHistory.map((event) => (
                        <article key={event.id}>
                          <strong>{event.event_title}</strong>
                          <span>{event.event_body ?? formatLabel(event.event_type)}</span>
                          <small>{formatDateTime(event.occurred_at)} · {event.is_patient_visible ? 'Patient visible' : 'Internal only'}</small>
                        </article>
                      )) : <EmptyState title="No payment patient history" description="Payment finance events written to patient history will appear here." />}
                    </div>
                  </Card>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {activeSection === 'accounts' && (
        <div className={`finance-grid ${embeddedPatientAccountId ? 'is-embedded-account' : ''}`}>
          {!embeddedPatientAccountId && <div className="finance-left-column">
            <section className="finance-invoice-browser finance-account-browser" aria-labelledby="finance-patient-accounts-heading">
              <div className="finance-invoice-browser-header">
                <h3 id="finance-patient-accounts-heading">Patient Accounts</h3>
                <span className="finance-invoice-count" aria-label={`${accountPatients.length} patients`}>{accountPatients.length}</span>
              </div>
              <div className="finance-filters finance-account-filters">
                <PatientFilterCombobox
                  patients={patients}
                  selectedPatientId={accountPatientFilter}
                  ariaLabel="Find a patient account"
                  onSelect={setAccountPatientFilter}
                />
              </div>
              <div className="account-patient-list" aria-label="Patient accounts">
                {accountPatients.length ? accountPatients.map((patient) => (
                  <button
                    type="button"
                    className={accountPatientFilter === patient.id ? 'active' : ''}
                    key={patient.id}
                    onClick={() => setAccountPatientFilter(patient.id)}
                  >
                    <strong>{formatPatientName(patient)}</strong>
                    {accountResponsiblePartyByPatientId.get(patient.id)?.full_name && (
                      <span>{accountResponsiblePartyByPatientId.get(patient.id)?.full_name}</span>
                    )}
                  </button>
                )) : <EmptyState title="No patient account found" description="Choose another patient or clear the patient search." />}
              </div>
            </section>
          </div>}
          <div className="finance-detail-column">
            {!selectedAccountPatient ? (
              <Card className="finance-panel">
                <EmptyState title="Select a patient" description="Choose a patient to review invoices, payments and account history." />
              </Card>
            ) : (
              <section className="patient-account-workspace" aria-labelledby="selected-patient-account-heading">
                <div className="patient-account-heading">
                  <div>
                    <p>Patient account</p>
                    <h2 id="selected-patient-account-heading">{formatPatientName(selectedAccountPatient)}</h2>
                    {selectedAccountResponsibleParty && <span>{selectedAccountResponsibleParty.full_name}</span>}
                  </div>
                  <div className="finance-actions-row compact">
                    <Button
                      variant="secondary"
                      onClick={() => selectedPatientFinancialAccount && generateStatementPdf(selectedPatientFinancialAccount)}
                      disabled={!selectedPatientFinancialAccount || saving || Boolean(documentActionId) || !canManageFinance}
                    >
                      {selectedPatientFinancialAccount && documentActionId === `statement:${selectedPatientFinancialAccount.id}` ? 'Generating...' : 'Generate Statement'}
                    </Button>
                    <Button variant="ghost" onClick={() => openGeneratedDocument(selectedPatientLatestStatement)} disabled={!selectedPatientLatestStatement}>View Statement</Button>
                  </div>
                </div>

                <div className="patient-account-summary" aria-label="Patient account summary">
                  <div><span>Outstanding</span><strong>{formatMoney(selectedPatientOutstanding)}</strong></div>
                  <div className={selectedPatientOverdue > 0 ? 'is-alert' : ''}><span>Overdue</span><strong>{formatMoney(selectedPatientOverdue)}</strong></div>
                  <div><span>Available credit</span><strong>{formatMoney(selectedPatientCredits)}</strong></div>
                </div>

                <div className="segmented patient-account-tabs" role="tablist" aria-label="Patient account views">
                  {(['invoices', 'flags', 'history', 'patient_details'] satisfies PatientAccountView[]).map((view) => (
                    <button
                      type="button"
                      className={patientAccountView === view ? 'active' : ''}
                      role="tab"
                      aria-selected={patientAccountView === view}
                      key={view}
                      onClick={() => setPatientAccountView(view)}
                    >
                      {formatLabel(view)}
                    </button>
                  ))}
                </div>

                {patientAccountView === 'invoices' && (
                  <div className="patient-account-invoices">
                    {selectedPatientInvoices.length ? selectedPatientInvoices.map((invoice) => {
                      const paymentNotice = getInvoicePaymentNotice(invoice)
                      const canAddPayment = payableInvoiceStatuses.includes(invoice.invoice_status) && Number(invoice.balance_due ?? 0) > 0
                      return (
                        <article key={invoice.id}>
                          <button
                            type="button"
                            className="patient-account-invoice-main"
                            onClick={() => {
                              if (embeddedPatientAccountId) navigate(`/finance?invoice=${invoice.id}`)
                              else {
                                setSelectedInvoiceId(invoice.id)
                                setActiveSection('invoices')
                              }
                            }}
                          >
                            <div>
                              <strong>{getInvoiceDisplay(invoice)}</strong>
                              <span>{formatDate(invoice.invoice_date)} · {formatLabel(invoice.invoice_status)}</span>
                            </div>
                            <div>
                              <strong>{formatMoney(invoice.total_amount, invoice.currency_code)}</strong>
                              {Number(invoice.balance_due ?? 0) > 0 && <span>{formatMoney(invoice.balance_due, invoice.currency_code)} due</span>}
                            </div>
                          </button>
                          <div className="patient-account-invoice-actions">
                            {paymentNotice && <span className={`official-invoice-payment-notice is-${paymentNotice}`}>{formatLabel(paymentNotice)}</span>}
                            <Button variant="ghost" onClick={() => openPaymentFormForInvoice(invoice)} disabled={!canAddPayment || saving || !canManageFinance}>Add Payment</Button>
                          </div>
                        </article>
                      )
                    }) : <EmptyState title="No invoices" description="This patient has no invoice history yet." />}
                  </div>
                )}

                {patientAccountView === 'history' && (
                  <div className="patient-account-history">
                    {selectedPatientAccountHistory.length ? selectedPatientAccountHistory.map((item) => (
                      <article className={item.isPaid ? 'is-paid' : undefined} key={item.id}>
                        <span aria-hidden="true" />
                        <div>
                          <div className="patient-account-history-title">
                            <strong>{item.title}</strong>
                            {item.isPaid && <span>Paid</span>}
                          </div>
                          <small>{item.detail}</small>
                          <time dateTime={item.occurredAt}>{formatDateTime(item.occurredAt)}</time>
                        </div>
                        {item.invoiceId && (
                          <Button variant="ghost" onClick={() => { setSelectedInvoiceId(item.invoiceId ?? ''); setActiveSection('invoices') }}>View Invoice</Button>
                        )}
                      </article>
                    )) : <EmptyState title="No account history" description="Session, invoice and payment events will appear here." />}
                  </div>
                )}

                {patientAccountView === 'flags' && (
                  <div className="patient-account-flags">
                    <section className={`patient-account-flag-status${selectedPatientFinanceFlag ? ` finance-flag-${selectedPatientFinanceFlag}` : ''}`}>
                      <span className="patient-account-flag-icon" aria-hidden="true"><FinanceIcon size={19} /></span>
                      <div>
                        <strong>{selectedPatientFinanceFlag ? `${formatLabel(selectedPatientFinanceFlag)} payment flag` : 'No active payment flag'}</strong>
                        <p>
                          {selectedPatientFinanceFlag
                            ? `${formatMoney(selectedPatientOutstanding)} remains unpaid across ${selectedPatientUnpaidInvoices.length} ${selectedPatientUnpaidInvoices.length === 1 ? 'invoice' : 'invoices'}.`
                            : selectedPatientUnpaidInvoices.length
                              ? 'Outstanding invoices have not reached the configured payment flag threshold.'
                              : 'This patient has no issued invoice balance requiring follow-up.'}
                        </p>
                      </div>
                    </section>

                    <section className="patient-account-flag-rules">
                      <div className="patient-account-section-heading">
                        <div><span>Flag rules</span><h3>{monthlyFlagsEnabled ? `Monthly cycle · day ${monthlyStatementDay}` : 'Monthly flags not active'}</h3></div>
                      </div>
                      {monthlyFlagsEnabled ? (
                        <div className="patient-account-flag-rule-list">
                          {financeFlagRules.map((rule) => (
                            <div key={rule.severity}>
                              <span className={`patient-account-rule-icon finance-flag-${rule.severity}`} aria-hidden="true"><FinanceIcon size={15} /></span>
                              <strong>{rule.label}</strong>
                              <span>after {rule.cycles} {rule.cycles === 1 ? 'month' : 'months'} without payment</span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="patient-account-flag-empty">Payment flags appear when monthly statement billing is enabled in Billing Configuration.</p>
                      )}
                    </section>

                    <section className="patient-account-flag-invoices">
                      <div className="patient-account-section-heading">
                        <div><span>Unpaid invoices</span><h3>{selectedPatientUnpaidInvoices.length}</h3></div>
                      </div>
                      {selectedPatientUnpaidInvoices.length ? selectedPatientUnpaidInvoices.map((invoice) => (
                        <article key={invoice.id}>
                          <button
                            type="button"
                            onClick={() => {
                              if (embeddedPatientAccountId) navigate(`/finance?invoice=${invoice.id}`)
                              else {
                                setSelectedInvoiceId(invoice.id)
                                setActiveSection('invoices')
                              }
                            }}
                          >
                            <div><strong>{getInvoiceDisplay(invoice)}</strong><span>{formatDate(invoice.issued_at ?? invoice.invoice_date)}</span></div>
                            <div><strong>{formatMoney(invoice.balance_due, invoice.currency_code)}</strong><span>Outstanding</span></div>
                          </button>
                        </article>
                      )) : <EmptyState title="No unpaid invoices" description="Issued invoices requiring payment follow-up will appear here." />}
                    </section>
                  </div>
                )}

                {patientAccountView === 'patient_details' && (
                  <div className="patient-account-details">
                    <section>
                      <div className="patient-account-section-heading">
                        <div><span>Patient</span><h3>{formatPatientName(selectedAccountPatient)}</h3></div>
                        <Link className="ui-button ui-button-secondary" to={`/patients?patient=${selectedAccountPatient.id}`}>Open Patient File</Link>
                      </div>
                      <dl className="patient-account-detail-grid">
                        <div><dt>Patient number</dt><dd>{selectedAccountPatient.patient_number || 'Not captured'}</dd></div>
                        <div><dt>Date of birth</dt><dd>{selectedAccountPatient.date_of_birth ? formatDate(selectedAccountPatient.date_of_birth) : 'Not captured'}</dd></div>
                        <div><dt>Email</dt><dd>{selectedAccountPatient.email || 'Not captured'}</dd></div>
                        <div><dt>Cellphone</dt><dd>{selectedAccountPatient.phone || 'Not captured'}</dd></div>
                      </dl>
                      {(selectedAccountPatient.phone || selectedAccountPatient.email) && (
                        <div className="patient-contact-actions" aria-label="Patient contact actions">
                          {selectedAccountPatient.phone && <a href={`tel:${selectedAccountPatient.phone}`}>Call</a>}
                          {selectedAccountPatient.phone && <a href={getWhatsAppUrl(selectedAccountPatient.phone)} target="_blank" rel="noreferrer">WhatsApp</a>}
                          {selectedAccountPatient.email && <a href={`mailto:${selectedAccountPatient.email}`}>Email</a>}
                        </div>
                      )}
                    </section>

                    <section>
                      <div className="patient-account-section-heading"><div><span>Parents and responsible parties</span><h3>Contact details</h3></div></div>
                      {selectedAccountResponsibleParties.length ? (
                        <div className="patient-account-contact-list">
                          {selectedAccountResponsibleParties.map((party) => (
                            <article key={party.id}>
                              <div>
                                <strong>{party.full_name}</strong>
                                <span>{party.relationship_to_patient || formatLabel(party.party_type)}</span>
                                <small>{[party.is_primary ? 'Primary contact' : '', party.is_billing_contact ? 'Billing contact' : ''].filter(Boolean).join(' · ')}</small>
                              </div>
                              <div className="patient-account-contact-values">
                                <span>{party.phone || 'No cellphone captured'}</span>
                                <span>{party.email || 'No email captured'}</span>
                              </div>
                              {(party.phone || party.email) && (
                                <div className="patient-contact-actions">
                                  {party.phone && <a href={`tel:${party.phone}`}>Call</a>}
                                  {party.phone && <a href={getWhatsAppUrl(party.phone)} target="_blank" rel="noreferrer">WhatsApp</a>}
                                  {party.email && <a href={`mailto:${party.email}`}>Email</a>}
                                </div>
                              )}
                            </article>
                          ))}
                        </div>
                      ) : <EmptyState title="No parent or responsible party" description="Add contact details from the Patient File." />}
                    </section>

                    {canReadCareDetails && (
                      <section>
                        <div className="patient-account-section-heading"><div><span>Medical aid</span><h3>Funding details</h3></div></div>
                        {selectedAccountMedicalInformation?.has_medical_aid ? (
                          <dl className="patient-account-detail-grid">
                            <div><dt>Medical aid</dt><dd>{selectedAccountMedicalInformation.medical_aid_name || 'Not captured'}</dd></div>
                            <div><dt>Plan</dt><dd>{selectedAccountMedicalInformation.medical_aid_plan || 'Not captured'}</dd></div>
                            <div><dt>Membership number</dt><dd>{selectedAccountMedicalInformation.medical_aid_number || 'Not captured'}</dd></div>
                            <div><dt>Dependent code</dt><dd>{selectedAccountMedicalInformation.medical_aid_dependant_code || 'Not captured'}</dd></div>
                            <div><dt>Main member</dt><dd>{selectedAccountMedicalInformation.main_member_name || 'Not captured'}</dd></div>
                          </dl>
                        ) : <p className="patient-account-muted">No medical-aid information is recorded for this patient.</p>}
                      </section>
                    )}
                  </div>
                )}
              </section>
            )}
          </div>
        </div>
      )}

      {activeSection === 'receipts' && (
        <div className="finance-grid">
          <div className="finance-left-column">
            <Card className="finance-panel">
              <div className="finance-panel-header">
                <div>
                  <p>Receipts</p>
                  <h3>Receipt readiness</h3>
                </div>
                <StatusBadge tone="neutral">{receipts.length}</StatusBadge>
              </div>
              <div className="invoice-record-list">
                {receipts.length ? receipts.map((receipt) => {
                  const payment = paymentById.get(receipt.payment_id)
                  return (
                    <button key={receipt.id} type="button" onClick={() => payment && setSelectedPaymentId(payment.id)}>
                      <div>
                        <strong>{receipt.receipt_number}</strong>
                        <span>{payment?.payer_name ?? 'Unknown payer'} · {formatLabel(receipt.payment_method ?? payment?.payment_method)}</span>
                        <small>Issued {formatDateTime(receipt.issued_at)} · Payment {payment ? getPaymentDisplay(payment) : receipt.payment_id.slice(0, 8)}</small>
                      </div>
                      <div>
                        <StatusBadge tone={getStatusTone(receipt.receipt_status)}>{formatLabel(receipt.receipt_status)}</StatusBadge>
                        <b>{formatMoney(receipt.payment_amount, receipt.currency_code)}</b>
                      </div>
                    </button>
                  )
                }) : <EmptyState title="No receipts yet" description="Recording a payment creates receipt readiness records. Receipt PDFs can be generated once a receipt exists." />}
              </div>
            </Card>
          </div>
          <div className="finance-detail-column">
            <Card className="finance-panel">
              <div className="finance-panel-header">
                <div>
                  <p>Receipt details</p>
                  <h3>{selectedPaymentReceipt?.receipt_number ?? 'Select a payment'}</h3>
                </div>
              </div>
              {selectedPaymentReceipt && selectedPayment ? (
                <>
                  <div className="invoice-overview-grid">
                    <div><span>Receipt number</span><strong>{selectedPaymentReceipt.receipt_number}</strong></div>
                    <div><span>Payment</span><strong>{getPaymentDisplay(selectedPayment)}</strong></div>
                    <div><span>Payer</span><strong>{selectedPayment.payer_name}</strong></div>
                    <div><span>Method</span><strong>{formatLabel(selectedPaymentReceipt.payment_method ?? selectedPayment.payment_method)}</strong></div>
                    <div><span>Issue date</span><strong>{formatDateTime(selectedPaymentReceipt.issued_at)}</strong></div>
                    <div><span>Allocations</span><strong>{selectedPaymentAllocations.length}</strong></div>
                    <div><span>Amount</span><strong>{formatMoney(selectedPaymentReceipt.payment_amount, selectedPaymentReceipt.currency_code)}</strong></div>
                    <div><span>Patient Link ready</span><strong>{selectedPaymentReceipt.patient_link_ready ? 'Yes' : 'No'}</strong></div>
                    <div><span>PDF ready</span><strong>{selectedPaymentReceipt.pdf_generation_ready ? 'Yes' : 'No'}</strong></div>
                  </div>
                  <div className="finance-actions-row">
                    <Button variant="secondary" onClick={() => generateReceiptPdf(selectedPayment)} disabled={saving || Boolean(documentActionId) || !canManageFinance || selectedPayment.payment_status === 'reversed'}>
                      {documentActionId === `receipt:${selectedPayment.id}` ? 'Generating...' : 'Generate receipt PDF'}
                    </Button>
                    <Button variant="ghost" onClick={() => openGeneratedDocument(selectedReceiptPdf)} disabled={!selectedReceiptPdf}>View PDF</Button>
                  </div>
                </>
              ) : (
                <EmptyState title="No receipt selected" description="Select a receipt or payment to inspect its receipt readiness details." />
              )}
            </Card>
          </div>
        </div>
      )}

      {invoicePaymentOpen && selectedInvoice && (
        <div className="practice-side-panel-backdrop finance-payment-backdrop" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) closeInvoicePayment() }}>
          <section className="practice-side-panel finance-payment-panel" role="dialog" aria-modal="true" aria-labelledby="invoice-payment-heading">
            <header className="modal-header">
              <div>
                <p>Invoice payment</p>
                <h2 id="invoice-payment-heading">Add Payment</h2>
              </div>
              <ModalCloseButton label="Close payment panel" onClick={closeInvoicePayment} disabled={saving} />
            </header>
            <div className="finance-payment-panel-body">
              <div className="finance-payment-invoice-summary">
                <div><span>Invoice</span><strong>{getInvoiceDisplay(selectedInvoice)}</strong></div>
                <div><span>Patient</span><strong>{formatPatientName(selectedPatient)}</strong></div>
                <div><span>Outstanding</span><strong>{formatMoney(selectedInvoice.balance_due, selectedInvoice.currency_code)}</strong></div>
              </div>

              <div className="finance-payment-form">
                <label><span>Amount received</span><input type="number" min="0.01" step="0.01" value={paymentForm.amount} onChange={(event) => updateInvoicePaymentAmount(event.target.value)} /></label>
                <label><span>Payment date</span><input type="date" max={getLocalIsoDate()} value={paymentForm.payment_date} onChange={(event) => setPaymentForm((current) => ({ ...current, payment_date: event.target.value }))} /></label>
                <label><span>Payment method</span><select value={paymentForm.payment_method} onChange={(event) => setPaymentForm((current) => ({ ...current, payment_method: event.target.value }))}>{paymentMethodOptions.map((method) => <option key={method} value={method}>{formatLabel(method)}</option>)}</select></label>
                <label><span>Payer</span><input value={paymentForm.payer_name} onChange={(event) => setPaymentForm((current) => ({ ...current, payer_name: event.target.value }))} /></label>
                <label className="wide-field"><span>Payment reference</span><input value={paymentForm.payment_reference} onChange={(event) => setPaymentForm((current) => ({ ...current, payment_reference: event.target.value }))} /></label>
                <label className="wide-field"><span>Notes</span><textarea value={paymentForm.notes} onChange={(event) => setPaymentForm((current) => ({ ...current, notes: event.target.value }))} /></label>
                <label className="wide-field finance-proof-upload"><span>Proof of payment (optional)</span><input type="file" accept="application/pdf,image/jpeg,image/png" onChange={(event) => setPaymentProofFile(event.target.files?.[0] ?? null)} /><small>PDF, JPG or PNG · maximum 15 MB</small></label>
              </div>

              <div className={`finance-payment-outcome ${invoicePaymentRemaining > 0 ? 'is-short' : 'is-settled'}`}>
                {invoicePaymentRemaining > 0 ? (
                  <><strong>Short payment</strong><span>{formatMoney(invoicePaymentRemaining, selectedInvoice.currency_code)} will remain outstanding on this invoice.</span></>
                ) : (
                  <><strong>Invoice paid in full</strong><span>{invoicePaymentCredit > 0 ? `${formatMoney(invoicePaymentCredit, selectedInvoice.currency_code)} will remain as account credit.` : 'No balance will remain after this payment.'}</span></>
                )}
              </div>

              <div className="finance-actions-row finance-payment-panel-actions">
                <Button variant="secondary" onClick={closeInvoicePayment} disabled={saving}>Cancel</Button>
                <Button onClick={savePayment} disabled={saving || !canManageFinance}>{saving ? 'Logging...' : 'Log Payment'}</Button>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  )
}
