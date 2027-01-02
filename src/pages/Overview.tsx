import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { useAuthorization } from '../auth/permissions'
import { EmptyState, ErrorState, LoadingState } from '../components/UiState'
import { OverviewTodoPanel } from '../components/overview/OverviewTodoPanel'
import { OverviewWrapUpAction } from '../components/overview/OverviewWrapUpAction'
import { OverviewUnpaidCard } from '../components/overview/OverviewUnpaidCard'
import { Button, ButtonLink, Card, StatusBadge } from '../components/ui'
import type { Database } from '../lib/database.types'
import {
  formatDateInTimeZone,
  formatLabel,
  formatMoney,
  formatPatientPreferredName,
  formatTimeInTimeZone,
  getBookingQueryWindow,
  getPracticeTimeZone,
  isDraftInvoiceStatus,
  isInvoiceReadyToIssue,
  isOverdueInvoice,
  isReceivableInvoice,
  sortUnpaidInvoices,
} from '../lib/overview'
import { beginOverviewRefresh, endOverviewRefresh, OVERVIEW_REFRESH_EVENT } from '../lib/overviewRefresh'
import { overviewBookingCalendarHref } from '../lib/formatTime'
import { getDisplayedSessionStatus } from '../lib/sessionStatus'
import { useNow } from '../lib/useNow'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import { TherapistCalendarColourLegend } from '../components/TherapistCalendarColourPicker'
import { therapistColourStyle } from '../lib/therapistCalendarColour'

type BookingRow = Pick<
  Database['public']['Tables']['bookings']['Row'],
  'id' | 'patient_id' | 'therapist_profile_id' | 'practice_location_id' | 'booking_status' | 'appointment_mode' | 'start_at' | 'end_at' | 'room_label'
>
type PatientRow = Pick<Database['public']['Tables']['patients']['Row'], 'id' | 'first_name' | 'last_name' | 'preferred_name'>
type TherapistRow = Pick<Database['public']['Tables']['therapist_profiles']['Row'], 'id' | 'user_id' | 'display_name' | 'is_active' | 'calendar_color'>
type LocationRow = Pick<Database['public']['Tables']['practice_locations']['Row'], 'id' | 'location_name'>
type SessionRow = Pick<
  Database['public']['Tables']['sessions']['Row'],
  'id' | 'patient_id' | 'therapist_profile_id' | 'practice_location_id' | 'session_status' | 'completed_at' | 'scheduled_start_at'
>
type InvoiceRow = Pick<
  Database['public']['Tables']['invoices']['Row'],
  | 'id'
  | 'patient_id'
  | 'session_id'
  | 'invoice_status'
  | 'payment_status'
  | 'balance_due'
  | 'due_date'
  | 'issued_at'
  | 'invoice_number'
  | 'draft_reference'
  | 'currency_code'
  | 'invoice_date'
>

type TherapistBookingScope = 'mine' | 'practice'

const hiddenBookingStatuses = ['cancelled', 'rescheduled']

