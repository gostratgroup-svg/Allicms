import { useState } from 'react'
import { BookingIntakeNoteField } from '../components/BookingIntakeNoteField'
import { CloseButton } from '../components/CloseButton'
import { Button, Card } from '../components/ui'
import { PATIENT_EMAIL_HELPER_TEXT } from '../lib/notifications/bookingContact'

export function BookingsPreviewPage() {
  const params = new URLSearchParams(window.location.search)
  const mode = params.get('mode') === 'existing' ? 'existing' : params.get('mode') === 'saved' ? 'saved' : 'new'
  const [firstName, setFirstName] = useState('Thandi')
  const [lastName, setLastName] = useState('Mokoena')
  const [email, setEmail] = useState('thandi.mokoena@example.test')
  const [phone, setPhone] = useState('021 000 0142')
  const [intakeNote, setIntakeNote] = useState('Referral from school. Assessment for speech delay and classroom listening.')
  const savedNote = 'Referral from school. Assessment for speech delay and classroom listening.'
  const [open, setOpen] = useState(true)

  return (
    <div className="practice-bookings-page" style={{ padding: 16, maxWidth: 760, margin: '0 auto' }}>
      {!open && <Button onClick={() => setOpen(true)}>Open booking dialog</Button>}
      {open && (
      <section className="practice-side-panel practice-booking-panel" role="dialog" aria-modal="true" aria-label="New booking" style={{ position: 'relative', width: '100%', maxWidth: '100%' }}>
        <div className="modal-header">
          <div><h2>New Booking</h2></div>
          <CloseButton label="Close booking editor" onClick={() => setOpen(false)} />
        </div>
        <div className="modal-body booking-editor-stack">
          <Card className="practice-profile-form-card">
            <div className="practice-profile-form-header booking-editor-header">
              <div className="booking-editor-patient-search">
                <label>
                  <span>Patient</span>
                  <input value={mode === 'new' ? '' : 'Amina Cole'} readOnly placeholder="Search patients" />
                </label>
              </div>
              <div className="patients-action-row">
                <Button>Create Booking</Button>
              </div>
            </div>
            {mode !== 'new' && <p className="booking-email-helper">{PATIENT_EMAIL_HELPER_TEXT}</p>}
            {mode === 'existing' && (
              <BookingIntakeNoteField
                value=""
                existingNote={savedNote}
                patientId="pat-ami"
                canEdit
              />
            )}
            {mode === 'saved' && (
              <BookingIntakeNoteField
                value={intakeNote}
                canEdit
                onChange={setIntakeNote}
              />
            )}
            <div className="settings-form-grid booking-form-grid">
              {mode === 'new' && (
                <section className="wide-field booking-inline-patient" aria-label="New patient">
                  <div className="booking-inline-patient-heading">
                    <div><span>New patient</span><strong>Basic patient details</strong></div>
                  </div>
                  <div className="booking-inline-patient-grid">
                    <label><span>First name *</span><input value={firstName} onChange={(event) => setFirstName(event.target.value)} /></label>
                    <label><span>Surname *</span><input value={lastName} onChange={(event) => setLastName(event.target.value)} /></label>
                    <label><span>Email</span><input type="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
                    <label><span>Cellphone</span><input type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} /></label>
                  </div>
                  <p className="booking-email-helper">{PATIENT_EMAIL_HELPER_TEXT}</p>
                  <BookingIntakeNoteField
                    value={intakeNote}
                    canEdit
                    onChange={setIntakeNote}
                  />
                  <div className="booking-inline-patient-actions">
                    <Button>Save New Patient</Button>
                  </div>
                </section>
              )}
              <label><span>Therapist</span><select defaultValue="lebo"><option value="lebo">Lebo Mokoena</option></select></label>
              <label><span>Location</span><select defaultValue="room-1"><option value="room-1">Room 1</option></select></label>
              <label><span>Date</span><input type="date" defaultValue="2027-01-08" /></label>
              <label><span>Start time</span><select defaultValue="09:00"><option>09:00</option></select></label>
              <label><span>Duration</span><select defaultValue="60"><option value="60">60 minutes</option></select></label>
              <label><span>Mode</span><select defaultValue="in_person"><option value="in_person">In person</option></select></label>
            </div>
          </Card>
        </div>
      </section>
      )}
    </div>
  )
}
