import type { Database } from './database.types.ts'

type PatientNameFields = Pick<Database['public']['Tables']['patients']['Row'], 'first_name' | 'last_name' | 'preferred_name'>
type InvoiceLike = Pick<
  Database['public']['Tables']['invoices']['Row'],
  'invoice_status' | 'payment_status' | 'balance_due' | 'due_date' | 'issued_at'
>

export const DEFAULT_PRACTICE_TIME_ZONE = 'Africa/Johannesburg'

export const draftInvoiceStatuses = ['draft', 'review_required', 'ready_to_confirm']
export const closedInvoiceStatuses = ['paid', 'voided', 'cancelled', 'written_off']
export const issuedInvoiceStatuses = ['issued', 'awaiting_payment', 'partially_paid', 'paid', 'overdue']

export function getPracticeTimeZone(timeZone?: string | null) {
  return timeZone?.trim() || DEFAULT_PRACTICE_TIME_ZONE
}

export function formatDateInTimeZone(date: Date, timeZone?: string | null) {
  const zone = getPracticeTimeZone(timeZone)
  try {
    const parts = new Intl.DateTimeFormat('en', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date)
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))
    return `${values.year}-${values.month}-${values.day}`
  } catch {
    const year = date.getFullYear()
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
  }
}

export function formatTimeInTimeZone(dateValue: string | null | undefined, timeZone?: string | null) {
  if (!dateValue) return 'No time'
  try {
    return new Date(dateValue).toLocaleTimeString('en-ZA', {
      timeZone: getPracticeTimeZone(timeZone),
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return new Date(dateValue).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' })
  }
}

export function formatDisplayDate(dateKey: string, timeZone?: string | null) {
  const date = new Date(`${dateKey}T12:00:00Z`)
  try {
    return date.toLocaleDateString('en-ZA', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: getPracticeTimeZone(timeZone),
    })
  } catch {
    return dateKey
  }
}

export function formatMoney(value: number | null | undefined, currency = 'ZAR') {
  return new Intl.NumberFormat('en-ZA', { style: 'currency', currency }).format(Number(value ?? 0))
}

export function formatLabel(value: string | null | undefined) {
  if (!value) return 'Not set'
  return value.replaceAll('_', ' ')
}

export function formatPatientPreferredName(patient: PatientNameFields | null | undefined) {
  if (!patient) return 'Unknown patient'
  const givenName = patient.preferred_name?.trim() || patient.first_name
  return `${givenName} ${patient.last_name}`.trim()
}

export function getBookingQueryWindow(now = new Date()) {
  const start = new Date(now.getTime() - 36 * 60 * 60 * 1000)
  const end = new Date(now.getTime() + 36 * 60 * 60 * 1000)
  return { startIso: start.toISOString(), endIso: end.toISOString() }
}

export function isDraftInvoiceStatus(status: string) {
  return draftInvoiceStatuses.includes(status)
}

export function isInvoiceReadyToIssue(invoice: Pick<InvoiceLike, 'invoice_status' | 'issued_at'>) {
  return invoice.invoice_status === 'confirmed' && !invoice.issued_at
}

export function isReceivableInvoice(invoice: InvoiceLike) {
  if (closedInvoiceStatuses.includes(invoice.invoice_status)) return false
  if (invoice.payment_status === 'paid') return false
  if (Number(invoice.balance_due ?? 0) <= 0) return false
  return Boolean(invoice.issued_at) || issuedInvoiceStatuses.includes(invoice.invoice_status)
}

export function isOverdueInvoice(invoice: InvoiceLike, todayKey: string) {
  return isReceivableInvoice(invoice) && Boolean(invoice.due_date) && invoice.due_date! < todayKey
}

export function daysPastDue(dueDate: string | null | undefined, todayKey: string) {
  if (!dueDate || dueDate >= todayKey) return 0
  const due = Date.parse(`${dueDate}T12:00:00Z`)
  const today = Date.parse(`${todayKey}T12:00:00Z`)
  if (!Number.isFinite(due) || !Number.isFinite(today)) return 0
  return Math.max(0, Math.round((today - due) / 86_400_000))
}

export function sortUnpaidInvoices<T extends { due_date: string | null }>(invoices: T[], todayKey: string) {
  return [...invoices].sort((left, right) => {
    const leftDays = daysPastDue(left.due_date, todayKey)
    const rightDays = daysPastDue(right.due_date, todayKey)
    if (leftDays !== rightDays) return rightDays - leftDays
    return (left.due_date ?? '9999').localeCompare(right.due_date ?? '9999')
  })
}

export function overdueBadgeTone(days: number): 'warning' | 'danger' {
  return days >= 14 ? 'danger' : 'warning'
}

export function getBookingStatusTone(status: string): 'neutral' | 'success' | 'warning' | 'danger' | 'info' {
  if (status === 'completed' || status === 'checked_in') return 'success'
  if (status === 'in_progress' || status === 'confirmed') return 'info'
  if (status === 'no_show' || status === 'cancelled') return 'danger'
  if (status === 'rescheduled' || status === 'draft') return 'warning'
  return 'neutral'
}

export function getInvoiceStatusTone(status: string): 'neutral' | 'success' | 'warning' | 'danger' | 'info' {
  if (status === 'paid') return 'success'
  if (status === 'overdue' || status === 'review_required') return 'warning'
  if (status === 'cancelled' || status === 'voided' || status === 'written_off') return 'danger'
  if (status === 'draft' || status === 'ready_to_confirm' || status === 'confirmed') return 'info'
  return 'neutral'
}
