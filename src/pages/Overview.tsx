import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { useAuthorization } from '../auth/permissions'
import { EmptyState, ErrorState, LoadingState } from '../components/UiState'
import { Button, Card, StatusBadge } from '../components/ui'
import type { Database } from '../lib/database.types'
import {
  formatDateInTimeZone,
  formatDisplayDate,
  formatLabel,
  formatMoney,
  formatPatientPreferredName,
  formatTimeInTimeZone,
  getBookingQueryWindow,
  getBookingStatusTone,
  getInvoiceStatusTone,
  getPracticeTimeZone,
  isDraftInvoiceStatus,
  isInvoiceReadyToIssue,
  isOverdueInvoice,
  isReceivableInvoice,
} from '../lib/overview'
import { isSupabaseConfigured, supabase } from '../lib/supabase'

type BookingRow = Pick<
  Database['public']['Tables']['bookings']['Row'],
  'id' | 'patient_id' | 'therapist_profile_id' | 'practice_location_id' | 'booking_status' | 'appointment_mode' | 'start_at' | 'end_at' | 'room_label'
>
type PatientRow = Pick<Database['public']['Tables']['patients']['Row'], 'id' | 'first_name' | 'last_name' | 'preferred_name'>
type TherapistRow = Pick<Database['public']['Tables']['therapist_profiles']['Row'], 'id' | 'user_id' | 'display_name' | 'is_active'>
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
  const { activeTenant, identityLoading, user } = useAuth()
  const authorization = useAuthorization()
  const canViewBookings = authorization.canAccess('bookings')
  const canManageBookings = authorization.hasPermission('tenant.bookings.manage')
  const canManagePatients = authorization.hasPermission('tenant.patients.manage')
  const canViewFinance = authorization.canAccess('finance')
  const canReadFinanceRecords = authorization.hasRole('admin', 'finance')
  const isTherapist = authorization.hasRole('therapist')

  const [loading, setLoading] = useState(true)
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

  const loadOverview = useCallback(async () => {
    if (!activeTenant?.id || !supabase) {
      setBookings([])
      setPatients([])
      setTherapists([])
      setLocations([])
      setSessions([])
      setInvoices([])
      setLoading(false)
      setLoadError(isSupabaseConfigured ? '' : 'Supabase is not configured for this workspace yet.')
      return
    }

    setLoading(true)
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
          .select('id, user_id, display_name, is_active')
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
    }
  }, [activeTenant?.id, canReadFinanceRecords, canViewBookings])

  useEffect(() => {
    if (identityLoading) return
    void loadOverview()
  }, [identityLoading, loadOverview])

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

  const invoicesToIssue = useMemo(
    () => invoices.filter((invoice) => isDraftInvoiceStatus(invoice.invoice_status) || isInvoiceReadyToIssue(invoice)),
    [invoices],
  )

  const unpaidInvoices = useMemo(
    () => invoices.filter((invoice) => isReceivableInvoice(invoice)).sort((left, right) => (left.due_date ?? '9999').localeCompare(right.due_date ?? '9999')),
    [invoices],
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

  const billingTaskCount = sessionsToBill.length + invoicesToIssue.length
  const currencyCode = unpaidInvoices[0]?.currency_code ?? invoices[0]?.currency_code ?? 'ZAR'

  if (identityLoading || loading) {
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
      <Card className="overview-welcome-card">
        <div>
          <span>Daily command centre</span>
          <h3>{activeTenant.trading_name || activeTenant.practice_name}</h3>
          <p>
            {formatDisplayDate(todayKey, timeZone)}
            {isTherapist ? ' · showing the work that needs your attention today' : ' · today’s bookings, billing and accounts in one place'}
          </p>
        </div>
        <div className="overview-welcome-actions">
          <StatusBadge tone="info">{authorization.role ?? 'workspace'}</StatusBadge>
          <Button variant="secondary" onClick={() => void loadOverview()}>Refresh</Button>
        </div>
      </Card>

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
              {canViewBookings && <Link className="ui-button ui-button-ghost" to="/bookings">Open calendar</Link>}
            </div>
          </div>

          {visibleBookings.length ? (
            <div className="overview-list">
              {visibleBookings.map((booking) => {
                const patient = patientById.get(booking.patient_id)
                const therapist = booking.therapist_profile_id ? therapistById.get(booking.therapist_profile_id) : null
                const location = booking.practice_location_id ? locationById.get(booking.practice_location_id) : null
                const isOwn = Boolean(authenticatedTherapist && booking.therapist_profile_id === authenticatedTherapist.id)
                const bookingDate = booking.start_at ? formatDateInTimeZone(new Date(booking.start_at), timeZone) : todayKey
                return (
                  <article className={`overview-list-item ${isTherapist && isOwn ? 'is-own' : ''}`.trim()} key={booking.id}>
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
                      <StatusBadge tone={getBookingStatusTone(booking.booking_status)}>{formatLabel(booking.booking_status)}</StatusBadge>
                      {canViewBookings && (
                        <Link className="overview-inline-link" to={`/bookings?booking=${booking.id}&date=${bookingDate}`}>Open</Link>
                      )}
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
              actions={canManageBookings ? <Link className="ui-button ui-button-primary" to="/bookings?new=1">New booking</Link> : undefined}
            />
          )}
        </Card>

        <Card className="overview-panel overview-actions-panel">
          <div className="overview-panel-heading">
            <div>
              <span>Quick actions</span>
              <h3>Start the next task</h3>
            </div>
          </div>
          <div className="overview-action-grid">
            {canManageBookings && <Link className="ui-button ui-button-primary" to="/bookings?new=1">New Booking</Link>}
            {canManagePatients && canManageBookings && <Link className="ui-button ui-button-secondary" to="/bookings?new=1">New Patient</Link>}
            {canViewFinance && <Link className="ui-button ui-button-secondary" to="/finance">Finance / Invoices</Link>}
            {canViewBookings && <Link className="ui-button ui-button-ghost" to="/bookings">Open Calendar</Link>}
          </div>
          {!canManageBookings && !canManagePatients && !canViewFinance && (
            <p className="overview-muted-copy">Your role can review today’s work from this page. Creating bookings or invoices stays with the roles that manage those areas.</p>
          )}
          {canManagePatients && (
            <p className="overview-muted-copy">New patients are added from the New Booking workflow, so their first appointment and record stay together.</p>
          )}
        </Card>

        {canReadFinanceRecords && (
          <>
            <Card className="overview-panel">
              <div className="overview-panel-heading">
                <div>
                  <span>Needs billing</span>
                  <h3>Invoices to issue</h3>
                </div>
                <Link className="ui-button ui-button-ghost" to="/finance">Open Finance</Link>
              </div>

              {billingTaskCount ? (
                <div className="overview-list">
                  {sessionsToBill.map((session) => {
                    const patient = patientById.get(session.patient_id)
                    const therapist = session.therapist_profile_id ? therapistById.get(session.therapist_profile_id) : null
                    return (
                      <article className="overview-list-item" key={`session-${session.id}`}>
                        <time>{session.completed_at ? formatTimeInTimeZone(session.completed_at, timeZone) : 'Done'}</time>
                        <div>
                          <strong>{formatPatientPreferredName(patient)}</strong>
                          <span>
                            Completed session
                            {therapist ? ` · ${therapist.display_name}` : ''}
                            {session.completed_at ? ` · ${formatDateInTimeZone(new Date(session.completed_at), timeZone)}` : ''}
                          </span>
                        </div>
                        <div className="overview-list-meta">
                          <StatusBadge tone="warning">Not invoiced</StatusBadge>
                          <Link className="overview-inline-link" to={`/finance?section=accounts&patient=${session.patient_id}`}>Bill</Link>
                        </div>
                      </article>
                    )
                  })}
                  {invoicesToIssue.map((invoice) => {
                    const patient = patientById.get(invoice.patient_id)
                    return (
                      <article className="overview-list-item" key={invoice.id}>
                        <time>{invoice.invoice_number ?? invoice.draft_reference}</time>
                        <div>
                          <strong>{formatPatientPreferredName(patient)}</strong>
                          <span>
                            {isInvoiceReadyToIssue(invoice) ? 'Confirmed invoice ready to issue' : 'Draft invoice waiting for review'}
                          </span>
                        </div>
                        <div className="overview-list-meta">
                          <StatusBadge tone={getInvoiceStatusTone(invoice.invoice_status)}>{formatLabel(invoice.invoice_status)}</StatusBadge>
                          <Link className="overview-inline-link" to={`/finance?invoice=${invoice.id}`}>Open</Link>
                        </div>
                      </article>
                    )
                  })}
                </div>
              ) : (
                <EmptyState
                  title="Nothing waiting to be billed"
                  description="Completed sessions and draft invoices will appear here when they need to be confirmed or issued."
                  actions={<Link className="ui-button ui-button-secondary" to="/finance">Open Finance</Link>}
                />
              )}
            </Card>

            <Card className="overview-panel">
              <div className="overview-panel-heading">
                <div>
                  <span>Accounts</span>
                  <h3>Unpaid and overdue</h3>
                </div>
                <Link className="ui-button ui-button-ghost" to="/finance">Open invoices</Link>
              </div>

              <div className="overview-account-summary">
                <div>
                  <span>Outstanding balance</span>
                  <strong>{formatMoney(outstandingTotal, currencyCode)}</strong>
                </div>
                <div className={overdueInvoices.length ? 'is-alert' : ''}>
                  <span>Past due</span>
                  <strong>{formatMoney(overdueTotal, currencyCode)}</strong>
                </div>
              </div>

              {unpaidInvoices.length ? (
                <div className="overview-list">
                  {unpaidInvoices.map((invoice) => {
                    const patient = patientById.get(invoice.patient_id)
                    const overdue = isOverdueInvoice(invoice, todayKey)
                    return (
                      <article className={`overview-list-item ${overdue ? 'is-overdue' : ''}`.trim()} key={invoice.id}>
                        <time>{invoice.due_date ?? 'No due date'}</time>
                        <div>
                          <strong>{formatPatientPreferredName(patient)}</strong>
                          <span>
                            {invoice.invoice_number ?? invoice.draft_reference}
                            {' · '}
                            {formatMoney(invoice.balance_due, invoice.currency_code)} due
                          </span>
                        </div>
                        <div className="overview-list-meta">
                          <StatusBadge tone={overdue ? 'danger' : 'warning'}>{overdue ? 'Overdue' : 'Unpaid'}</StatusBadge>
                          <Link className="overview-inline-link" to={`/finance?invoice=${invoice.id}`}>Open</Link>
                        </div>
                      </article>
                    )
                  })}
                </div>
              ) : (
                <EmptyState
                  title="No unpaid invoices"
                  description="Issued invoices with a remaining balance will show here, including any that are already past their due date."
                />
              )}
            </Card>
          </>
        )}
      </div>
    </div>
  )
}
