import type { Json } from './database.types.ts'
import { formatDateInTimeZone, getPracticeTimeZone } from './overview.ts'
import { getDisplayedSessionStatus } from './sessionStatus.ts'

export const WRAP_UP_STEPS = ['invoice', 'note', 'feedback', 'todos', 'summary'] as const
export type WrapUpStep = (typeof WRAP_UP_STEPS)[number]

export const WRAP_UP_STEP_LABELS: Record<WrapUpStep, string> = {
  invoice: 'Confirm invoice',
  note: 'Process note',
  feedback: 'Feedback & Communication',
  todos: 'Add to-dos',
  summary: 'Wrap-up summary',
}

export type WrapUpQueueItem = {
  sessionId: string
  bookingId: string
  patientId: string
  patientName: string
  startAt: string | null
  endAt: string | null
  sessionStatus: string
  bookingStatus: string
  invoiceStatus: string | null
  processNoteOutstanding: boolean
}

type QueueBooking = {
  id: string
  patient_id: string
  booking_status: string
  start_at: string | null
  end_at: string | null
}

type QueueSession = {
  id: string
  booking_id: string
  patient_id: string
  session_status: string
  scheduled_start_at?: string | null
  scheduled_end_at?: string | null
}

type QueueInvoice = {
  session_id: string | null
  invoice_status: string
  deleted_at?: string | null
}

const CLOSED_INVOICE_STATUSES = new Set(['cancelled', 'voided'])
const CONFIRMED_INVOICE_STATUSES = new Set([
  'confirmed',
  'issued',
  'awaiting_payment',
  'partially_paid',
  'paid',
  'overdue',
])

export function wrapUpTodayButtonLabel(count: number) {
  return `Wrap up today (${count})`
}

export function wrapUpStepNumber(step: WrapUpStep) {
  if (step === 'summary') return 4
  return WRAP_UP_STEPS.indexOf(step) + 1
}

export function isInvoiceConfirmed(status: string | null | undefined) {
  return Boolean(status && CONFIRMED_INVOICE_STATUSES.has(status))
}

function billingCycleFromMetadata(metadata: Json | null | undefined) {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return null
  return typeof metadata.billing_cycle === 'string' ? metadata.billing_cycle : null
}

export function wrapUpBillingNotice(patientName: string) {
  return `${patientName}'s billing details are incomplete. Add them to confirm this invoice.`
}

export function patientCanSelfBill(input: {
  firstName?: string | null
  lastName?: string | null
  email?: string | null
  phone?: string | null
}) {
  const name = `${input.firstName ?? ''} ${input.lastName ?? ''}`.trim()
  return Boolean(name && (input.email?.trim() || input.phone?.trim()))
}

export function invoiceDestinationLabel(input: {
  billingMetadata?: Json | null
  recipientEmail?: string | null
}) {
  const cycle = billingCycleFromMetadata(input.billingMetadata)
  const email = input.recipientEmail?.trim()
  if (cycle === 'per_statement') return 'Added to the monthly statement'
  if (cycle === 'per_invoice') return email ? `Emailed to ${email}` : 'Emailed when a billing email is on file'
  const emailPart = email ? `Emailed to ${email}` : 'Emailed when a billing email is on file'
  return `${emailPart} and added to the monthly statement`
}

export function invoiceIssuedSummary(input: {
  invoiceNumber?: string | null
  delivery?: Json | null
  fallbackDestination?: string
}) {
  const invoiceLabel = input.invoiceNumber?.trim() ? `Invoice ${input.invoiceNumber.trim()} issued` : 'Invoice issued'
  const delivery = input.delivery && typeof input.delivery === 'object' && !Array.isArray(input.delivery)
    ? input.delivery
    : null
  if (!delivery) return input.fallbackDestination ? `${invoiceLabel}, ${input.fallbackDestination.charAt(0).toLowerCase()}${input.fallbackDestination.slice(1)}` : invoiceLabel

  const parts = [invoiceLabel]
  const recipient = typeof delivery.recipient_email === 'string' ? delivery.recipient_email.trim() : ''
  if (delivery.emailed === true && recipient) parts.push(`emailed to ${recipient}`)
  else if (delivery.email_queued === true && !recipient) parts.push('email waiting for a billing address')
  if (delivery.added_to_statement === true) {
    const month = typeof delivery.statement_month === 'string' && delivery.statement_month.trim()
      ? delivery.statement_month.trim()
      : 'this month'
    parts.push(`added to ${month} statement`)
  }
  return parts.join(', ')
}

