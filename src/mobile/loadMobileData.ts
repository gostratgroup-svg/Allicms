import type { Database } from '../lib/database.types'
import { formatClockDateTime, formatClockTime } from '../lib/formatTime'
import { formatDateInTimeZone, formatMoney, formatPatientPreferredName, getPracticeTimeZone } from '../lib/overview'
import { getMobileSessionPill } from '../lib/mobileSessionStatus'
import { loadTodayWrapUpQueue } from '../lib/todayWrapUpQueue'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import type {
  MobileDaySession,
  MobileLocation,
  MobilePatientProfile,
  MobilePatientSummary,
  MobileServiceOption,
  MobileSessionDetail,
  MobileTherapist,
} from './types'
import { formatAgeLabel } from '../lib/mobileSessionStatus'

type BookingRow = Pick<
  Database['public']['Tables']['bookings']['Row'],
  'id' | 'patient_id' | 'therapist_profile_id' | 'practice_location_id' | 'booking_status' | 'start_at' | 'end_at' | 'duration_minutes' | 'room_label'
>
type PatientRow = Pick<
  Database['public']['Tables']['patients']['Row'],
  'id' | 'first_name' | 'last_name' | 'preferred_name' | 'phone' | 'email' | 'date_of_birth' | 'patient_number' | 'patient_status'
>
type SessionRow = Pick<Database['public']['Tables']['sessions']['Row'], 'id' | 'booking_id' | 'session_status'>
type ProcedureRow = Pick<Database['public']['Tables']['booking_procedures']['Row'], 'booking_id' | 'procedure_name'>
type TherapistRow = Pick<Database['public']['Tables']['therapist_profiles']['Row'], 'id' | 'user_id' | 'display_name' | 'is_active'>
type LocationRow = Pick<
  Database['public']['Tables']['practice_locations']['Row'],
  'id' | 'location_name' | 'address_line_1' | 'suburb' | 'city' | 'room_venue_notes' | 'is_active'
>

function requireClient() {
  if (!supabase || !isSupabaseConfigured) {
    throw new Error('This workspace is not connected yet.')
  }
  return supabase
}

function locationAddress(location: LocationRow | undefined) {
  if (!location) return ''
  return [location.address_line_1, location.suburb, location.city].filter(Boolean).join(', ')
}

function mapTherapists(rows: TherapistRow[]): MobileTherapist[] {
  return rows.map((row) => ({
    id: row.id,
    userId: row.user_id,
    displayName: row.display_name,
    isActive: row.is_active,
  }))
}

function mapLocations(rows: LocationRow[]): MobileLocation[] {
  return rows.map((row) => ({
    id: row.id,
    name: row.location_name,
    address: locationAddress(row),
    roomLabel: row.room_venue_notes,
    isActive: row.is_active,
  }))
}

export async function loadPracticeLookups(tenantId: string) {
  const client = requireClient()
  const [patientsResult, therapistsResult, locationsResult, listsResult, itemsResult] = await Promise.all([
    client.from('patients').select('id, first_name, last_name, preferred_name, phone, email, date_of_birth, patient_number, patient_status').eq('tenant_id', tenantId).is('deleted_at', null).order('last_name'),
    client.from('therapist_profiles').select('id, user_id, display_name, is_active').eq('tenant_id', tenantId).is('deleted_at', null),
    client.from('practice_locations').select('id, location_name, address_line_1, suburb, city, room_venue_notes, is_active').eq('tenant_id', tenantId).is('deleted_at', null),
    client.from('price_lists').select('id, is_active').eq('tenant_id', tenantId).is('deleted_at', null),
    client.from('price_list_items').select('id, price_list_id, procedure_name, duration_minutes, price, is_active').eq('tenant_id', tenantId).is('deleted_at', null),
  ])
  const firstError = patientsResult.error || therapistsResult.error || locationsResult.error || listsResult.error || itemsResult.error
  if (firstError) throw new Error(firstError.message)

  const activeListIds = new Set((listsResult.data ?? []).filter((list) => list.is_active !== false).map((list) => list.id))
  const services: MobileServiceOption[] = (itemsResult.data ?? [])
    .filter((item) => item.is_active !== false && activeListIds.has(item.price_list_id))
    .map((item) => ({
      id: item.id,
      priceListId: item.price_list_id,
      name: item.procedure_name,
      durationMinutes: item.duration_minutes || 60,
      price: item.price,
    }))

  const patients: MobilePatientSummary[] = ((patientsResult.data ?? []) as PatientRow[])
    .filter((patient) => !['inactive', 'archived', 'merged'].includes(patient.patient_status))
    .map((patient) => ({
      id: patient.id,
      name: formatPatientPreferredName(patient),
      phone: patient.phone,
      email: patient.email,
      dateOfBirth: patient.date_of_birth,
      patientNumber: patient.patient_number,
    }))

  return {
    patients,
    therapists: mapTherapists((therapistsResult.data ?? []) as TherapistRow[]),
    locations: mapLocations((locationsResult.data ?? []) as LocationRow[]),
    services,
  }
}

