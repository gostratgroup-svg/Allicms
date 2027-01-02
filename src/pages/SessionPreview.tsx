import { useEffect, useMemo, useState } from 'react'
import { AppNoticeStack } from '../components/AppNoticeStack'
import { SessionWrapUpWizard, type SessionWrapUpPreview } from '../components/SessionWrapUpWizard'
import { appNoticeEventName, createAppNoticeId, type AppNotice } from '../lib/appNotice'
import { WrapUpTodayButton } from '../components/WrapUpTodayButton'
import { WrapUpTodayQueue } from '../components/WrapUpTodayQueue'
import { CloseButton } from '../components/CloseButton'
import { Button, ButtonLink, Card, StatusBadge } from '../components/ui'
import { AppShell, MainContent, Topbar } from '../layout/AppShell'
import { PracticeSidebar, practiceNavigationItems } from '../layout/PracticeSidebar'
import { getDisplayedSessionStatus } from '../lib/sessionStatus'
import type { WrapUpQueueItem } from '../lib/sessionWrapUp'
import type { WrapUpStep } from '../lib/sessionWrapUp'
import { appRoutes } from '../routes/appRoutes'

const adminPreviewRoutes = appRoutes.filter((item) => item.showInNav !== false)

const previewNow = new Date('2027-01-01T12:20:00.000Z')
const timeZone = 'Africa/Johannesburg'

const previewSessions = [
  {
    id: 'ses-future',
    patientName: 'Ami Cole',
    startAt: '2027-01-01T16:00:00+02:00',
    endAt: '2027-01-01T17:00:00+02:00',
    sessionStatus: 'not_started',
    bookingStatus: 'scheduled',
  },
  {
    id: 'ses-current',
    patientName: 'Ben Hart',
    startAt: '2027-01-01T14:00:00+02:00',
    endAt: '2027-01-01T15:00:00+02:00',
    sessionStatus: 'not_started',
    bookingStatus: 'scheduled',
  },
  {
    id: 'ses-ended',
    patientName: 'Cara Nguyen',
    startAt: '2027-01-01T10:00:00+02:00',
    endAt: '2027-01-01T11:00:00+02:00',
    sessionStatus: 'not_started',
    bookingStatus: 'confirmed',
  },
]

const previewQueue: WrapUpQueueItem[] = [
  {
    sessionId: 'ses-ended',
    bookingId: 'book-ended',
    patientId: 'pat-cara',
    patientName: 'Cara Nguyen',
    startAt: '2027-01-01T10:00:00+02:00',
    endAt: '2027-01-01T11:00:00+02:00',
    sessionStatus: 'in_progress',
    bookingStatus: 'confirmed',
    invoiceStatus: 'draft',
    processNoteOutstanding: true,
  },
  {
    sessionId: 'ses-current',
    bookingId: 'book-current',
    patientId: 'pat-ben',
    patientName: 'Ben Hart',
    startAt: '2027-01-01T14:00:00+02:00',
    endAt: '2027-01-01T15:00:00+02:00',
    sessionStatus: 'completed',
    bookingStatus: 'completed',
    invoiceStatus: 'draft',
    processNoteOutstanding: true,
  },
]

function previewFixture(step: WrapUpStep, billingMissing: boolean, confirmed: boolean): SessionWrapUpPreview {
  return {
    patientName: billingMissing ? 'Charl Spurgon' : 'Cara Nguyen',
    practiceName: 'Harbour Kids Therapy',
    recipientEmail: billingMissing ? 'charl.spurgon@example.test' : 'jordan.nguyen@example.test',
    destination: billingMissing
      ? 'Emailed to charl.spurgon@example.test and added to the monthly statement'
      : 'Added to the monthly statement',
    invoiceLines: [
      {
        id: 'line-1',
        procedure_name: 'Speech therapy session',
        procedure_code: '66108',
        icd10_code: '',
        service_default_icd10: 'Z50.1',
        quantity: 1,
        unit_price: 850,
        line_total: 850,
      },
    ],
    invoiceTotal: 850,
    previousIcd10Codes: ['Z50.1', 'F84.0'],
    processNote: step === 'note' ? 'Cara used the visual schedule with one prompt and stayed with the home programme.' : '',
    startStep: step,
    billingIncomplete: billingMissing && !confirmed,
    invoiceConfirmed: confirmed,
    issuedSummary: confirmed
      ? 'Invoice INV-0012 issued, emailed to charl.spurgon@example.test, added to January statement'
      : undefined,
    billingContacts: billingMissing ? [] : undefined,
  }
}

