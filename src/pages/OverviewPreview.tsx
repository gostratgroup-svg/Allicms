import { OverviewTodoPanel } from '../components/overview/OverviewTodoPanel'
import { OverviewWrapUpAction } from '../components/overview/OverviewWrapUpAction'
import { OverviewUnpaidCard } from '../components/overview/OverviewUnpaidCard'
import { ButtonLink, Card, StatusBadge } from '../components/ui'
import type { OverviewTodoItem } from '../lib/overviewTodos'
import { sortUnpaidInvoices } from '../lib/overview'

const previewTodos: OverviewTodoItem[] = [
  {
    id: 'process-note:ses-ami',
    kind: 'process_note',
    title: 'Finish process note',
    patientName: 'Ami Cole',
    patientId: 'pat-ami',
    occurredAt: '2026-12-18T09:00:00.000Z',
    sessionId: 'ses-ami',
    noteStatus: 'draft',
  },
  {
    id: 'wrap-up:ses-ben',
    kind: 'wrap_up_session',
    title: 'Wrap up session',
    patientName: 'Ben Hart',
    patientId: 'pat-ben',
    occurredAt: '2026-12-19T10:00:00.000Z',
    sessionId: 'ses-ben',
  },
  {
    id: 'wrap-up:ses-cara',
    kind: 'wrap_up_session',
    title: 'Wrap up session',
    patientName: 'Cara Nguyen',
    patientId: 'pat-cara',
    occurredAt: '2026-12-20T11:00:00.000Z',
    sessionId: 'ses-cara',
    invoiceId: 'inv-cara',
  },
]

const previewPersonalTodos = [
  { id: 'todo-1', title: 'Call Charl School', due_date: '2027-01-01', patient_id: 'pat-ami', completed_at: null, created_at: '2026-12-28T08:00:00.000Z' },
  { id: 'todo-2', title: 'Send report', due_date: '2026-12-29', patient_id: 'pat-ami', completed_at: null, created_at: '2026-12-21T08:00:00.000Z' },
  { id: 'todo-3', title: 'Phone school', due_date: '2026-12-30', patient_id: 'pat-ben', completed_at: null, created_at: '2026-12-22T08:00:00.000Z' },
]

const previewPatients = [
  { id: 'pat-ami', first_name: 'Amina', last_name: 'Cole', preferred_name: 'Ami', created_at: '2026-12-20T08:00:00.000Z' },
  { id: 'pat-ben', first_name: 'Ben', last_name: 'Hart', preferred_name: null, created_at: '2026-12-18T08:00:00.000Z' },
  { id: 'pat-cara', first_name: 'Cara', last_name: 'Nguyen', preferred_name: 'Cara', created_at: '2026-12-16T08:00:00.000Z' },
  { id: 'pat-drew', first_name: 'Drew', last_name: 'Mokoena', preferred_name: 'Drew', created_at: '2026-12-12T08:00:00.000Z' },
  { id: 'pat-eden', first_name: 'Eden', last_name: 'Peters', preferred_name: 'Eden', created_at: '2026-12-08T08:00:00.000Z' },
  { id: 'pat-farah', first_name: 'Farah', last_name: 'Singh', preferred_name: 'Farah', created_at: '2026-12-04T08:00:00.000Z' },
]

const previewUnpaid = sortUnpaidInvoices([
  { id: 'inv-1', patient_id: 'pat-ami', balance_due: 1250, due_date: '2026-12-04', invoice_number: 'INV-1008', draft_reference: 'DR-1008', currency_code: 'ZAR' },
  { id: 'inv-2', patient_id: 'pat-ben', balance_due: 860, due_date: '2026-12-16', invoice_number: 'INV-1014', draft_reference: 'DR-1014', currency_code: 'ZAR' },
  { id: 'inv-3', patient_id: 'pat-cara', balance_due: 540, due_date: '2026-12-22', invoice_number: 'INV-1019', draft_reference: 'DR-1019', currency_code: 'ZAR' },
  { id: 'inv-4', patient_id: 'pat-drew', balance_due: 980, due_date: '2026-12-30', invoice_number: 'INV-1022', draft_reference: 'DR-1022', currency_code: 'ZAR' },
  { id: 'inv-5', patient_id: 'pat-eden', balance_due: 720, due_date: '2026-11-28', invoice_number: 'INV-0994', draft_reference: 'DR-0994', currency_code: 'ZAR' },
  { id: 'inv-6', patient_id: 'pat-farah', balance_due: 410, due_date: '2026-12-27', invoice_number: 'INV-1025', draft_reference: 'DR-1025', currency_code: 'ZAR' },
], '2026-12-28')

