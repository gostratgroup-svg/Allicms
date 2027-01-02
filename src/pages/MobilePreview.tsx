import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { formatSessionCountdown } from '../lib/mobileSessionStatus'
import { MobileHeader, MobilePill, MobileShell } from '../mobile/MobileShell'
import { MobileWrapUp } from '../mobile/MobileWrapUp'
import {
  previewNow,
  previewPatients,
  previewProfile,
  previewServices,
  previewSessionDetail,
  previewSessions,
  previewTherapists,
  previewWrapUp,
  previewWrapUpItems,
} from '../mobile/previewData'

const screens = ['today', 'session', 'wrapup-1', 'wrapup-2', 'wrapup-3', 'eod', 'eod-done', 'calendar', 'booking', 'patients', 'profile', 'more'] as const

export function MobilePreviewPage() {
  const [params, setParams] = useSearchParams()
  const screen = (params.get('screen') || 'today') as typeof screens[number]
  const [wrapStep, setWrapStep] = useState(screen === 'wrapup-2' ? 1 : screen === 'wrapup-3' ? 2 : 0)
  const hideTabs = ['session', 'wrapup-1', 'wrapup-2', 'wrapup-3', 'eod', 'eod-done', 'booking', 'profile'].includes(screen)

  const tab = screen === 'calendar' || screen === 'booking' ? 'calendar' : screen === 'patients' || screen === 'profile' ? 'patients' : screen === 'more' ? 'more' : 'today'

  const wrapPreview = useMemo(() => previewWrapUp, [])

  return (
    <MobileShell tab={tab} hideTabs={hideTabs}>
      <div className="mobile-preview-switch" style={{ display: 'none' }}>
        {screens.map((item) => (
          <button type="button" key={item} onClick={() => setParams({ screen: item })}>{item}</button>
        ))}
      </div>
      {screen === 'today' && (
        <div className="mobile-stack">
          <MobileHeader title="Good morning, Lebo" subtitle="Saturday, 2 January" />
          <label className="mobile-field mobile-filter">
            <span>Therapist</span>
            <select defaultValue="all">
              <option value="all">Whole practice</option>
              {previewTherapists.map((therapist) => <option key={therapist.id}>{therapist.displayName}</option>)}
            </select>
          </label>
          <button type="button" className="mobile-banner">{previewWrapUpItems.length} session needs wrap-up</button>
          <button type="button" className="mobile-next-card">
            <span>Next session</span>
            <strong>Ami Cole</strong>
            <p>09:00 · Occupational therapy</p>
            <p>{formatSessionCountdown(previewSessions[1].startAt, previewNow)}</p>
          </button>
          {previewSessions.map((session) => (
            <article className="mobile-session-card" key={session.bookingId}>
              <time>{session.startAt.slice(11, 16)}</time>
              <div>
                <strong>{session.patientName}</strong>
                <span>{session.serviceName} · {session.therapistName}</span>
              </div>
              <MobilePill pill={session.pill} />
            </article>
          ))}
        </div>
      )}
      {screen === 'session' && (
        <div className="mobile-stack">
          <MobileHeader title={previewSessionDetail.patientName} subtitle="09:00 · Occupational therapy" onBack={() => undefined} />
          <article className="mobile-card" style={{ padding: 16 }}>
            <p>{previewSessionDetail.ageLabel}</p>
            <p>{previewSessionDetail.medicalAid}</p>
            <p>{previewSessionDetail.locationName} · {previewSessionDetail.locationAddress}</p>
            <MobilePill pill={previewSessionDetail.pill} />
          </article>
          <div className="mobile-actions">
            <button type="button" className="mobile-primary">Check in</button>
            <button type="button" className="mobile-secondary">Call</button>
            <button type="button" className="mobile-secondary">Directions</button>
            <button type="button" className="mobile-secondary">Reschedule</button>
            <button type="button" className="mobile-secondary">No-show</button>
            <button type="button" className="mobile-secondary">Cancel</button>
          </div>
          <article className="mobile-card" style={{ padding: 16 }}>
            <strong>Last note</strong>
            <p className="mobile-muted">{previewSessionDetail.lastNoteSummary}</p>
          </article>
        </div>
      )}
      {(screen === 'wrapup-1' || screen === 'wrapup-2' || screen === 'wrapup-3') && (
        <PreviewWrapUp step={wrapStep} preview={wrapPreview} onStep={setWrapStep} />
      )}
      {screen === 'eod' && (
        <div className="mobile-stack">
          <MobileHeader title="End of day" subtitle="Tick through sessions that still need wrap-up." onBack={() => undefined} />
          {previewWrapUpItems.map((item) => (
            <article className="mobile-list-card" key={item.bookingId}>
              <time>07:30</time>
              <div>
                <strong>{item.patientName}</strong>
                <span>Needs wrap-up</span>
              </div>
              <MobilePill pill="needs_wrap_up" />
            </article>
          ))}
        </div>
      )}
      {screen === 'eod-done' && (
        <div className="mobile-stack">
          <MobileHeader title="End of day" onBack={() => undefined} />
          <div className="mobile-done">
            <strong>All done for today</strong>
            <p className="mobile-muted">Every session that needed wrap-up is finished.</p>
          </div>
        </div>
      )}
      {screen === 'calendar' && (
        <div className="mobile-stack">
          <MobileHeader title="Calendar" subtitle="2027-01-02" />
          <div className="mobile-week-strip">
            {['28', '29', '30', '31', '01', '02', '03'].map((day) => (
              <button type="button" key={day} className={day === '02' ? 'active' : ''}>{day}</button>
            ))}
          </div>
          {previewSessions.map((session) => (
            <article className="mobile-session-card" key={session.bookingId}>
              <time>{session.startAt.slice(11, 16)}</time>
              <div>
                <strong>{session.patientName}</strong>
                <span>{session.serviceName}</span>
              </div>
              <MobilePill pill={session.pill} />
            </article>
          ))}
          <button type="button" className="mobile-fab" aria-label="Add booking">+</button>
        </div>
      )}
      {screen === 'booking' && (
        <div className="mobile-stack">
          <MobileHeader title="Add booking" onBack={() => undefined} />
          <label className="mobile-field"><span>Patient</span>
            <select defaultValue={previewPatients[0].id}>
              {previewPatients.map((patient) => <option key={patient.id} value={patient.id}>{patient.name}</option>)}
            </select>
          </label>
          <label className="mobile-field"><span>Date</span><input type="date" defaultValue="2027-01-02" /></label>
          <label className="mobile-field"><span>Time</span><input defaultValue="09:00" inputMode="numeric" /></label>
          <label className="mobile-field"><span>Service</span>
            <select defaultValue={previewServices[0].id}>
              {previewServices.map((service) => <option key={service.id} value={service.id}>{service.name}</option>)}
            </select>
          </label>
          <button type="button" className="mobile-primary">Save booking</button>
        </div>
      )}
      {screen === 'patients' && (
        <div className="mobile-stack">
          <MobileHeader title="Patients" />
          <label className="mobile-field"><span>Search</span><input placeholder="Name or file number" /></label>
          <p className="mobile-muted">Recent patients</p>
          {previewPatients.map((patient) => (
            <article className="mobile-list-card" key={patient.id}>
              <time>{patient.patientNumber}</time>
              <div>
                <strong>{patient.name}</strong>
                <span>{patient.phone}</span>
              </div>
            </article>
          ))}
        </div>
      )}
      {screen === 'profile' && (
        <div className="mobile-stack">
          <MobileHeader title={previewProfile.patient.name} subtitle={previewProfile.patient.patientNumber || undefined} onBack={() => undefined} />
          <div className="mobile-actions">
            <button type="button" className="mobile-secondary">Call</button>
            <button type="button" className="mobile-secondary">Email</button>
          </div>
          <article className="mobile-card" style={{ padding: 16 }}>
            <p>Next booking: {previewProfile.nextBookingLabel}</p>
            <p>Outstanding: {previewProfile.outstandingLabel}</p>
          </article>
          <strong>Notes</strong>
          {previewProfile.notes.map((note) => (
            <article className="mobile-card" key={note.id} style={{ padding: 14 }}>
              <strong>{note.title}</strong>
              <p className="mobile-muted">{note.dateLabel}</p>
              <p>{note.summary}</p>
            </article>
          ))}
        </div>
      )}
      {screen === 'more' && (
        <div className="mobile-stack">
          <MobileHeader title="More" />
          <article className="mobile-card" style={{ padding: 16 }}>
            <strong>Notifications</strong>
            <p className="mobile-muted">Wrap-up reminders appear on Today. There is no separate inbox yet.</p>
          </article>
          <article className="mobile-card" style={{ padding: 16 }}>
            <strong>Profile</strong>
            <p>Lebo Mokoena</p>
            <p className="mobile-muted">therapist · Harbour Kids Therapy</p>
          </article>
          <button type="button" className="mobile-primary">Open full site</button>
          <button type="button" className="mobile-secondary">Sign out</button>
        </div>
      )}
    </MobileShell>
  )
}

