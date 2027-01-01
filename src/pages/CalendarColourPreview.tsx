import { useMemo, useState } from 'react'
import { TherapistCalendarColourDot, TherapistCalendarColourLegend, TherapistCalendarColourPicker } from '../components/TherapistCalendarColourPicker'
import { Button, Card, StatusBadge } from '../components/ui'
import { calendarColourName, pickLeastUsedCalendarColour, therapistColourStyle } from '../lib/therapistCalendarColour'

type PreviewTherapist = {
  id: string
  display_name: string
  profession: string
  calendar_color: string
  is_active: boolean
}

type PreviewBooking = {
  id: string
  therapistId: string
  dayIndex: number
  startHour: number
  durationHours: number
  patient: string
  service: string
  status: string
  statusLabel?: string
}

const initialTherapists: PreviewTherapist[] = [
  { id: 'th-lebo', display_name: 'Lebo Mokoena', profession: 'Speech therapist', calendar_color: '#221672', is_active: true },
  { id: 'th-sam', display_name: 'Sam Patel', profession: 'Occupational therapist', calendar_color: '#E06A32', is_active: true },
  { id: 'th-naomi', display_name: 'Naomi Abrahams', profession: 'Physiotherapist', calendar_color: '#0F766E', is_active: true },
]

const previewBookings: PreviewBooking[] = [
  { id: 'b1', therapistId: 'th-lebo', dayIndex: 0, startHour: 8, durationHours: 1, patient: 'Ami Cole', service: 'Speech therapy', status: 'confirmed' },
  { id: 'b2', therapistId: 'th-sam', dayIndex: 0, startHour: 9.5, durationHours: 1, patient: 'Ben Hart', service: 'OT session', status: 'checked_in' },
  { id: 'b3', therapistId: 'th-naomi', dayIndex: 0, startHour: 11, durationHours: 1, patient: 'Cara Nguyen', service: 'Physio review', status: 'confirmed' },
  { id: 'b4', therapistId: 'th-lebo', dayIndex: 1, startHour: 8.5, durationHours: 1, patient: 'Drew Mokoena', service: 'Speech therapy', status: 'confirmed' },
  { id: 'b5', therapistId: 'th-sam', dayIndex: 1, startHour: 10, durationHours: 1, patient: 'Eden Peters', service: 'OT session', status: 'confirmed' },
  { id: 'b6', therapistId: 'th-naomi', dayIndex: 2, startHour: 9, durationHours: 1, patient: 'Farah Singh', service: 'Physio review', status: 'no_show', statusLabel: 'No show' },
  { id: 'b7', therapistId: 'th-lebo', dayIndex: 2, startHour: 13, durationHours: 1, patient: 'Ami Cole', service: 'Speech therapy', status: 'confirmed' },
  { id: 'b8', therapistId: 'th-sam', dayIndex: 3, startHour: 8, durationHours: 1, patient: 'Ben Hart', service: 'OT session', status: 'confirmed' },
  { id: 'b9', therapistId: 'th-naomi', dayIndex: 3, startHour: 10.5, durationHours: 1, patient: 'Cara Nguyen', service: 'Physio review', status: 'confirmed' },
  { id: 'b10', therapistId: 'th-lebo', dayIndex: 4, startHour: 9, durationHours: 1, patient: 'Drew Mokoena', service: 'Speech therapy', status: 'confirmed' },
]

const weekDays = [
  { label: 'Mon', date: 4 },
  { label: 'Tue', date: 5 },
  { label: 'Wed', date: 6 },
  { label: 'Thu', date: 7 },
  { label: 'Fri', date: 8 },
  { label: 'Sat', date: 9 },
]

const hourHeight = 72
const startHour = 8
const endHour = 15

