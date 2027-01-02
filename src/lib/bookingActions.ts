import type { Database, Json } from './database.types'
import { isSupabaseConfigured, supabase } from './supabase'

type BookingRow = Database['public']['Tables']['bookings']['Row']
type BookingInsert = Database['public']['Tables']['bookings']['Insert']
type BookingUpdate = Database['public']['Tables']['bookings']['Update']
type BookingProcedureInsert = Database['public']['Tables']['booking_procedures']['Insert']
type PriceListItemRow = Database['public']['Tables']['price_list_items']['Row']

const allowedTransitions: Record<string, string[]> = {
  draft: ['scheduled'],
  scheduled: ['confirmed', 'cancelled', 'no_show'],
  confirmed: ['checked_in', 'cancelled', 'no_show'],
}

function requireClient() {
  if (!supabase || !isSupabaseConfigured) {
    throw new Error('Bookings are unavailable until the practice workspace is connected.')
  }
  return supabase
}

function workflowEventTypeForStatus(status: string) {
  if (status === 'scheduled') return 'booking_created'
  if (status === 'confirmed') return 'booking_confirmed'
  if (status === 'checked_in') return 'patient_checked_in'
  if (status === 'cancelled') return 'booking_cancelled'
  if (status === 'no_show') return 'no_show_recorded'
  return 'status_changed'
}

async function recordStatusHistory(input: {
  tenantId: string
  booking: BookingRow
  fromStatus: string | null
  eventType: string
  reason: string
  oldStartAt: string | null
  oldEndAt: string | null
  profileId: string | null
}) {
  const client = requireClient()
  const result = await client.from('booking_status_history').insert({
    tenant_id: input.tenantId,
    booking_id: input.booking.id,
    from_status: input.fromStatus,
    to_status: input.booking.booking_status,
    event_type: input.eventType,
    event_reason: input.reason,
    old_start_at: input.oldStartAt,
    old_end_at: input.oldEndAt,
    new_start_at: input.booking.start_at,
    new_end_at: input.booking.end_at,
    is_patient_visible: true,
    metadata: {} as Json,
    created_by_profile_id: input.profileId,
  })
  if (result.error) {
    throw new Error('The booking was saved, but the status history could not be recorded.')
  }
}

export async function updateBookingStatus(input: {
  tenantId: string
  booking: BookingRow
  nextStatus: string
  profileId: string | null
  cancellationReason?: string | null
  sessionId?: string | null
}) {
  const client = requireClient()
  if (input.booking.booking_status === input.nextStatus) {
    throw new Error(`This booking is already ${input.nextStatus.replaceAll('_', ' ')}.`)
  }

  if (input.sessionId && (input.nextStatus === 'cancelled' || input.nextStatus === 'no_show')) {
    if (input.nextStatus === 'cancelled') {
      const reason = input.cancellationReason?.trim()
      if (!reason) throw new Error('Cancellation reason is required.')
      const result = await client.rpc('cancel_session', {
        target_session_id: input.sessionId,
        cancellation_reason_input: reason,
      })
      if (result.error) throw new Error(result.error.message)
      return
    }
    const result = await client.rpc('record_session_no_show', { target_session_id: input.sessionId })
    if (result.error) throw new Error(result.error.message)
    return
  }

  if (!(allowedTransitions[input.booking.booking_status] ?? []).includes(input.nextStatus)) {
    throw new Error(`Cannot move this ${input.booking.booking_status.replaceAll('_', ' ')} booking to ${input.nextStatus.replaceAll('_', ' ')}.`)
  }

  let cancellationReason: string | null = null
  if (input.nextStatus === 'cancelled') {
    cancellationReason = input.cancellationReason?.trim() || null
    if (!cancellationReason) throw new Error('Cancellation reason is required.')
  }

  const now = new Date().toISOString()
  const statusPayload: BookingUpdate = {
    booking_status: input.nextStatus,
    updated_by_profile_id: input.profileId,
  }
  if (input.nextStatus === 'confirmed') statusPayload.session_ready = true
  if (input.nextStatus === 'checked_in') statusPayload.checked_in_at = now
  if (input.nextStatus === 'cancelled') {
    statusPayload.cancelled_at = now
    statusPayload.cancellation_reason = cancellationReason
    statusPayload.session_ready = false
    statusPayload.draft_invoice_ready = false
  }
  if (input.nextStatus === 'no_show') {
    statusPayload.no_show_at = now
    statusPayload.session_ready = false
  }

  const result = await client
    .from('bookings')
    .update(statusPayload)
    .eq('id', input.booking.id)
    .eq('tenant_id', input.tenantId)
    .select()
    .single()
  if (result.error) throw new Error(result.error.message)

  await recordStatusHistory({
    tenantId: input.tenantId,
    booking: result.data as BookingRow,
    fromStatus: input.booking.booking_status,
    eventType: workflowEventTypeForStatus(input.nextStatus),
    reason: cancellationReason ?? `Booking moved to ${input.nextStatus.replaceAll('_', ' ')}.`,
    oldStartAt: input.booking.start_at,
    oldEndAt: input.booking.end_at,
    profileId: input.profileId,
  })
}