export function OverviewPreviewPage() {
  const params = new URLSearchParams(window.location.search)
  const view = params.get('view') ?? 'todos'
  const todayKey = '2026-12-28'
  const outstandingTotal = previewUnpaid.reduce((total, invoice) => total + invoice.balance_due, 0)
  const overdue = previewUnpaid.filter((invoice) => invoice.due_date && invoice.due_date < todayKey)
  const overdueTotal = overdue.reduce((total, invoice) => total + invoice.balance_due, 0)

  if (view === 'history') {
    return (
      <div className="overview-dashboard" style={{ padding: 16, maxWidth: 720, margin: '0 auto' }}>
        <Card className="patients-foundation-card">
          <span>Patient history</span>
          <h3>Ami Cole</h3>
          <div className="patients-history-list">
            <article>
              <div>
                <div className="patients-history-title">
                  <strong>Task completed: Call Charl School</strong>
                </div>
                <span>1 Jan 2027, 13:40</span>
              </div>
              <p>Completed by Lebo Mokoena at 1 Jan 2027, 13:40</p>
            </article>
            <article>
              <div>
                <div className="patients-history-title">
                  <strong>Process note completed by Lebo Mokoena</strong>
                </div>
                <span>28 Dec 2026, 09:12</span>
              </div>
              <p>Completed by Lebo Mokoena</p>
            </article>
            <article>
              <div>
                <div className="patients-history-title">
                  <strong>Invoice INV-0012 confirmed by Lebo Mokoena</strong>
                </div>
                <span>27 Dec 2026, 16:05</span>
              </div>
              <p>Invoice INV-0012 confirmed by Lebo Mokoena</p>
            </article>
          </div>
        </Card>
      </div>
    )
  }

  return (
    <div className="overview-dashboard" style={{ padding: 16, maxWidth: 980, margin: '0 auto' }}>
      <div className="topbar-heading" style={{ marginBottom: 12 }}>
        <h1>Overview</h1>
      </div>
      <Card className="overview-welcome-card">
        <div>
          <span>Daily command centre</span>
          <h3>Harbour Allied Health</h3>
          <p>Monday, 28 December 2026 · fictional preview data</p>
        </div>
      </Card>
      <div className="overview-main-grid">
        <Card className="overview-panel overview-bookings-panel">
          <div className="overview-panel-heading">
            <div>
              <span>Today’s bookings</span>
              <h3>Appointments</h3>
            </div>
            <div className="overview-panel-actions">
              <OverviewWrapUpAction previewCount={view === 'empty' ? 0 : 2} />
              <ButtonLink variant="ghost" to="/bookings">Open calendar</ButtonLink>
            </div>
          </div>
          <div className="overview-list">
            <article className="overview-list-item is-clickable" role="link" tabIndex={0} aria-label="Open booking for Ami Cole">
              <time>09:00</time>
              <div>
                <strong>Ami Cole</strong>
                <span>Lebo Mokoena · Harbour rooms · In person</span>
              </div>
              <div className="overview-list-meta">
                <StatusBadge tone="success">Completed</StatusBadge>
              </div>
            </article>
            <article className="overview-list-item is-clickable" role="link" tabIndex={0} aria-label="Open booking for Ben Hart">
              <time>11:00</time>
              <div>
                <strong>Ben Hart</strong>
                <span>Lebo Mokoena · Harbour rooms · In person</span>
              </div>
              <div className="overview-list-meta">
                <StatusBadge tone="warning">Awaiting completion</StatusBadge>
              </div>
            </article>
          </div>
        </Card>
        {view === 'empty' ? (
          <OverviewTodoPanel previewItems={[]} previewPersonalTodos={[]} previewPatients={previewPatients} />
        ) : (
          <OverviewTodoPanel
            previewItems={previewTodos}
            previewPersonalTodos={previewPersonalTodos}
            previewPatients={previewPatients}
            previewTab={view === 'mine' || view === 'mine-picker' ? 'mine' : 'practice'}
            previewPatientPickerOpen={view === 'mine-picker'}
            previewOpenItemId={view === 'note' ? 'process-note:ses-ami' : undefined}
            previewNoteBody={view === 'note' ? 'Ami arrived settled and engaged well with the session plan. Continue the current home practice and review goals next week.' : undefined}
          />
        )}
        <OverviewUnpaidCard
          invoices={view === 'empty' ? [] : previewUnpaid}
          patients={previewPatients}
          todayKey={todayKey}
          outstandingTotal={view === 'empty' ? 0 : outstandingTotal}
          overdueTotal={view === 'empty' ? 0 : overdueTotal}
          currencyCode="ZAR"
          overdueCount={view === 'empty' ? 0 : overdue.length}
        />
      </div>
    </div>
  )
}