export function OverviewPage() {
  const navigate = useNavigate()
  const { activeTenant, identityLoading, user } = useAuth()
  const authorization = useAuthorization()
  const canViewBookings = authorization.canAccess('bookings')
  const canManageBookings = authorization.hasPermission('tenant.bookings.manage')
  const canReadFinanceRecords = authorization.hasRole('admin', 'finance')
  const isTherapist = authorization.hasRole('therapist')

  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const hasLoadedRef = useRef(false)
  const [loadError, setLoadError] = useState('')
  const [bookings, setBookings] = useState<BookingRow[]>([])
  const [patients, setPatients] = useState<PatientRow[]>([])
  const [therapists, setTherapists] = useState<TherapistRow[]>([])
  const [locations, setLocations] = useState<LocationRow[]>([])
  const [sessions, setSessions] = useState<SessionRow[]>([])
  const [invoices, setInvoices] = useState<InvoiceRow[]>([])
  const [therapistScope, setTherapistScope] = useState<TherapistBookingScope>('mine')

  const timeZone = getPracticeTimeZone(activeTenant?.time_zone)
  const todayKey = formatDateInTimeZone(new Date(), timeZone)
  const now = useNow()

  const loadOverview = useCallback(async (options?: { refresh?: boolean }) => {
    const isRefresh = Boolean(options?.refresh && hasLoadedRef.current)
    if (!activeTenant?.id || !supabase) {
      setBookings([])
      setPatients([])
      setTherapists([])
      setLocations([])
      setSessions([])
      setInvoices([])
      setLoading(false)
      setRefreshing(false)
      setLoadError(isSupabaseConfigured ? '' : 'Supabase is not configured for this workspace yet.')
      return
    }

    if (isRefresh) {
      setRefreshing(true)
      beginOverviewRefresh()
    } else {
      setLoading(true)
    }
    setLoadError('')

    const tenantId = activeTenant.id
    const bookingWindow = getBookingQueryWindow()

    try {
      const [
        bookingsResult,
        patientsResult,
        therapistsResult,
        locationsResult,
        sessionsResult,
        invoicesResult,
      ] = await Promise.all([
        canViewBookings
          ? supabase
              .from('bookings')
              .select('id, patient_id, therapist_profile_id, practice_location_id, booking_status, appointment_mode, start_at, end_at, room_label')
              .eq('tenant_id', tenantId)
              .is('deleted_at', null)
              .gte('start_at', bookingWindow.startIso)
              .lt('start_at', bookingWindow.endIso)
              .order('start_at', { ascending: true })
          : Promise.resolve({ data: [] as BookingRow[], error: null }),
        supabase
          .from('patients')
          .select('id, first_name, last_name, preferred_name')
          .eq('tenant_id', tenantId)
          .is('deleted_at', null),
        supabase
          .from('therapist_profiles')
          .select('id, user_id, display_name, is_active, calendar_color')
          .eq('tenant_id', tenantId)
          .is('deleted_at', null),
        supabase
          .from('practice_locations')
          .select('id, location_name')
          .eq('tenant_id', tenantId)
          .is('deleted_at', null),
        canReadFinanceRecords
          ? supabase
              .from('sessions')
              .select('id, patient_id, therapist_profile_id, practice_location_id, session_status, completed_at, scheduled_start_at')
              .eq('tenant_id', tenantId)
              .eq('session_status', 'completed')
              .is('deleted_at', null)
              .order('completed_at', { ascending: false })
          : Promise.resolve({ data: [] as SessionRow[], error: null }),
        canReadFinanceRecords
          ? supabase
              .from('invoices')
              .select('id, patient_id, session_id, invoice_status, payment_status, balance_due, due_date, issued_at, invoice_number, draft_reference, currency_code, invoice_date')
              .eq('tenant_id', tenantId)
              .is('deleted_at', null)
              .order('invoice_date', { ascending: false })
          : Promise.resolve({ data: [] as InvoiceRow[], error: null }),
      ])

      if (bookingsResult.error) throw bookingsResult.error
      if (patientsResult.error) throw patientsResult.error
      if (therapistsResult.error) throw therapistsResult.error
      if (locationsResult.error) throw locationsResult.error
      if (sessionsResult.error) throw sessionsResult.error
      if (invoicesResult.error) throw invoicesResult.error

      setBookings((bookingsResult.data ?? []) as BookingRow[])
      setPatients((patientsResult.data ?? []) as PatientRow[])
      setTherapists((therapistsResult.data ?? []) as TherapistRow[])
      setLocations((locationsResult.data ?? []) as LocationRow[])
      setSessions((sessionsResult.data ?? []) as SessionRow[])
      setInvoices((invoicesResult.data ?? []) as InvoiceRow[])
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Overview could not be loaded.')
    } finally {
      setLoading(false)
      setRefreshing(false)
      hasLoadedRef.current = true
      if (isRefresh) endOverviewRefresh()
    }
  }, [activeTenant?.id, canReadFinanceRecords, canViewBookings])

  useEffect(() => {
    if (identityLoading) return
    void loadOverview()
  }, [identityLoading, loadOverview])

  useEffect(() => {
    const refresh = () => void loadOverview({ refresh: true })
    window.addEventListener(OVERVIEW_REFRESH_EVENT, refresh)
    return () => window.removeEventListener(OVERVIEW_REFRESH_EVENT, refresh)
  }, [loadOverview])

  const patientById = useMemo(() => new Map(patients.map((patient) => [patient.id, patient])), [patients])
  const therapistById = useMemo(() => new Map(therapists.map((therapist) => [therapist.id, therapist])), [therapists])
  const locationById = useMemo(() => new Map(locations.map((location) => [location.id, location])), [locations])
  const authenticatedTherapist = useMemo(
    () => therapists.find((therapist) => therapist.user_id === user?.id && therapist.is_active) ?? null,
    [therapists, user?.id],
  )

  const todaysBookings = useMemo(() => {
    return bookings
      .filter((booking) => {
        if (!booking.start_at) return false
        if (hiddenBookingStatuses.includes(booking.booking_status)) return false
        return formatDateInTimeZone(new Date(booking.start_at), timeZone) === todayKey
      })
      .sort((left, right) => (left.start_at ?? '').localeCompare(right.start_at ?? ''))
  }, [bookings, timeZone, todayKey])

  const visibleBookings = useMemo(() => {
    if (!isTherapist || therapistScope === 'practice' || !authenticatedTherapist) return todaysBookings
    return todaysBookings.filter((booking) => booking.therapist_profile_id === authenticatedTherapist.id)
  }, [authenticatedTherapist, isTherapist, therapistScope, todaysBookings])

  const legendTherapists = useMemo(() => {
    const ids = new Set(visibleBookings.map((booking) => booking.therapist_profile_id).filter(Boolean))
    const shown = therapists.filter((therapist) => ids.has(therapist.id))
    return shown.length > 1 ? shown : []
  }, [therapists, visibleBookings])

  const invoicedSessionIds = useMemo(() => {
    const ids = new Set<string>()
    invoices.forEach((invoice) => {
      if (invoice.session_id && !['cancelled', 'voided'].includes(invoice.invoice_status)) ids.add(invoice.session_id)
    })
    return ids
  }, [invoices])

  const sessionsToBill = useMemo(
    () => sessions.filter((session) => session.session_status === 'completed' && !invoicedSessionIds.has(session.id)),
    [invoicedSessionIds, sessions],
  )

  const unpaidInvoices = useMemo(
    () => sortUnpaidInvoices(invoices.filter((invoice) => isReceivableInvoice(invoice)), todayKey),
    [invoices, todayKey],
  )

  const overdueInvoices = useMemo(
    () => unpaidInvoices.filter((invoice) => isOverdueInvoice(invoice, todayKey)),
    [todayKey, unpaidInvoices],
  )

  const outstandingTotal = useMemo(
    () => unpaidInvoices.reduce((total, invoice) => total + Number(invoice.balance_due ?? 0), 0),
    [unpaidInvoices],
  )

  const overdueTotal = useMemo(
    () => overdueInvoices.reduce((total, invoice) => total + Number(invoice.balance_due ?? 0), 0),
    [overdueInvoices],
  )

  const invoicesToIssueCount = invoices.filter((invoice) => isDraftInvoiceStatus(invoice.invoice_status) || isInvoiceReadyToIssue(invoice)).length
  const billingTaskCount = sessionsToBill.length + invoicesToIssueCount
  const currencyCode = unpaidInvoices[0]?.currency_code ?? invoices[0]?.currency_code ?? 'ZAR'

  if (identityLoading || (loading && !refreshing)) {
    return <LoadingState title="Loading overview" description="Preparing today’s bookings and practice tasks." />
  }

  if (!activeTenant) {
    return <ErrorState title="Workspace unavailable" description="Select a practice workspace to open the daily overview." />
  }

  if (loadError) {
    return (
      <ErrorState
        title="Overview unavailable"
        description={loadError}
        actions={<Button variant="secondary" onClick={() => void loadOverview()}>Try again</Button>}
      />
    )
  }

  return (
    <div className="overview-dashboard">
      <section className={`overview-kpi-grid ${canReadFinanceRecords ? '' : 'is-compact'}`.trim()} aria-label="Today’s practice totals">
        <Card className="overview-kpi-card">
          <span>Today’s bookings</span>
          <strong>{visibleBookings.length}</strong>
          <small>{isTherapist && therapistScope === 'mine' ? 'Your appointments today' : 'Appointments in the practice today'}</small>
        </Card>
        {canReadFinanceRecords && (
          <>
            <Card className="overview-kpi-card">
              <span>Needs billing</span>
              <strong>{billingTaskCount}</strong>
              <small>Sessions and invoices waiting to be issued</small>
            </Card>
            <Card className="overview-kpi-card">
              <span>Outstanding</span>
              <strong>{formatMoney(outstandingTotal, currencyCode)}</strong>
              <small>{unpaidInvoices.length} unpaid invoice{unpaidInvoices.length === 1 ? '' : 's'}</small>
            </Card>
            <Card className={`overview-kpi-card ${overdueInvoices.length ? 'is-alert' : ''}`.trim()}>
              <span>Overdue</span>
              <strong>{overdueInvoices.length}</strong>
              <small>{overdueInvoices.length ? `${formatMoney(overdueTotal, currencyCode)} past due` : 'No past-due balances'}</small>
            </Card>
          </>
        )}
      </section>

      <div className="overview-main-grid">
        <Card className="overview-panel overview-bookings-panel">
          <div className="overview-panel-heading">
            <div>
              <span>Today’s bookings</span>
              <h3>Appointments</h3>
            </div>
            <div className="overview-panel-actions">
              {isTherapist && authenticatedTherapist && (
                <div className="overview-scope-toggle" role="group" aria-label="Appointment filter">
                  <button type="button" className={therapistScope === 'mine' ? 'active' : ''} onClick={() => setTherapistScope('mine')}>Mine</button>
                  <button type="button" className={therapistScope === 'practice' ? 'active' : ''} onClick={() => setTherapistScope('practice')}>Practice</button>
                </div>
              )}
              <OverviewWrapUpAction />
              {canViewBookings && <ButtonLink variant="ghost" to="/bookings">Open calendar</ButtonLink>}
            </div>
          </div>

          <TherapistCalendarColourLegend therapists={legendTherapists} />

          {visibleBookings.length ? (
            <div className="overview-list">
              {visibleBookings.map((booking) => {
                const patient = patientById.get(booking.patient_id)
                const therapist = booking.therapist_profile_id ? therapistById.get(booking.therapist_profile_id) : null
                const location = booking.practice_location_id ? locationById.get(booking.practice_location_id) : null
                const isOwn = Boolean(authenticatedTherapist && booking.therapist_profile_id === authenticatedTherapist.id)
                const bookingDate = booking.start_at ? formatDateInTimeZone(new Date(booking.start_at), timeZone) : todayKey
                const displayedStatus = getDisplayedSessionStatus({
                  bookingStatus: booking.booking_status,
                  startAt: booking.start_at,
                  endAt: booking.end_at,
                  now,
                  timeZone,
                })
                const bookingHref = overviewBookingCalendarHref(booking.id, bookingDate)
                const openBooking = () => {
                  if (canViewBookings) navigate(bookingHref)
                }
                const colourStyle = therapistColourStyle(therapist?.calendar_color)
                return (
                  <article
                    className={`overview-list-item ${isTherapist && isOwn ? 'is-own' : ''} ${canViewBookings ? 'is-clickable' : ''} ${colourStyle ? 'has-therapist-colour' : ''}`.trim()}
                    style={colourStyle}
                    key={booking.id}
                    role={canViewBookings ? 'link' : undefined}
                    tabIndex={canViewBookings ? 0 : undefined}
                    aria-label={canViewBookings ? `Show ${formatPatientPreferredName(patient)} on the week calendar` : undefined}
                    onClick={(event) => {
                      if (!canViewBookings) return
                      if ((event.target as HTMLElement).closest('a, button')) return
                      openBooking()
                    }}
                    onKeyDown={(event) => {
                      if (!canViewBookings) return
                      if (event.key !== 'Enter' && event.key !== ' ') return
                      if ((event.target as HTMLElement).closest('a, button')) return
                      event.preventDefault()
                      openBooking()
                    }}
                  >
                    <time>{formatTimeInTimeZone(booking.start_at, timeZone)}</time>
                    <div>
                      <strong>{formatPatientPreferredName(patient)}</strong>
                      <span>
                        {therapist?.display_name ?? 'Therapist not assigned'}
                        {' · '}
                        {location?.location_name ?? booking.room_label ?? 'Location not set'}
                        {' · '}
                        {formatLabel(booking.appointment_mode)}
                      </span>
                    </div>
                    <div className="overview-list-meta">
                      <StatusBadge tone={displayedStatus.tone}>{displayedStatus.label}</StatusBadge>
                    </div>
                  </article>
                )
              })}
            </div>
          ) : (
            <EmptyState
              title={todaysBookings.length === 0 ? 'No bookings today' : 'No appointments in this view'}
              description={
                todaysBookings.length === 0
                  ? 'When the first appointment is booked, it will appear here with the time, patient, therapist and status.'
                  : 'Switch to Practice to see the rest of today’s calendar, or open Bookings to add an appointment.'
              }
              actions={canManageBookings ? <ButtonLink to="/bookings?new=1">New booking</ButtonLink> : undefined}
            />
          )}
        </Card>

        <OverviewTodoPanel />

        {canReadFinanceRecords && (
          <>
            <OverviewUnpaidCard
              invoices={unpaidInvoices}
              patients={patients}
              todayKey={todayKey}
              outstandingTotal={outstandingTotal}
              overdueTotal={overdueTotal}
              currencyCode={currencyCode}
              overdueCount={overdueInvoices.length}
            />
          </>
        )}
      </div>
    </div>
  )
}