export async function startSessionFromBooking(bookingId: string) {
  const client = requireClient()
  const result = await client.rpc('create_session_from_booking', { target_booking_id: bookingId })
  if (result.error) throw new Error(result.error.message)
  const sessionId = result.data?.[0]?.session_id
  if (!sessionId) throw new Error('The session could not be started from this booking.')
  return sessionId
}

export async function rescheduleBooking(input: {
  tenantId: string
  booking: BookingRow
  startAt: string
  endAt: string
  profileId: string | null
}) {
  const client = requireClient()
  if (['checked_in', 'in_progress', 'completed'].includes(input.booking.booking_status)) {
    throw new Error('Checked-in, in-progress and completed bookings cannot be rescheduled from this workspace yet.')
  }
  if (['cancelled', 'no_show', 'completed', 'rescheduled'].includes(input.booking.booking_status)) {
    throw new Error('This booking can no longer be moved.')
  }
  const start = new Date(input.startAt)
  const end = new Date(input.endAt)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
    throw new Error('Choose a valid new time.')
  }

  const result = await client
    .from('bookings')
    .update({
      start_at: start.toISOString(),
      end_at: end.toISOString(),
      duration_minutes: Math.round((end.getTime() - start.getTime()) / 60000),
      updated_by_profile_id: input.profileId,
    } satisfies BookingUpdate)
    .eq('id', input.booking.id)
    .eq('tenant_id', input.tenantId)
    .select()
    .single()
  if (result.error) throw new Error(result.error.message)

  await recordStatusHistory({
    tenantId: input.tenantId,
    booking: result.data as BookingRow,
    fromStatus: input.booking.booking_status,
    eventType: 'booking_rescheduled',
    reason: 'Booking moved to a new time.',
    oldStartAt: input.booking.start_at,
    oldEndAt: input.booking.end_at,
    profileId: input.profileId,
  })
}

export async function createMobileBooking(input: {
  tenantId: string
  timeZone: string
  profileId: string | null
  patientId: string
  therapistProfileId: string
  practiceLocationId: string
  priceListId: string | null
  priceListItem: PriceListItemRow | null
  startAt: Date
  durationMinutes: number
  roomLabel: string | null
}) {
  const client = requireClient()
  const end = new Date(input.startAt.getTime() + input.durationMinutes * 60000)
  const payload: BookingInsert = {
    tenant_id: input.tenantId,
    patient_id: input.patientId,
    therapist_profile_id: input.therapistProfileId,
    practice_location_id: input.practiceLocationId,
    price_list_id: input.priceListId,
    booking_status: 'scheduled',
    booking_type: 'standard',
    booking_source: 'internal',
    appointment_mode: 'in_person',
    start_at: input.startAt.toISOString(),
    end_at: end.toISOString(),
    duration_minutes: input.durationMinutes,
    timezone: input.timeZone,
    room_label: input.roomLabel,
    session_ready: true,
    draft_invoice_ready: Boolean(input.priceListItem),
    patient_link_visible: true,
    created_by_profile_id: input.profileId,
    updated_by_profile_id: input.profileId,
  }

  const bookingResult = await client.from('bookings').insert(payload).select().single()
  if (bookingResult.error) throw new Error(bookingResult.error.message)
  const booking = bookingResult.data as BookingRow

  if (input.priceListItem) {
    const item = input.priceListItem
    const procedure: BookingProcedureInsert = {
      tenant_id: input.tenantId,
      booking_id: booking.id,
      price_list_id: input.priceListId,
      price_list_item_id: item.id,
      procedure_name: item.procedure_name,
      procedure_code: item.procedure_code,
      description: item.description,
      unit_price: item.price,
      quantity: 1,
      discount_amount: 0,
      adjustment_amount: 0,
      line_total: item.price,
      duration_minutes: item.duration_minutes,
      currency_code: 'ZAR',
      is_billable: true,
      metadata: item.metadata ?? {},
      created_by_profile_id: input.profileId,
      updated_by_profile_id: input.profileId,
    }
    const procedureResult = await client.from('booking_procedures').insert(procedure)
    if (procedureResult.error) throw new Error(procedureResult.error.message)
  }

  await recordStatusHistory({
    tenantId: input.tenantId,
    booking,
    fromStatus: null,
    eventType: 'booking_created',
    reason: 'Booking created.',
    oldStartAt: null,
    oldEndAt: null,
    profileId: input.profileId,
  })

  return booking
}

export function combinePracticeDateTime(dateKey: string, time: string, timeZone: string) {
  const naive = `${dateKey}T${time}:00`
  const probe = new Date(`${naive}Z`)
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(probe)
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  const asUtc = Date.UTC(
    Number(values.year),
    Number(values.month) - 1,
    Number(values.day),
    Number(values.hour === '24' ? '0' : values.hour),
    Number(values.minute),
    Number(values.second),
  )
  const offset = asUtc - probe.getTime()
  return new Date(Date.UTC(
    Number(dateKey.slice(0, 4)),
    Number(dateKey.slice(5, 7)) - 1,
    Number(dateKey.slice(8, 10)),
    Number(time.slice(0, 2)),
    Number(time.slice(3, 5)),
  ) - offset)
}
