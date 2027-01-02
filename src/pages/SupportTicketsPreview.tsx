import { useEffect, useState, type ReactNode } from 'react'
import { Link, NavLink, Route, Routes } from 'react-router-dom'
import { HelpSupportPage, type HelpSupportPreview } from './HelpSupport'
import { SuperAdminTicketsPage, type SuperAdminTicketsPreview } from './SuperAdminTickets'
import { AppNoticeStack } from '../components/AppNoticeStack'
import { AppShell, MainContent, Topbar } from '../layout/AppShell'
import { PracticeSidebar } from '../layout/PracticeSidebar'
import { appNoticeEventName, createAppNoticeId, type AppNotice } from '../lib/appNotice'
import type { SupportTicket, SupportTicketDetail, SuperAdminTicketSummary } from '../lib/supportTickets'

const previewTickets: SupportTicket[] = [
  {
    id: 'ticket-oak-1',
    ticket_number: 'AD-1042',
    tenant_id: 'tenant-oak',
    created_by_profile_id: 'staff-1',
    created_by_name: 'Lebo Mokoena',
    created_by_email: 'lebo@oakivy.example',
    created_by_role: 'receptionist',
    topic: 'bookings_calendar',
    issue_kind: 'not_working',
    urgency: 'blocking',
    description: 'The Day calendar is not showing this afternoon’s bookings after I changed a therapist colour.',
    page_url: '/bookings',
    browser_info: 'Mozilla/5.0 · en-ZA',
    status: 'in_progress',
    screenshot_path: null,
    screenshot_name: 'calendar-day.png',
    created_at: '2027-01-02T07:10:00.000Z',
    updated_at: '2027-01-02T07:40:00.000Z',
    resolved_at: null,
  },
  {
    id: 'ticket-oak-2',
    ticket_number: 'AD-1038',
    tenant_id: 'tenant-oak',
    created_by_profile_id: 'staff-2',
    created_by_name: 'Amina Patel',
    created_by_email: 'amina@oakivy.example',
    created_by_role: 'admin',
    topic: 'invoices_payments',
    issue_kind: 'how_do_i',
    urgency: 'soon',
    description: 'How do I resend a statement after a payment was reversed?',
    page_url: '/finance',
    browser_info: 'Mozilla/5.0 · en-ZA',
    status: 'open',
    screenshot_path: null,
    screenshot_name: null,
    created_at: '2027-01-01T14:22:00.000Z',
    updated_at: '2027-01-01T14:22:00.000Z',
    resolved_at: null,
  },
  {
    id: 'ticket-harbour-1',
    ticket_number: 'AD-1031',
    tenant_id: 'tenant-harbour',
    created_by_profile_id: 'staff-3',
    created_by_name: 'Chris Naidoo',
    created_by_email: 'chris@harbour.example',
    created_by_role: 'therapist',
    topic: 'sessions_notes',
    issue_kind: 'idea_request',
    urgency: 'whenever',
    description: 'Could wrap-up keep the last process note open after I save?',
    page_url: '/bookings/sessions',
    browser_info: 'Mozilla/5.0 · en-ZA',
    status: 'resolved',
    screenshot_path: null,
    screenshot_name: null,
    created_at: '2026-12-30T09:05:00.000Z',
    updated_at: '2026-12-31T11:00:00.000Z',
    resolved_at: '2026-12-31T11:00:00.000Z',
  },
]

const staffPreview: HelpSupportPreview = {
  tickets: previewTickets.filter((ticket) => ticket.tenant_id === 'tenant-oak'),
  detail: {
    ticket: previewTickets[0],
    messages: [
      {
        id: 'msg-1',
        author_name: 'AlliDesk team',
        author_kind: 'allidesk',
        body: 'Thanks, we checked the calendar colour setting. Open Practice Setup, then Therapists, and save the colour again.',
        created_at: '2027-01-02T07:40:00.000Z',
      },
    ],
  } satisfies SupportTicketDetail,
}

const adminTickets: SuperAdminTicketSummary[] = previewTickets.map((ticket) => ({
  id: ticket.id,
  ticket_number: ticket.ticket_number,
  tenant_id: ticket.tenant_id,
  practice_name: ticket.tenant_id === 'tenant-oak' ? 'Oak & Ivy Therapy' : 'Harbour Speech Studio',
  created_by_name: ticket.created_by_name,
  created_by_role: ticket.created_by_role,
  topic: ticket.topic,
  issue_kind: ticket.issue_kind,
  urgency: ticket.urgency,
  status: ticket.status,
  description: ticket.description,
  created_at: ticket.created_at,
  updated_at: ticket.updated_at,
}))

