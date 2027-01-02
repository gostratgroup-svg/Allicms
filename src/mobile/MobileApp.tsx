import { useCallback, useEffect, useMemo, useState } from 'react'
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { useAuthorization } from '../auth/permissions'
import { combinePracticeDateTime, createMobileBooking, rescheduleBooking, startSessionFromBooking, updateBookingStatus } from '../lib/bookingActions'
import { mobileAddBookingHref, mobileEndOfDayHref, mobilePatientHref, mobileSessionHref, mobileTabForPath, mobileWrapUpHref, isDesktopOnlyMobilePath } from '../lib/mobileDeepLinks'
import { formatSessionCountdown } from '../lib/mobileSessionStatus'
import { formatDateInTimeZone, getPracticeTimeZone } from '../lib/overview'
import { formatStaffGreeting, getStaffFirstName } from '../lib/greeting'
import { useNow } from '../lib/useNow'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import { onboardingClient } from '../lib/onboardingClient'
import type { Database } from '../lib/database.types'
import { loadMobileDaySessions, loadMobilePatientProfile, loadMobilePatients, loadMobileSessionDetail, loadPracticeLookups, formatMobileDateLabel, formatMobileTime } from './loadMobileData'
import { MobileHeader, MobilePill, MobileShell } from './MobileShell'
import { MobileWrapUp } from './MobileWrapUp'
import type { MobileDaySession, MobilePatientProfile, MobilePatientSummary, MobileServiceOption, MobileSessionDetail, MobileTherapist } from './types'
import type { WrapUpQueueItem } from '../lib/sessionWrapUp'

type BookingRow = Database['public']['Tables']['bookings']['Row']

export function MobileApp({
  onOpenFullSite,
}: {
  onOpenFullSite: () => void
}) {
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const tab = mobileTabForPath(location.pathname)
  const bookingId = searchParams.get('booking')
  const wrapUp = searchParams.get('wrapup') === '1'
  const endOfDay = searchParams.get('endofday') === '1'
  const adding = searchParams.get('new') === '1'
  const patientId = searchParams.get('patient')
  const hideTabs = Boolean(bookingId || wrapUp || endOfDay || adding || patientId || isDesktopOnlyMobilePath(location.pathname))

  if (location.pathname === '/' || location.pathname === '/dashboard') {
    return <Navigate to="/overview" replace />
  }
  if (location.pathname === '/calendar' || location.pathname === '/appointments') {
    return <Navigate to="/bookings" replace />
  }

  return (
    <MobileShell tab={tab} hideTabs={hideTabs}>
      {isDesktopOnlyMobilePath(location.pathname) && <DesktopOnlyScreen onOpenFullSite={onOpenFullSite} />}
      {!isDesktopOnlyMobilePath(location.pathname) && wrapUp && (
        <MobileWrapUp bookingId={bookingId} sessionId={searchParams.get('session')} onClose={() => window.history.back()} />
      )}
      {!isDesktopOnlyMobilePath(location.pathname) && !wrapUp && endOfDay && <EndOfDayScreen />}
      {!isDesktopOnlyMobilePath(location.pathname) && !wrapUp && !endOfDay && adding && <AddBookingScreen />}
      {!isDesktopOnlyMobilePath(location.pathname) && !wrapUp && !endOfDay && !adding && bookingId && <SessionDetailScreen bookingId={bookingId} />}
      {!isDesktopOnlyMobilePath(location.pathname) && !wrapUp && !endOfDay && !adding && !bookingId && patientId && <PatientProfileScreen patientId={patientId} />}
      {!isDesktopOnlyMobilePath(location.pathname) && !wrapUp && !endOfDay && !adding && !bookingId && !patientId && tab === 'today' && <TodayScreen />}
      {!isDesktopOnlyMobilePath(location.pathname) && !wrapUp && !endOfDay && !adding && !bookingId && !patientId && tab === 'calendar' && <CalendarScreen />}
      {!isDesktopOnlyMobilePath(location.pathname) && !wrapUp && !endOfDay && !adding && !bookingId && !patientId && tab === 'patients' && <PatientsScreen />}
      {!isDesktopOnlyMobilePath(location.pathname) && !wrapUp && !endOfDay && !adding && !bookingId && !patientId && tab === 'more' && (
        <MoreScreen onOpenFullSite={onOpenFullSite} />
      )}
    </MobileShell>
  )
}