function PreviewWrapUp({
  step,
  preview,
  onStep,
}: {
  step: number
  preview: typeof previewWrapUp
  onStep: (step: number) => void
}) {
  return (
    <div className="mobile-stack">
      <MobileHeader title="Wrap up" subtitle={preview.patientName} onBack={() => undefined} />
      <p className="mobile-step-label">Step {step + 1} of 3 · {['Session', 'Note', 'Invoice'][step]}</p>
      {step === 0 && (
        <>
          <div className="mobile-choice-row">
            <button type="button" className="active">Attended</button>
            <button type="button">Partial</button>
          </div>
          {preview.lines.map((line) => (
            <article className="mobile-card" key={line.id} style={{ padding: 14 }}>
              <strong>{line.procedure_name}</strong>
              <p className="mobile-muted">Tariff {line.procedure_code} · R 780.00</p>
              <label className="mobile-field"><span>ICD-10</span><input defaultValue="F80.1" /></label>
            </article>
          ))}
          <p className="mobile-muted">Use previous codes</p>
          <div className="mobile-icd10-reuse">
            {preview.previousIcd10Codes.map((code) => <button type="button" key={code}>{code}</button>)}
          </div>
        </>
      )}
      {step === 1 && (
        <label className="mobile-field">
          <span>Clinical note</span>
          <textarea defaultValue={preview.note} />
        </label>
      )}
      {step === 2 && (
        <article className="mobile-card" style={{ padding: 16 }}>
          <strong>Confirm invoice</strong>
          <p className="mobile-muted">Confirming issues the invoice, same as wrap-up on the full site.</p>
          <p>Speech therapy · R 780.00</p>
        </article>
      )}
      <button type="button" className="mobile-primary" onClick={() => onStep(Math.min(2, step + 1))}>
        {step === 2 ? 'Confirm and issue invoice' : 'Continue'}
      </button>
    </div>
  )
}

export { MobileWrapUp }