const adminPreview: SuperAdminTicketsPreview = {
  tickets: adminTickets,
  practices: [
    { tenant_id: 'tenant-oak', practice_name: 'Oak & Ivy Therapy' },
    { tenant_id: 'tenant-harbour', practice_name: 'Harbour Speech Studio' },
  ],
  detail: {
    ticket: { ...previewTickets[0], practice_name: 'Oak & Ivy Therapy' },
    messages: staffPreview.detail?.messages ?? [],
    internal_notes: [
      {
        id: 'note-1',
        author_name: 'AlliDesk team',
        body: 'Asked Lebo to refresh after saving the therapist colour. No patient details in the ticket.',
        created_at: '2027-01-02T07:35:00.000Z',
      },
    ],
  },
}

function PreviewNoticeHost() {
  const [notices, setNotices] = useState<AppNotice[]>([])

  useEffect(() => {
    const handleNotice = (event: Event) => {
      const notice = (event as CustomEvent<AppNotice>).detail
      if (!notice?.message) return
      const id = notice.id ?? createAppNoticeId()
      setNotices((current) => [...current, { ...notice, id }])
      window.setTimeout(() => {
        setNotices((current) => current.filter((item) => item.id !== id))
      }, 5200)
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

  return (
    <AppNoticeStack
      notices={notices}
      firstName="Lebo"
      timeZone="Africa/Johannesburg"
      showGreeting={false}
      onDismissNotice={(id) => setNotices((current) => current.filter((item) => item.id !== id))}
    />
  )
}

function SuperAdminPreviewShell({ children }: { children: ReactNode }) {
  return (
    <AppShell
      sidebar={(
        <nav className="main-nav platform-nav" aria-label="Super Admin preview">
          <Link to="/support-tickets-preview/admin">Tickets</Link>
        </nav>
      )}
      topbar={<Topbar title="Super Admin" actions={<PreviewNoticeHost />} />}
    >
      <MainContent>{children}</MainContent>
    </AppShell>
  )
}

function StaffPreviewShell({ children }: { children: ReactNode }) {
  return (
    <AppShell
      sidebar={(
        <PracticeSidebar
          pathname="/help/support"
          routes={[
            { path: '/overview', label: 'Overview' },
            { path: '/bookings', label: 'Bookings' },
            { path: '/patients', label: 'Patients' },
            { path: '/finance', label: 'Finance' },
            { path: '/resources', label: 'Resources' },
          ]}
          practiceName="Oak & Ivy Therapy"
          timeZone="Africa/Johannesburg"
          displayName="Lebo Mokoena"
          email="lebo@oakivy.example"
          roleLabel="Receptionist"
          workspaceName="Oak & Ivy Therapy"
          helpHref="/support-tickets-preview/staff"
          onLogout={() => undefined}
        />
      )}
      topbar={<Topbar title="How it works" actions={<PreviewNoticeHost />} />}
    >
      <MainContent>{children}</MainContent>
    </AppShell>
  )
}

export function SupportTicketsPreviewPage() {
  return (
    <Routes>
      <Route
        path="/"
        element={(
          <StaffPreviewShell>
            <div className="help-centre">
              <nav className="help-centre-tabs" aria-label="Help centre">
                <NavLink to="/support-tickets-preview" end>Guides</NavLink>
                <NavLink to="/support-tickets-preview" end>What&apos;s new</NavLink>
                <NavLink to="/support-tickets-preview/staff">Ask AlliDesk</NavLink>
              </nav>
              <HelpSupportPage preview={staffPreview} />
            </div>
          </StaffPreviewShell>
        )}
      />
      <Route
        path="/staff"
        element={(
          <StaffPreviewShell>
            <div className="help-centre">
              <nav className="help-centre-tabs" aria-label="Help centre">
                <NavLink to="/support-tickets-preview" end>Guides</NavLink>
                <NavLink to="/support-tickets-preview" end>What&apos;s new</NavLink>
                <NavLink to="/support-tickets-preview/staff">Ask AlliDesk</NavLink>
              </nav>
              <HelpSupportPage preview={staffPreview} />
            </div>
          </StaffPreviewShell>
        )}
      />
      <Route
        path="/staff/:ticketId"
        element={(
          <StaffPreviewShell>
            <div className="help-centre">
              <HelpSupportPage preview={staffPreview} />
            </div>
          </StaffPreviewShell>
        )}
      />
      <Route
        path="/admin"
        element={(
          <SuperAdminPreviewShell>
            <SuperAdminTicketsPage preview={adminPreview} />
          </SuperAdminPreviewShell>
        )}
      />
      <Route
        path="/admin/:ticketId"
        element={(
          <SuperAdminPreviewShell>
            <SuperAdminTicketsPage preview={adminPreview} />
          </SuperAdminPreviewShell>
        )}
      />
    </Routes>
  )
}