function DesktopOnlyScreen({ onOpenFullSite }: { onOpenFullSite: () => void }) {
  const navigate = useNavigate()
  return (
    <div className="mobile-stack">
      <MobileHeader title="Full site" subtitle="This part of AlliDesk stays on the desktop layout." onBack={() => navigate('/overview')} />
      <div className="mobile-empty">Practice setup, price lists, staff and Super Admin are not on the phone view.</div>
      <button type="button" className="mobile-primary" onClick={onOpenFullSite}>Open full site</button>
    </div>
  )
}

function TodayScreen() {
  const navigate = useNavigate()
  const { activeTenant, profile, user } = useAuth()
  const authorization = useAuthorization()
  const timeZone = getPracticeTimeZone(activeTenant?.time_zone)
  const nowMs = useNow()
  const now = new Date(nowMs)
  const todayKey = formatDateInTimeZone(now, timeZone)
  const isTherapist = authorization.hasRole('therapist')
  const canFilter = authorization.hasRole('admin', 'receptionist', 'finance')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [sessions, setSessions] = useState<MobileDaySession[]>([])
  const [wrapUpItems, setWrapUpItems] = useState<WrapUpQueueItem[]>([])
  const [therapists, setTherapists] = useState<MobileTherapist[]>([])
  const [therapistFilter, setTherapistFilter] = useState('all')

  const load = useCallback(async () => {
    if (!activeTenant?.id) return
    setLoading(true)
    setError('')
    try {
      const lookups = await loadPracticeLookups(activeTenant.id)
      const mine = lookups.therapists.find((therapist) => therapist.userId === user?.id)
      const therapistProfileId = isTherapist ? mine?.id ?? null : therapistFilter === 'all' ? null : therapistFilter
      const day = await loadMobileDaySessions({
        tenantId: activeTenant.id,
        timeZone,
        dateKey: todayKey,
        therapistProfileId,
      })
      setSessions(day.sessions)
      setWrapUpItems(day.wrapUpItems.filter((item) => !therapistProfileId || day.sessions.some((session) => session.bookingId === item.bookingId)))
      setTherapists(lookups.therapists.filter((therapist) => therapist.isActive))
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Today could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [activeTenant?.id, isTherapist, therapistFilter, timeZone, todayKey, user?.id])

  useEffect(() => { void load() }, [load])

  const nextSession = sessions.find((session) => new Date(session.endAt).getTime() > nowMs && session.pill !== 'done') ?? sessions[0]
  const greeting = formatStaffGreeting(getStaffFirstName(profile?.first_name), now, timeZone)

  return (
    <div className="mobile-stack">
      <MobileHeader title={greeting} subtitle={formatMobileDateLabel(now, timeZone)} />
      {canFilter && (
        <label className="mobile-field mobile-filter">
          <span>Therapist</span>
          <select value={therapistFilter} onChange={(event) => setTherapistFilter(event.target.value)}>
            <option value="all">Whole practice</option>
            {therapists.map((therapist) => <option key={therapist.id} value={therapist.id}>{therapist.displayName}</option>)}
          </select>
        </label>
      )}
      {wrapUpItems.length > 0 && (
        <button type="button" className="mobile-banner" onClick={() => navigate(mobileEndOfDayHref())}>
          {wrapUpItems.length} session{wrapUpItems.length === 1 ? '' : 's'} need wrap-up
        </button>
      )}
      {loading && <div className="mobile-empty">Loading today…</div>}
      {error && <div className="mobile-error">{error}</div>}
      {!loading && nextSession && (
        <button type="button" className="mobile-next-card" onClick={() => navigate(mobileSessionHref(nextSession.bookingId))}>
          <span>Next session</span>
          <strong>{nextSession.patientName}</strong>
          <p>{formatMobileTime(nextSession.startAt, timeZone)} · {nextSession.serviceName}</p>
          <p>{formatSessionCountdown(nextSession.startAt, now)}</p>
        </button>
      )}
      {!loading && sessions.length === 0 && <div className="mobile-empty">No sessions booked for today.</div>}
      <div className="mobile-session-list">
        {sessions.map((session) => (
          <button type="button" className="mobile-session-card" key={session.bookingId} onClick={() => navigate(mobileSessionHref(session.bookingId))}>
            <time>{formatMobileTime(session.startAt, timeZone)}</time>
            <div>
              <strong>{session.patientName}</strong>
              <span>{session.serviceName}{canFilter ? ` · ${session.therapistName}` : ''}</span>
            </div>
            <MobilePill pill={session.pill} />
          </button>
        ))}
      </div>
    </div>
  )
}

function SessionDetailScreen({ bookingId }: { bookingId: string }) {
  const navigate = useNavigate()
  const { activeTenant, profile } = useAuth()
  const authorization = useAuthorization()
  const timeZone = getPracticeTimeZone(activeTenant?.time_zone)
  const canManage = authorization.hasPermission('tenant.bookings.manage')
  const [detail, setDetail] = useState<MobileSessionDetail | null>(null)
  const [booking, setBooking] = useState<BookingRow | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [rescheduleOpen, setRescheduleOpen] = useState(false)
  const [nextDate, setNextDate] = useState('')
  const [nextTime, setNextTime] = useState('')

  const load = useCallback(async () => {
    if (!activeTenant?.id) return
    try {
      const next = await loadMobileSessionDetail({
        tenantId: activeTenant.id,
        bookingId,
        timeZone,
        canViewClinical: authorization.hasPermission('tenant.clinical.view'),
      })
      setDetail(next)
      if (supabase) {
        const bookingResult = await supabase.from('bookings').select('*').eq('id', bookingId).maybeSingle()
        setBooking(bookingResult.data as BookingRow | null)
        if (bookingResult.data?.start_at) {
          const start = new Date(bookingResult.data.start_at)
          setNextDate(formatDateInTimeZone(start, timeZone))
          setNextTime(formatMobileTime(bookingResult.data.start_at, timeZone))
        }
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'This session could not be opened.')
    }
  }, [activeTenant?.id, authorization, bookingId, timeZone])

  useEffect(() => { void load() }, [load])

  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    setError('')
    try {
      await work()
      await load()
    } catch (workError) {
      setError(workError instanceof Error ? workError.message : 'That action could not be completed.')
    } finally {
      setBusy(false)
    }
  }

  if (!detail && !error) return <div className="mobile-empty">Opening session…</div>
  if (!detail) return <div className="mobile-error">{error}</div>

  const mapsQuery = encodeURIComponent(detail.locationAddress || detail.locationName)

  return (
    <div className="mobile-stack">
      <MobileHeader title={detail.patientName} subtitle={`${formatMobileTime(detail.startAt, timeZone)} · ${detail.serviceName}`} onBack={() => navigate(-1)} />
      {error && <div className="mobile-error">{error}</div>}
      <article className="mobile-card" style={{ padding: 16 }}>
        <p>{detail.ageLabel}</p>
        <p>{detail.medicalAid}</p>
        <p>{detail.locationName}{detail.locationAddress ? ` · ${detail.locationAddress}` : ''}</p>
        <MobilePill pill={detail.pill} />
      </article>
      <div className="mobile-actions">
        {canManage && detail.bookingStatus === 'scheduled' && (
          <button type="button" className="mobile-secondary" disabled={busy} onClick={() => booking && activeTenant && void run(() => updateBookingStatus({ tenantId: activeTenant.id, booking, nextStatus: 'confirmed', profileId: profile?.id ?? null }))}>Confirm</button>
        )}
        {canManage && detail.bookingStatus === 'confirmed' && (
          <button type="button" className="mobile-primary" disabled={busy} onClick={() => booking && activeTenant && void run(() => updateBookingStatus({ tenantId: activeTenant.id, booking, nextStatus: 'checked_in', profileId: profile?.id ?? null }))}>Check in</button>
        )}
        {canManage && ['checked_in', 'in_progress', 'confirmed'].includes(detail.bookingStatus) && (
          <button type="button" className="mobile-secondary" disabled={busy} onClick={() => void run(async () => { await startSessionFromBooking(detail.bookingId) })}>Start</button>
        )}
        {detail.phone && <a className="mobile-secondary" href={`tel:${detail.phone}`}>Call</a>}
        <a className="mobile-secondary" href={`https://maps.google.com/?q=${mapsQuery}`} target="_blank" rel="noreferrer">Directions</a>
        {canManage && <button type="button" className="mobile-secondary" onClick={() => setRescheduleOpen((open) => !open)}>Reschedule</button>}
        {canManage && (
          <button type="button" className="mobile-secondary" disabled={busy} onClick={() => booking && activeTenant && void run(() => updateBookingStatus({ tenantId: activeTenant.id, booking, nextStatus: 'no_show', profileId: profile?.id ?? null, sessionId: detail.sessionId }))}>No-show</button>
        )}
        {canManage && (
          <button type="button" className="mobile-secondary" disabled={busy} onClick={() => {
            const reason = window.prompt('Cancellation reason')
            if (!reason || !booking || !activeTenant) return
            void run(() => updateBookingStatus({ tenantId: activeTenant.id, booking, nextStatus: 'cancelled', profileId: profile?.id ?? null, cancellationReason: reason, sessionId: detail.sessionId }))
          }}>Cancel</button>
        )}
        {detail.pill === 'needs_wrap_up' && (
          <button type="button" className="mobile-primary" onClick={() => navigate(mobileWrapUpHref(detail.bookingId, detail.sessionId))}>Wrap up</button>
        )}
      </div>
      {rescheduleOpen && (
        <div className="mobile-card" style={{ padding: 16 }}>
          <label className="mobile-field"><span>Date</span><input type="date" value={nextDate} onChange={(event) => setNextDate(event.target.value)} /></label>
          <label className="mobile-field"><span>Time</span><input value={nextTime} onChange={(event) => setNextTime(event.target.value)} placeholder="09:00" inputMode="numeric" /></label>
          <button type="button" className="mobile-primary" disabled={busy} onClick={() => {
            if (!booking || !activeTenant) return
            const start = combinePracticeDateTime(nextDate, nextTime, timeZone)
            const duration = booking.duration_minutes || 60
            void run(() => rescheduleBooking({
              tenantId: activeTenant.id,
              booking,
              startAt: start.toISOString(),
              endAt: new Date(start.getTime() + duration * 60000).toISOString(),
              profileId: profile?.id ?? null,
            }))
          }}>Save new time</button>
        </div>
      )}
      <article className="mobile-card" style={{ padding: 16 }}>
        <strong>Last note</strong>
        <p className="mobile-muted">{detail.lastNoteSummary}</p>
      </article>
    </div>
  )
}

function EndOfDayScreen() {
  const navigate = useNavigate()
  const { activeTenant } = useAuth()
  const timeZone = getPracticeTimeZone(activeTenant?.time_zone)
  const [items, setItems] = useState<WrapUpQueueItem[]>([])
  const [error, setError] = useState('')

  useEffect(() => {
    if (!activeTenant?.id) return
    void loadMobileDaySessions({ tenantId: activeTenant.id, timeZone, dateKey: formatDateInTimeZone(new Date(), timeZone) })
      .then((day) => setItems(day.wrapUpItems))
      .catch((loadError) => setError(loadError instanceof Error ? loadError.message : 'Wrap-up list could not be loaded.'))
  }, [activeTenant?.id, timeZone])

  return (
    <div className="mobile-stack">
      <MobileHeader title="End of day" subtitle="Tick through sessions that still need wrap-up." onBack={() => navigate('/overview')} />
      {error && <div className="mobile-error">{error}</div>}
      {items.length === 0 && !error && (
        <div className="mobile-done">
          <strong>All done for today</strong>
          <p className="mobile-muted">Every session that needed wrap-up is finished.</p>
        </div>
      )}
      {items.map((item) => (
        <button type="button" className="mobile-list-card" key={item.bookingId} onClick={() => navigate(mobileWrapUpHref(item.bookingId, item.sessionId))}>
          <time>{item.startAt ? formatMobileTime(item.startAt, timeZone) : '—'}</time>
          <div>
            <strong>{item.patientName}</strong>
            <span>Needs wrap-up</span>
          </div>
          <MobilePill pill="needs_wrap_up" />
        </button>
      ))}
    </div>
  )
}

function CalendarScreen() {
  const navigate = useNavigate()
  const { activeTenant, user } = useAuth()
  const authorization = useAuthorization()
  const timeZone = getPracticeTimeZone(activeTenant?.time_zone)
  const todayKey = formatDateInTimeZone(new Date(), timeZone)
  const [selectedDate, setSelectedDate] = useState(todayKey)
  const [sessions, setSessions] = useState<MobileDaySession[]>([])
  const [error, setError] = useState('')
  const canManage = authorization.hasPermission('tenant.bookings.manage')
  const isTherapist = authorization.hasRole('therapist')

  const weekDays = useMemo(() => {
    const start = new Date(`${selectedDate}T12:00:00`)
    const day = start.getDay()
    const mondayOffset = day === 0 ? -6 : 1 - day
    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date(start)
      date.setDate(start.getDate() + mondayOffset + index)
      return formatDateInTimeZone(date, timeZone)
    })
  }, [selectedDate, timeZone])

  useEffect(() => {
    if (!activeTenant?.id) return
    void loadPracticeLookups(activeTenant.id).then(async (lookups) => {
      const mine = lookups.therapists.find((therapist) => therapist.userId === user?.id)
      const day = await loadMobileDaySessions({
        tenantId: activeTenant.id,
        timeZone,
        dateKey: selectedDate,
        therapistProfileId: isTherapist ? mine?.id ?? null : null,
      })
      setSessions(day.sessions)
    }).catch((loadError) => setError(loadError instanceof Error ? loadError.message : 'Calendar could not be loaded.'))
  }, [activeTenant?.id, isTherapist, selectedDate, timeZone, user?.id])

  return (
    <div className="mobile-stack">
      <MobileHeader title="Calendar" subtitle={selectedDate} />
      {error && <div className="mobile-error">{error}</div>}
      <div className="mobile-week-strip">
        {weekDays.map((dateKey) => (
          <button type="button" key={dateKey} className={dateKey === selectedDate ? 'active' : ''} onClick={() => setSelectedDate(dateKey)}>
            {dateKey.slice(8)}
          </button>
        ))}
      </div>
      {sessions.length === 0 && <div className="mobile-empty">No bookings on this day.</div>}
      {sessions.map((session) => (
        <button type="button" className="mobile-session-card" key={session.bookingId} onClick={() => navigate(mobileSessionHref(session.bookingId))}>
          <time>{formatMobileTime(session.startAt, timeZone)}</time>
          <div>
            <strong>{session.patientName}</strong>
            <span>{session.serviceName}</span>
          </div>
          <MobilePill pill={session.pill} />
        </button>
      ))}
      {canManage && (
        <button type="button" className="mobile-fab" aria-label="Add booking" onClick={() => navigate(mobileAddBookingHref(selectedDate))}>+</button>
      )}
    </div>
  )
}