export async function loadMobileDaySessions(input: {
  tenantId: string
  timeZone?: string | null
  dateKey: string
  therapistProfileId?: string | null
}) {
  const client = requireClient()
  const timeZone = getPracticeTimeZone(input.timeZone)
  const start = new Date(`${input.dateKey}T00:00:00`)
  const windowStart = new Date(start.getTime() - 36 * 60 * 60 * 1000).toISOString()
  const windowEnd = new Date(start.getTime() + 60 * 60 * 60 * 1000).toISOString()

  const [bookingsResult, sessionsResult, proceduresResult, lookups, wrapUpItems] = await Promise.all([
    client.from('bookings').select('id, patient_id, therapist_profile_id, practice_location_id, booking_status, start_at, end_at, duration_minutes, room_label').eq('tenant_id', input.tenantId).is('deleted_at', null).gte('start_at', windowStart).lt('start_at', windowEnd).order('start_at'),
    client.from('sessions').select('id, booking_id, session_status').eq('tenant_id', input.tenantId).is('deleted_at', null),
    client.from('booking_procedures').select('booking_id, procedure_name').eq('tenant_id', input.tenantId).is('deleted_at', null),
    loadPracticeLookups(input.tenantId),
    input.dateKey === formatDateInTimeZone(new Date(), timeZone)
      ? loadTodayWrapUpQueue(input.tenantId, timeZone).catch(() => [])
      : Promise.resolve([]),
  ])
  if (bookingsResult.error) throw new Error(bookingsResult.error.message)
  if (sessionsResult.error) throw new Error(sessionsResult.error.message)
  if (proceduresResult.error) throw new Error(proceduresResult.error.message)

  const patients = new Map(lookups.patients.map((patient) => [patient.id, patient]))
  const therapists = new Map(lookups.therapists.map((therapist) => [therapist.id, therapist]))
  const locations = new Map(lookups.locations.map((location) => [location.id, location]))
  const sessionByBooking = new Map((sessionsResult.data ?? []).map((session) => [session.booking_id, session as SessionRow]))
  const serviceByBooking = new Map<string, string>()
  for (const procedure of (proceduresResult.data ?? []) as ProcedureRow[]) {
    if (!serviceByBooking.has(procedure.booking_id)) serviceByBooking.set(procedure.booking_id, procedure.procedure_name)
  }
  const wrapUpBookingIds = new Set(wrapUpItems.map((item) => item.bookingId))

  const sessions: MobileDaySession[] = ((bookingsResult.data ?? []) as BookingRow[])
    .filter((booking) => booking.start_at && formatDateInTimeZone(new Date(booking.start_at), timeZone) === input.dateKey)
    .filter((booking) => !['cancelled', 'rescheduled'].includes(booking.booking_status))
    .filter((booking) => !input.therapistProfileId || booking.therapist_profile_id === input.therapistProfileId)
    .map((booking) => {
      const patient = patients.get(booking.patient_id)
      const therapist = booking.therapist_profile_id ? therapists.get(booking.therapist_profile_id) : undefined
      const location = booking.practice_location_id ? locations.get(booking.practice_location_id) : undefined
      const session = sessionByBooking.get(booking.id)
      return {
        bookingId: booking.id,
        sessionId: session?.id ?? null,
        patientId: booking.patient_id,
        patientName: patient?.name ?? 'Unknown patient',
        serviceName: serviceByBooking.get(booking.id) || 'Session',
        startAt: booking.start_at as string,
        endAt: booking.end_at || booking.start_at as string,
        therapistId: booking.therapist_profile_id,
        therapistName: therapist?.displayName ?? 'Therapist',
        locationName: location?.name || booking.room_label || 'Practice',
        locationAddress: location?.address || '',
        bookingStatus: booking.booking_status,
        sessionStatus: session?.session_status ?? null,
        pill: getMobileSessionPill({
          bookingStatus: booking.booking_status,
          sessionStatus: session?.session_status,
          startAt: booking.start_at,
          endAt: booking.end_at,
          timeZone,
          needsWrapUp: wrapUpBookingIds.has(booking.id),
        }),
        phone: patient?.phone ?? null,
      }
    })

  return { sessions, wrapUpItems, lookups, timeZone }
}

