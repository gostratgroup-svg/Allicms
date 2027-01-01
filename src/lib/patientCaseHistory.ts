import type { Json } from './database.types.ts'

export type HistorySessionCard = {
  sessionId: string | null
  bookingId: string | null
  startAt: string | null
  endAt: string | null
  service: string
  therapist: string
  calendarColor?: string | null
  place: string
  missingBooking: boolean
}

export type HistoryCommunicationDetail = {
  sender: string
  recipients: string[]
  subject: string
  body: string
  resources: Array<{ title: string; shareUrl: string }>
  deliveryStatus: string
}

export function readHistoryBookingId(event: {
  event_type: string
  source_table: string | null
  source_id: string | null
  metadata: Json
}) {
  if (event.metadata && typeof event.metadata === 'object' && !Array.isArray(event.metadata)) {
    const bookingId = (event.metadata as { booking_id?: unknown }).booking_id
    if (typeof bookingId === 'string' && bookingId.trim()) return bookingId
  }
  return null
}

export function isSessionCompletedHistoryEvent(event: { event_type: string; event_title: string }) {
  return event.event_type === 'session_completed' || event.event_title === 'Session completed'
}

export function isCommunicationHistoryEvent(event: { event_type: string; source_table: string | null }) {
  return event.event_type === 'feedback_communication_sent' || event.source_table === 'patient_feedback_communications'
}

export function formatHistoryPlace(input: {
  appointmentMode?: string | null
  roomLabel?: string | null
  locationName?: string | null
}) {
  if ((input.appointmentMode ?? '').toLowerCase() === 'online') return 'Online'
  return input.roomLabel?.trim() || input.locationName?.trim() || 'Room not set'
}

export function formatHistoryTimeRange(startAt: string | null, endAt: string | null) {
  if (!startAt) return 'Time not recorded'
  const start = new Date(startAt)
  if (Number.isNaN(start.getTime())) return 'Time not recorded'
  const date = new Intl.DateTimeFormat('en-ZA', { dateStyle: 'medium' }).format(start)
  const startTime = new Intl.DateTimeFormat('en-ZA', { timeStyle: 'short' }).format(start)
  if (!endAt) return `${date} · ${startTime}`
  const end = new Date(endAt)
  if (Number.isNaN(end.getTime())) return `${date} · ${startTime}`
  const endTime = new Intl.DateTimeFormat('en-ZA', { timeStyle: 'short' }).format(end)
  return `${date} · ${startTime} – ${endTime}`
}

export function summariseDeliveryStatus(statuses: Array<string | null | undefined>, fallback?: string | null) {
  const values = statuses.filter((status): status is string => Boolean(status))
  if (!values.length) return fallback || 'Email status unknown'
  if (values.every((status) => status === 'accepted' || status === 'dry_run')) return 'Email sent'
  if (values.some((status) => status === 'failed' || status === 'bounced' || status === 'complained')) return 'Email failed'
  if (values.some((status) => status === 'delayed')) return 'Email delayed'
  if (values.some((status) => status === 'pending' || status === 'queued' || status === 'ready')) return 'Email queued'
  return fallback || values[0]
}