function AddBookingScreen() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { activeTenant, profile, user } = useAuth()
  const authorization = useAuthorization()
  const timeZone = getPracticeTimeZone(activeTenant?.time_zone)
  const [patients, setPatients] = useState<MobilePatientSummary[]>([])
  const [services, setServices] = useState<MobileServiceOption[]>([])
  const [therapists, setTherapists] = useState<MobileTherapist[]>([])
  const [locations, setLocations] = useState<Array<{ id: string; name: string; roomLabel: string | null }>>([])
  const [patientId, setPatientId] = useState('')
  const [serviceId, setServiceId] = useState('')
  const [date, setDate] = useState(searchParams.get('date') || formatDateInTimeZone(new Date(), timeZone))
  const [time, setTime] = useState(searchParams.get('time') || '09:00')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!activeTenant?.id) return
    void loadPracticeLookups(activeTenant.id).then((lookups) => {
      setPatients(lookups.patients)
      setServices(lookups.services)
      setTherapists(lookups.therapists.filter((therapist) => therapist.isActive))
      setLocations(lookups.locations.filter((location) => location.isActive).map((location) => ({ id: location.id, name: location.name, roomLabel: location.roomLabel })))
      setServiceId(lookups.services[0]?.id ?? '')
    }).catch((loadError) => setError(loadError instanceof Error ? loadError.message : 'Booking form could not be loaded.'))
  }, [activeTenant?.id])

  const save = async () => {
    if (!activeTenant?.id || !authorization.hasPermission('tenant.bookings.manage')) return
    const service = services.find((item) => item.id === serviceId)
    const therapist = therapists.find((item) => item.userId === user?.id) ?? therapists[0]
    const location = locations[0]
    if (!patientId || !service || !therapist || !location) {
      setError('Choose a patient, time and service.')
      return
    }
    setSaving(true)
    setError('')
    try {
      const gateClient = onboardingClient()
      if (gateClient) {
        const gate = await gateClient.rpc('practice_bookings_locked', { target_tenant_id: activeTenant.id })
        if (gate.data === true) throw new Error('Bookings are locked until practice setup is finished.')
      }
      const booking = await createMobileBooking({
        tenantId: activeTenant.id,
        timeZone,
        profileId: profile?.id ?? null,
        patientId,
        therapistProfileId: therapist.id,
        practiceLocationId: location.id,
        priceListId: service.priceListId,
        priceListItem: {
          id: service.id,
          price_list_id: service.priceListId,
          procedure_name: service.name,
          duration_minutes: service.durationMinutes,
          price: service.price,
          procedure_code: null,
          description: null,
          metadata: {},
          tenant_id: activeTenant.id,
          is_active: true,
          created_at: '',
          updated_at: '',
          deleted_at: null,
        },
        startAt: combinePracticeDateTime(date, time, timeZone),
        durationMinutes: service.durationMinutes,
        roomLabel: location.roomLabel,
      })
      navigate(mobileSessionHref(booking.id), { replace: true })
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'The booking could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mobile-stack">
      <MobileHeader title="Add booking" onBack={() => navigate('/bookings')} />
      {error && <div className="mobile-error">{error}</div>}
      <label className="mobile-field"><span>Patient</span>
        <select value={patientId} onChange={(event) => setPatientId(event.target.value)}>
          <option value="">Choose a patient</option>
          {patients.map((patient) => <option key={patient.id} value={patient.id}>{patient.name}</option>)}
        </select>
      </label>
      <label className="mobile-field"><span>Date</span><input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
      <label className="mobile-field"><span>Time</span><input value={time} onChange={(event) => setTime(event.target.value)} placeholder="09:00" inputMode="numeric" /></label>
      <label className="mobile-field"><span>Service</span>
        <select value={serviceId} onChange={(event) => setServiceId(event.target.value)}>
          {services.map((service) => <option key={service.id} value={service.id}>{service.name}</option>)}
        </select>
      </label>
      <button type="button" className="mobile-primary" disabled={saving} onClick={() => void save()}>Save booking</button>
    </div>
  )
}