export async function loadMobileSessionDetail(input: {
  tenantId: string
  bookingId: string
  timeZone?: string | null
  canViewClinical: boolean
}) {
  const client = requireClient()
  const bookingResult = await client.from('bookings').select('*').eq('id', input.bookingId).eq('tenant_id', input.tenantId).is('deleted_at', null).maybeSingle()
  if (bookingResult.error) throw new Error(bookingResult.error.message)
  if (!bookingResult.data) throw new Error('This booking could not be found.')
  const booking = bookingResult.data
  const dateKey = booking.start_at
    ? formatDateInTimeZone(new Date(booking.start_at), getPracticeTimeZone(input.timeZone))
    : formatDateInTimeZone(new Date(), getPracticeTimeZone(input.timeZone))
  const day = await loadMobileDaySessions({ tenantId: input.tenantId, timeZone: input.timeZone, dateKey })
  const session = day.sessions.find((item) => item.bookingId === booking.id)
  if (!session) throw new Error('This booking is no longer on the calendar.')

  const [patientResult, medicalResult, notesResult] = await Promise.all([
    client.from('patients').select('date_of_birth, phone').eq('id', booking.patient_id).maybeSingle(),
    client.from('patient_medical_information').select('has_medical_aid, medical_aid_name, medical_aid_plan').eq('patient_id', booking.patient_id).eq('tenant_id', input.tenantId).is('deleted_at', null).maybeSingle(),
    input.canViewClinical
      ? client.from('clinical_notes').select('id, note_title, created_at, latest_version_id').eq('tenant_id', input.tenantId).eq('patient_id', booking.patient_id).eq('note_type', 'process_note').is('deleted_at', null).order('created_at', { ascending: false }).limit(1)
      : Promise.resolve({ data: [], error: null }),
  ])
  if (patientResult.error) throw new Error(patientResult.error.message)
  if (medicalResult.error) throw new Error(medicalResult.error.message)
  if (notesResult.error) throw new Error(notesResult.error.message)

  let lastNoteSummary = 'No previous note yet.'
  const latestNote = notesResult.data?.[0]
  if (latestNote?.latest_version_id) {
    const versionResult = await client.from('clinical_note_versions').select('free_text_content').eq('id', latestNote.latest_version_id).maybeSingle()
    const body = versionResult.data?.free_text_content?.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
    if (body) lastNoteSummary = body.length > 180 ? `${body.slice(0, 177)}…` : body
  }

  const medical = medicalResult.data
  const medicalAid = medical?.has_medical_aid
    ? [medical.medical_aid_name, medical.medical_aid_plan].filter(Boolean).join(' · ') || 'Medical aid on file'
    : 'No medical aid'

  const detail: MobileSessionDetail = {
    ...session,
    phone: patientResult.data?.phone ?? session.phone,
    ageLabel: formatAgeLabel(patientResult.data?.date_of_birth),
    medicalAid,
    lastNoteSummary,
    booking: {
      id: booking.id,
      booking_status: booking.booking_status,
      start_at: booking.start_at,
      end_at: booking.end_at,
      duration_minutes: booking.duration_minutes,
    },
  }
  return detail
}