export function CalendarColourPreviewPage() {
  const params = new URLSearchParams(window.location.search)
  const view = params.get('view') === 'calendar' ? 'calendar' : params.get('view') === 'overview' ? 'overview' : 'therapists'
  const [therapists, setTherapists] = useState(initialTherapists)
  const [selectedId, setSelectedId] = useState(initialTherapists[0].id)
  const selected = therapists.find((therapist) => therapist.id === selectedId) ?? therapists[0]
  const therapistById = useMemo(() => new Map(therapists.map((therapist) => [therapist.id, therapist])), [therapists])

  const updateColour = (hex: string) => {
    setTherapists((current) => current.map((therapist) => (
      therapist.id === selected.id ? { ...therapist, calendar_color: hex } : therapist
    )))
  }

  if (view === 'overview') {
    return (
      <div className="overview-dashboard" style={{ padding: 16, maxWidth: 980, margin: '0 auto' }}>
        <Card className="overview-panel overview-bookings-panel">
          <div className="overview-panel-heading">
            <div>
              <span>Today’s bookings</span>
              <h3>Appointments</h3>
            </div>
          </div>
          <TherapistCalendarColourLegend therapists={therapists} />
          <div className="overview-list">
            {previewBookings.filter((booking) => booking.dayIndex === 0).map((booking) => {
              const therapist = therapistById.get(booking.therapistId)
              const colourStyle = therapistColourStyle(therapist?.calendar_color)
              return (
                <article className={`overview-list-item${colourStyle ? ' has-therapist-colour' : ''}`} style={colourStyle} key={booking.id}>
                  <time>{`${String(Math.floor(booking.startHour)).padStart(2, '0')}:${booking.startHour % 1 ? '30' : '00'}`}</time>
                  <div>
                    <strong>{booking.patient}</strong>
                    <span>{therapist?.display_name} · Room 1 · In person</span>
                  </div>
                  <StatusBadge tone="info">{booking.statusLabel ?? 'Confirmed'}</StatusBadge>
                </article>
              )
            })}
          </div>
        </Card>
        <p className="quiet">Fictional Harbour Kids Therapy preview data.</p>
      </div>
    )
  }

  if (view === 'calendar') {
    return (
      <div className="booking-engine-page" style={{ padding: 16 }}>
        <header className="page-toolbar practice-calendar-header">
          <div className="practice-calendar-heading">
            <h1>January 2027</h1>
          </div>
          <div className="practice-calendar-segmented" aria-label="Calendar view">
            <button type="button">Day</button>
            <button className="active" type="button">Week</button>
          </div>
        </header>
        <TherapistCalendarColourLegend therapists={therapists} />
        <section className="practice-time-calendar" aria-label="week calendar">
          <div className="practice-calendar-days" style={{ gridTemplateColumns: `60px repeat(6, minmax(150px, 1fr))` }}>
            <div className="practice-calendar-corner" />
            {weekDays.map((day) => (
              <div className="practice-calendar-day-heading" key={day.label}>
                <div className="practice-calendar-day-label">
                  <span>{day.label}</span>
                  <strong>{day.date}</strong>
                </div>
              </div>
            ))}
          </div>
          <div className="practice-calendar-scroll">
            <div className="practice-calendar-grid" style={{ gridTemplateColumns: `60px repeat(6, minmax(150px, 1fr))`, height: `${(endHour - startHour) * hourHeight}px` }}>
              <div className="practice-calendar-times">
                {Array.from({ length: endHour - startHour + 1 }, (_, index) => startHour + index).map((hour) => (
                  <span style={{ top: `${(hour - startHour) * hourHeight}px` }} key={hour}>{String(hour).padStart(2, '0')}:00</span>
                ))}
              </div>
              {weekDays.map((day, dayIndex) => (
                <div className="practice-calendar-day-column" key={day.label}>
                  {previewBookings.filter((booking) => booking.dayIndex === dayIndex).map((booking) => {
                    const therapist = therapistById.get(booking.therapistId)
                    const colourStyle = therapistColourStyle(therapist?.calendar_color)
                    const top = (booking.startHour - startHour) * hourHeight
                    const height = booking.durationHours * hourHeight - 4
                    return (
                      <article
                        className={`practice-calendar-event density-full status-${booking.status}${booking.statusLabel ? ' has-status-label' : ''}${colourStyle ? ' has-therapist-colour' : ''}`}
                        style={{ top, height, left: 3, width: 'calc(100% - 6px)', ...colourStyle }}
                        key={booking.id}
                      >
                        <button className="practice-calendar-event-open" type="button">
                          <strong>{booking.patient}</strong>
                          <span className="practice-calendar-event-time">{therapist?.display_name}</span>
                          <small className="practice-calendar-event-service">{booking.service}</small>
                        </button>
                        {booking.statusLabel && <span className="practice-calendar-event-status-label">{booking.statusLabel}</span>}
                      </article>
                    )
                  })}
                </div>
              ))}
            </div>
          </div>
        </section>
        <p className="quiet">Fictional Harbour Kids Therapy preview data with three therapists.</p>
      </div>
    )
  }

  return (
    <div className="practice-therapists-page" style={{ padding: 16 }}>
      <div className="practice-locations-layout">
        <Card className="practice-locations-list-card">
          <div className="practice-locations-list-header">
            <div>
              <span>Therapist list</span>
              <h3>Therapists</h3>
            </div>
            <Button variant="secondary" onClick={() => {
              const nextColour = pickLeastUsedCalendarColour(therapists.map((therapist) => therapist.calendar_color))
              const next = {
                id: `th-${therapists.length + 1}`,
                display_name: 'New therapist',
                profession: 'Therapist',
                calendar_color: nextColour,
                is_active: true,
              }
              setTherapists((current) => [...current, next])
              setSelectedId(next.id)
            }}>
              Add Therapist
            </Button>
          </div>
          <div className="practice-location-cards">
            {therapists.map((therapist) => (
              <button
                className={selectedId === therapist.id ? 'active' : ''}
                type="button"
                onClick={() => setSelectedId(therapist.id)}
                key={therapist.id}
              >
                <div>
                  <strong className="therapist-list-name">
                    <TherapistCalendarColourDot colour={therapist.calendar_color} />
                    {therapist.display_name}
                  </strong>
                  <span>{therapist.profession}</span>
                </div>
                <div className="practice-location-card-badges">
                  <StatusBadge tone="success">Active</StatusBadge>
                </div>
              </button>
            ))}
          </div>
        </Card>
        <div className="practice-therapist-editor-stack">
          <Card className="practice-profile-form-card">
            <div className="practice-profile-form-header">
              <div>
                <span>Edit therapist</span>
                <h3>{selected.display_name}</h3>
              </div>
            </div>
            <div className="settings-form-grid practice-therapist-form">
              <label>
                <span>Display name</span>
                <input value={selected.display_name} readOnly />
              </label>
              <label>
                <span>Profession</span>
                <input value={selected.profession} readOnly />
              </label>
              <div className="wide-field therapist-calendar-colour-field">
                <span>Calendar colour</span>
                <TherapistCalendarColourPicker value={selected.calendar_color} onChange={updateColour} />
              </div>
              <div className="ui-readonly-field">
                <span>Selected colour</span>
                <strong className="therapist-list-name">
                  <TherapistCalendarColourDot colour={selected.calendar_color} />
                  {calendarColourName(selected.calendar_color)}
                </strong>
              </div>
            </div>
          </Card>
        </div>
      </div>
      <p className="quiet">Fictional Harbour Kids Therapy preview data.</p>
    </div>
  )
}