function PatientsScreen() {
  const navigate = useNavigate()
  const { activeTenant } = useAuth()
  const [patients, setPatients] = useState<MobilePatientSummary[]>([])
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!activeTenant?.id) return
    void loadMobilePatients(activeTenant.id).then(setPatients).catch((loadError) => {
      setError(loadError instanceof Error ? loadError.message : 'Patients could not be loaded.')
    })
  }, [activeTenant?.id])

  const visible = patients.filter((patient) => patient.name.toLowerCase().includes(query.trim().toLowerCase()) || (patient.patientNumber ?? '').toLowerCase().includes(query.trim().toLowerCase()))

  return (
    <div className="mobile-stack">
      <MobileHeader title="Patients" />
      {error && <div className="mobile-error">{error}</div>}
      <label className="mobile-field"><span>Search</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name or file number" /></label>
      <p className="mobile-muted">Recent patients</p>
      {visible.slice(0, 20).map((patient) => (
        <button type="button" className="mobile-list-card" key={patient.id} onClick={() => navigate(mobilePatientHref(patient.id))}>
          <time>{patient.patientNumber || '—'}</time>
          <div>
            <strong>{patient.name}</strong>
            <span>{patient.phone || patient.email || 'No contact on file'}</span>
          </div>
        </button>
      ))}
    </div>
  )
}

