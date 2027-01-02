import type { Database, Json } from './database.types'
import { validateIcd10Codes } from './icd10.ts'

type InvoiceRow = Database['public']['Tables']['invoices']['Row']
type InvoiceLineRow = Database['public']['Tables']['invoice_lines']['Row']
type InvoicePartySnapshotRow = Database['public']['Tables']['invoice_party_snapshots']['Row']
type InvoiceIssuerSnapshotRow = Database['public']['Tables']['invoice_issuer_snapshots']['Row']

export const editableInvoiceStatuses = ['draft', 'review_required', 'ready_to_confirm']
export const confirmableInvoiceStatuses = ['draft', 'ready_to_confirm']
export const issuedInvoicePaymentStatuses = ['issued', 'awaiting_payment', 'partially_paid', 'paid', 'overdue']

export type InvoiceConfirmDetail = {
  invoice: InvoiceRow
  lines: InvoiceLineRow[]
  partySnapshot: InvoicePartySnapshotRow | null
  issuerSnapshot: InvoiceIssuerSnapshotRow | null
}

export type InvoiceDraftForm = {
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

export type InvoiceLineDraft = {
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

export function getMetadataText(metadata: Json, key: string) {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return ''
  const value = metadata[key]
  return typeof value === 'string' ? value : ''
}

export function formatJsonAddress(value: Json) {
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

export function getInvoiceDraftForm(detail: InvoiceConfirmDetail | null): InvoiceDraftForm {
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

export function getInvoiceLineDraft(line?: InvoiceLineRow, order = 1): InvoiceLineDraft {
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

export function validateInvoiceLineDraft(draft: InvoiceLineDraft) {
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
  const icd10Error = validateIcd10Codes(draft.icd10_code)
  if (icd10Error) return icd10Error
  return ''
}

export function validateInvoiceReadyToConfirm(
  detail: InvoiceConfirmDetail | null,
  form: InvoiceDraftForm,
  drafts: InvoiceLineDraft[],
) {
  if (!detail) return 'Invoice details are still loading.'
  const invoice = detail.invoice
  if (!editableInvoiceStatuses.includes(invoice.invoice_status)) return 'Only draft invoices can be prepared for confirmation.'
  if (invoice.reconciliation_required) return 'Resolve reconciliation before confirming this invoice.'
  if (!form.due_date) return 'Due date is required.'
  if (toNumber(form.payment_terms_days, -1) < 0) return 'Payment terms must be zero or more days.'
  if (!invoice.currency_code || invoice.currency_code.length !== 3) return 'Invoice currency is required.'
  if (!form.patient_full_name.trim()) return 'Add the patient name on the patient file.'
  if (!form.responsible_party_name.trim() && !form.billing_email.trim()) return 'Add a responsible person or billing email on the patient file.'
  if (!form.practice_name.trim() && !form.therapist_name.trim()) return 'Add the practice or therapist name in Practice Setup.'
  if (!form.practice_email.trim() && !form.practice_phone.trim()) return 'Add a practice email or phone in Practice Setup.'
  if (!detail.issuerSnapshot?.bank_name || !detail.issuerSnapshot.bank_account_number) return 'Add the practice bank details in Practice Setup before confirming.'
  if (!drafts.length) return 'At least one invoice line is required.'
  const invalidLine = drafts.find((draft) => validateInvoiceLineDraft(draft))
  if (invalidLine) return validateInvoiceLineDraft(invalidLine)
  if (invoice.total_amount < 0 || invoice.balance_due < 0) return 'Invoice totals require review before confirmation.'
  return ''
}

export function getFriendlyInvoiceError(error: unknown, fallback: string) {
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
  if (message.includes('Only review-required invoices')) return 'Only invoices waiting for review can be marked ready to confirm.'
  if (message.includes('requires at least one line')) return 'The invoice needs at least one line item before confirmation.'
  if (message.includes('requires a due date')) return 'Add a due date before confirming this invoice.'
  if (message.includes('requires reconciliation')) return 'This invoice needs reconciliation before it can be confirmed.'
  if (message.includes('Only confirmed invoices can be issued')) return 'Only confirmed invoices can be issued.'
  if (message.includes('Only confirmed, eligible')) return 'Only confirmed, eligible invoices can be issued.'
  if (message.includes('duplicate key') || message.includes('23505')) return 'This action was already recorded. Refreshing will show the latest invoice state.'
  return message
}