export function SessionPreviewPage() {
  const params = new URLSearchParams(window.location.search)
  const requestedStep = params.get('step')
  const startStep: WrapUpStep = requestedStep === 'note' || requestedStep === 'feedback' || requestedStep === 'todos' || requestedStep === 'summary'
    ? requestedStep
    : 'invoice'
  const billingMissing = params.get('billing') === 'missing'
  const confirmed = params.get('confirmed') === '1' || startStep === 'summary'
  const showDialog = params.get('dialog') !== '0'
  const showQueue = params.get('queue') === '1'
  const [dialogOpen, setDialogOpen] = useState(showDialog && !showQueue)
  const [queueOpen, setQueueOpen] = useState(showQueue)
  const [notices, setNotices] = useState<AppNotice[]>(
    billingMissing && !confirmed
      ? [{ id: 'wrap-up-billing', message: "Charl Spurgon's billing details are incomplete. Add them to confirm this invoice.", tone: 'warning' }]
      : [],
  )
  const [drawerOpen, setDrawerOpen] = useState(true)

  useEffect(() => {
    const handleNotice = (event: Event) => {
      const notice = (event as CustomEvent<AppNotice>).detail
      if (!notice?.message) return
      const id = notice.id ?? createAppNoticeId()
      setNotices((current) => [...current.filter((item) => item.id !== id), { ...notice, id }].slice(-4))
    }
    const handleDismiss = (event: Event) => {
      const id = (event as CustomEvent<{ id?: string }>).detail?.id
      if (!id) return
      setNotices((current) => current.filter((item) => item.id !== id))
    }
    window.addEventListener(appNoticeEventName, handleNotice)
    window.addEventListener('allidesk:notice-dismiss', handleDismiss)
    return () => {
      window.removeEventListener(appNoticeEventName, handleNotice)
      window.removeEventListener('allidesk:notice-dismiss', handleDismiss)
    }
  }, [])
  const current = previewSessions[2]
  const displayed = useMemo(() => getDisplayedSessionStatus({
    sessionStatus: current.sessionStatus,
    bookingStatus: current.bookingStatus,
    startAt: current.startAt,
    endAt: current.endAt,
    now: previewNow,
    timeZone,
  }), [current.bookingStatus, current.endAt, current.sessionStatus, current.startAt])

  return (
    <AppShell
      sidebar={(
        <PracticeSidebar
          pathname="/bookings"
          routes={adminPreviewRoutes}
          practiceItems={practiceNavigationItems}
          practiceName="Harbour Kids Therapy"
          timeZone="Africa/Johannesburg"
          displayName="Lebo Mokoena"
          email="lebo@harbour.example"
          roleLabel="Admin"
          workspaceName="Harbour Kids Therapy"
          onLogout={() => undefined}
          hrefForPath={() => '/session-preview'}
          defaultPracticeOpen
        />
      )}
      topbar={(
        <Topbar
          title="Bookings"
          actions={(
            <div className="topbar-actions">
              <AppNoticeStack
                notices={notices}
                firstName="Lebo"
                timeZone="Africa/Johannesburg"
                showGreeting
                onDismissNotice={(id) => setNotices((current) => current.filter((notice) => notice.id !== id))}
              />
            </div>
          )}
        />
      )}
    >
      <MainContent>
    <div className="booking-engine-page session-engine-page">
      <Card className="practice-profile-form-card">
        <div className="practice-profile-form-header">
          <div className="session-patient-heading">
            <span>Session workspace</span>
            <h3>{current.patientName}</h3>
            <div className="session-patient-status-row">
              <StatusBadge tone={displayed.tone}>{displayed.label}</StatusBadge>
            </div>
          </div>
          <div className="session-header-actions">
            <div className="patients-action-row">
              <ButtonLink variant="secondary" to="/session-preview?dialog=0">Patient File</ButtonLink>
              <WrapUpTodayButton variant="secondary" previewCount={previewQueue.length} onClick={() => setQueueOpen(true)} />
              <Button onClick={() => setDialogOpen(true)}>Completed</Button>
            </div>
            <div className="session-terminal-secondary-actions" aria-label="Other session outcomes">
              <button type="button">Cancelled</button>
              <span aria-hidden="true">·</span>
              <button type="button">No Show</button>
            </div>
          </div>
        </div>
        <p className="quiet">Fictional preview data for 1 January 2027, 14:20 Africa/Johannesburg.</p>
        <div className="booking-agenda-list" style={{ marginTop: 12 }}>
          {previewSessions.map((session) => {
            const status = getDisplayedSessionStatus({
              sessionStatus: session.sessionStatus,
              bookingStatus: session.bookingStatus,
              startAt: session.startAt,
              endAt: session.endAt,
              now: previewNow,
              timeZone,
            })
            return (
              <button type="button" key={session.id}>
                <div className="booking-agenda-time">
                  <strong>{session.startAt.slice(11, 16)}</strong>
                  <span>60 min</span>
                </div>
                <div>
                  <strong>{session.patientName}</strong>
                  <span>Preview therapist · fictional appointment</span>
                </div>
                <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
              </button>
            )
          })}
        </div>
      </Card>

      {drawerOpen && (
      <div className="practice-side-panel-backdrop" role="presentation">
        <section className="practice-side-panel practice-session-panel" role="dialog" aria-modal="true" aria-label="Session workspace">
          <div className="modal-header">
            <div><p>Session</p><h2>Session Workspace</h2></div>
            <CloseButton className="session-panel-close" label="Close session workspace" onClick={() => setDrawerOpen(false)} />
          </div>
          <div className="practice-session-panel-body" style={{ padding: 16 }}>
            <p className="session-wrapup-kicker">Fictional session drawer</p>
            <h3>{current.patientName}</h3>
            <p>This drawer stays open behind wrap-up so stacking can be checked. Completed opens the wrap-up wizard above this panel.</p>
            <Button onClick={() => setDialogOpen(true)}>Completed</Button>
          </div>
        </section>
      </div>
      )}

      {dialogOpen && (
        <SessionWrapUpWizard
          preview={previewFixture(startStep, billingMissing, confirmed)}
          onClose={() => setDialogOpen(false)}
        />
      )}
      {queueOpen && (
        <WrapUpTodayQueue
          previewItems={previewQueue}
          onClose={() => setQueueOpen(false)}
        />
      )}
    </div>
      </MainContent>
    </AppShell>
  )
}