function PatientProfileScreen({ patientId }: { patientId: string }) {
  const navigate = useNavigate()
  const { activeTenant } = useAuth()
  const authorization = useAuthorization()
  const [profile, setProfile] = useState<MobilePatientProfile | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!activeTenant?.id) return
    void loadMobilePatientProfile({
      tenantId: activeTenant.id,
      patientId,
      timeZone: activeTenant.time_zone,
      canViewClinical: authorization.hasPermission('tenant.clinical.view'),
      canViewFinance: authorization.hasPermission('tenant.finance.view'),
      canViewBookings: authorization.hasPermission('tenant.bookings.view'),
    }).then(setProfile).catch((loadError) => setError(loadError instanceof Error ? loadError.message : 'This patient could not be opened.'))
  }, [activeTenant?.id, activeTenant?.time_zone, authorization, patientId])

  if (!profile && !error) return <div className="mobile-empty">Opening patient…</div>
  if (!profile) return <div className="mobile-error">{error}</div>

  return (
    <div className="mobile-stack">
      <MobileHeader title={profile.patient.name} subtitle={profile.patient.patientNumber || undefined} onBack={() => navigate('/patients')} />
      <div className="mobile-actions">
        {profile.patient.phone && <a className="mobile-secondary" href={`tel:${profile.patient.phone}`}>Call</a>}
        {profile.patient.email && <a className="mobile-secondary" href={`mailto:${profile.patient.email}`}>Email</a>}
      </div>
      <article className="mobile-card" style={{ padding: 16 }}>
        <p>Next booking: {profile.nextBookingLabel}</p>
        <p>Outstanding: {profile.outstandingLabel}</p>
      </article>
      <strong>Notes</strong>
      {!profile.canViewNotes && <p className="mobile-muted">Notes are hidden for this role.</p>}
      {profile.notes.map((note) => (
        <article className="mobile-card" key={note.id} style={{ padding: 14 }}>
          <strong>{note.title}</strong>
          <p className="mobile-muted">{note.dateLabel}</p>
          <p>{note.summary}</p>
        </article>
      ))}
    </div>
  )
}

function MoreScreen({ onOpenFullSite }: { onOpenFullSite: () => void }) {
  const { profile, user, activeTenant, activeRole, signOut } = useAuth()
  const navigate = useNavigate()
  const name = [profile?.first_name, profile?.last_name].filter(Boolean).join(' ') || user?.email || 'Signed in'

  return (
    <div className="mobile-stack">
      <MobileHeader title="More" />
      <article className="mobile-card" style={{ padding: 16 }}>
        <strong>Notifications</strong>
        <p className="mobile-muted">Wrap-up reminders appear on Today. There is no separate inbox yet.</p>
        <button type="button" className="mobile-secondary" onClick={() => navigate(mobileEndOfDayHref())}>Open wrap-up list</button>
      </article>
      <article className="mobile-card" style={{ padding: 16 }}>
        <strong>Profile</strong>
        <p>{name}</p>
        <p className="mobile-muted">{activeRole} · {activeTenant?.practice_name}</p>
      </article>
      <button type="button" className="mobile-primary" onClick={onOpenFullSite}>Open full site</button>
      <button type="button" className="mobile-secondary" onClick={() => void signOut()}>Sign out</button>
    </div>
  )
}