export function toDateTimeLocal(dateValue: string | null | undefined) {
  if (!dateValue) return ''
  const date = new Date(dateValue)
  if (Number.isNaN(date.getTime())) return ''
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
  return localDate.toISOString().slice(0, 16)
}

export function fromDateTimeLocal(value: string) {
  return new Date(value).toISOString()
}

export function selectTodayWrapUpSessions(input: {
  bookings: QueueBooking[]
  sessions: QueueSession[]
  invoices?: QueueInvoice[]
  patientNameById: Map<string, string>
  processNoteOutstandingBySessionId?: Map<string, boolean>
  todayKey: string
  timeZone?: string | null
  now?: Date | number
}): WrapUpQueueItem[] {
  const timeZone = getPracticeTimeZone(input.timeZone)
  const now = input.now ?? Date.now()
  const bookingById = new Map(input.bookings.map((booking) => [booking.id, booking]))
  const invoiceBySessionId = new Map<string, QueueInvoice>()
  for (const invoice of input.invoices ?? []) {
    if (!invoice.session_id || invoice.deleted_at || CLOSED_INVOICE_STATUSES.has(invoice.invoice_status)) continue
    invoiceBySessionId.set(invoice.session_id, invoice)
  }

  const items: WrapUpQueueItem[] = []
  for (const session of input.sessions) {
    if (['cancelled', 'no_show'].includes(session.session_status)) continue
    const booking = bookingById.get(session.booking_id)
    if (!booking || ['cancelled', 'no_show', 'draft', 'rescheduled'].includes(booking.booking_status)) continue

    const startAt = booking.start_at ?? session.scheduled_start_at ?? null
    const endAt = booking.end_at ?? session.scheduled_end_at ?? null
    const dayKey = startAt ? formatDateInTimeZone(new Date(startAt), timeZone) : ''
    if (dayKey !== input.todayKey) continue

    const displayed = getDisplayedSessionStatus({
      sessionStatus: session.session_status,
      bookingStatus: booking.booking_status,
      startAt,
      endAt,
      now,
      timeZone,
    })
    const invoice = invoiceBySessionId.get(session.id) ?? null
    const invoiceOutstanding = !isInvoiceConfirmed(invoice?.invoice_status)
    const processNoteOutstanding = input.processNoteOutstandingBySessionId?.get(session.id) ?? false
    const awaitingCompletion = displayed.key === 'awaiting_completion'
    const completedButOpen = session.session_status === 'completed' && (invoiceOutstanding || processNoteOutstanding)
    if (!awaitingCompletion && !completedButOpen) continue

    items.push({
      sessionId: session.id,
      bookingId: booking.id,
      patientId: session.patient_id,
      patientName: input.patientNameById.get(session.patient_id) ?? 'Unknown patient',
      startAt,
      endAt,
      sessionStatus: session.session_status,
      bookingStatus: booking.booking_status,
      invoiceStatus: invoice?.invoice_status ?? null,
      processNoteOutstanding,
    })
  }

  const bookingIdsWithSession = new Set(input.sessions.map((session) => session.booking_id))
  const sessionReadyStatuses = new Set(['scheduled', 'confirmed', 'checked_in', 'in_progress'])
  for (const booking of input.bookings) {
    if (bookingIdsWithSession.has(booking.id)) continue
    if (!sessionReadyStatuses.has(booking.booking_status)) continue
    if (!booking.end_at) continue

    const dayKey = booking.start_at ? formatDateInTimeZone(new Date(booking.start_at), timeZone) : ''
    if (dayKey !== input.todayKey) continue

    const displayed = getDisplayedSessionStatus({
      sessionStatus: null,
      bookingStatus: booking.booking_status,
      startAt: booking.start_at,
      endAt: booking.end_at,
      now,
      timeZone,
    })
    if (displayed.key !== 'awaiting_completion') continue

    items.push({
      sessionId: '',
      bookingId: booking.id,
      patientId: booking.patient_id,
      patientName: input.patientNameById.get(booking.patient_id) ?? 'Unknown patient',
      startAt: booking.start_at,
      endAt: booking.end_at,
      sessionStatus: 'not_started',
      bookingStatus: booking.booking_status,
      invoiceStatus: null,
      processNoteOutstanding: true,
    })
  }

  return items.sort((left, right) => (left.startAt ?? '').localeCompare(right.startAt ?? ''))
}

export function appendResourcesToFeedbackBody(body: string, resourceText: string) {
  const trimmedBody = body.trim()
  const trimmedResources = resourceText.trim()
  if (!trimmedResources) return trimmedBody
  return `${trimmedBody}\n\n${trimmedResources}`
}