export async function loadMobilePatients(tenantId: string) {
  const lookups = await loadPracticeLookups(tenantId)
  return lookups.patients
}

export async function loadMobilePatientProfile(input: {
  tenantId: string
  patientId: string
  timeZone?: string | null
  canViewClinical: boolean
  canViewFinance: boolean
  canViewBookings: boolean
}): Promise<MobilePatientProfile> {
  const client = requireClient()
  const timeZone = getPracticeTimeZone(input.timeZone)
  const [patientResult, bookingsResult, invoicesResult, notesResult] = await Promise.all([
    client.from('patients').select('id, first_name, last_name, preferred_name, phone, email, date_of_birth, patient_number, patient_status').eq('id', input.patientId).eq('tenant_id', input.tenantId).is('deleted_at', null).maybeSingle(),
    input.canViewBookings
      ? client.from('bookings').select('id, start_at, booking_status').eq('tenant_id', input.tenantId).eq('patient_id', input.patientId).is('deleted_at', null).gte('start_at', new Date().toISOString()).order('start_at').limit(5)
      : Promise.resolve({ data: [], error: null }),
    input.canViewFinance
      ? client.from('invoices').select('balance_due, invoice_status, payment_status, currency_code').eq('tenant_id', input.tenantId).eq('patient_id', input.patientId).is('deleted_at', null)
      : Promise.resolve({ data: [], error: null }),
    input.canViewClinical
      ? client.from('clinical_notes').select('id, note_title, created_at, note_status, latest_version_id').eq('tenant_id', input.tenantId).eq('patient_id', input.patientId).eq('note_type', 'process_note').is('deleted_at', null).order('created_at', { ascending: false }).limit(8)
      : Promise.resolve({ data: [], error: null }),
  ])
  if (patientResult.error) throw new Error(patientResult.error.message)
  if (!patientResult.data) throw new Error('This patient could not be found.')
  if (bookingsResult.error) throw new Error(bookingsResult.error.message)
  if (invoicesResult.error) throw new Error(invoicesResult.error.message)
  if (notesResult.error) throw new Error(notesResult.error.message)

  const nextBooking = (bookingsResult.data ?? []).find((booking) => !['cancelled', 'rescheduled', 'no_show'].includes(booking.booking_status))
  const outstanding = (invoicesResult.data ?? [])
    .filter((invoice) => !['cancelled', 'voided', 'paid', 'written_off'].includes(invoice.invoice_status) && invoice.payment_status !== 'paid')
    .reduce((total, invoice) => total + Number(invoice.balance_due ?? 0), 0)
  const currency = invoicesResult.data?.[0]?.currency_code ?? 'ZAR'

  const notes = []
  for (const note of notesResult.data ?? []) {
    let summary = 'Open on the full site for the complete note.'
    if (note.latest_version_id) {
      const versionResult = await client.from('clinical_note_versions').select('free_text_content').eq('id', note.latest_version_id).maybeSingle()
      const body = versionResult.data?.free_text_content?.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
      if (body) summary = body.length > 140 ? `${body.slice(0, 137)}…` : body
    }
    notes.push({
      id: note.id,
      title: note.note_title || 'Process note',
      dateLabel: formatClockDateTime(note.created_at, timeZone),
      summary,
    })
  }

  const patient = patientResult.data
  return {
    patient: {
      id: patient.id,
      name: formatPatientPreferredName(patient),
      phone: patient.phone,
      email: patient.email,
      dateOfBirth: patient.date_of_birth,
      patientNumber: patient.patient_number,
    },
    nextBookingLabel: nextBooking?.start_at ? formatClockDateTime(nextBooking.start_at, timeZone) : 'No upcoming booking',
    outstandingLabel: input.canViewFinance ? formatMoney(outstanding, currency) : 'Hidden for this role',
    notes,
    canViewNotes: input.canViewClinical,
    canViewFinance: input.canViewFinance,
  }
}

export function formatMobileDateLabel(date: Date, timeZone: string) {
  return date.toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone,
  })
}

export function formatMobileTime(value: string, timeZone: string) {
  return formatClockTime(value, timeZone)
}
