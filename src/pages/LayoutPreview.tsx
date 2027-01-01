import { useState } from 'react'
import { AppNoticeStack } from '../components/AppNoticeStack'
import { SidebarPracticeClock } from '../components/SidebarPracticeClock'
import { RefreshIcon } from '../components/icons'
import { UserAccountMenu } from '../components/UserAccountMenu'
import { Button, Card, IconButton, StatusBadge } from '../components/ui'
import { AppShell, MainContent, Sidebar, Topbar } from '../layout/AppShell'
import { createAppNoticeId, type AppNotice } from '../lib/appNotice'

const previewBookings = [
  { time: '08:30', patient: 'Ami Cole', detail: 'Lebo Mokoena · Room 1 · In person', status: 'Confirmed' },
  { time: '10:00', patient: 'Ben Hart', detail: 'Lebo Mokoena · Room 2 · In person', status: 'Arrived' },
  { time: '14:15', patient: 'Cara Nguyen', detail: 'Sam Patel · Online', status: 'Confirmed' },
]

export function LayoutPreviewPage() {
  const params = new URLSearchParams(window.location.search)
  const view = params.get('view') === 'bookings' ? 'bookings' : 'overview'
  const [notices, setNotices] = useState<AppNotice[]>([])

  const showToast = (tone: AppNotice['tone']) => {
    const notice: AppNotice = {
      id: createAppNoticeId(),
      tone,
      message: tone === 'error' ? 'The booking could not be saved. Please try again.' : 'Booking saved for Ami Cole.',
    }
    setNotices((current) => [...current, notice].slice(-4))
    if (tone === 'success') {
      window.setTimeout(() => {
        setNotices((current) => current.filter((item) => item.id !== notice.id))
      }, 5200)
    }
  }

  return (
    <AppShell
      sidebar={(
        <Sidebar>
          <div className="brand">
            <img src="/assets/AlliDesk_Main_App_logo.png" alt="AlliDesk" className="brand-logo" />
          </div>
          <nav className="main-nav" aria-label="Main navigation">
            <a className={view === 'overview' ? 'active' : ''} href="/layout-preview?view=overview">Overview</a>
            <a className={view === 'bookings' ? 'active' : ''} href="/layout-preview?view=bookings">Bookings</a>
            <a href="/layout-preview?view=overview">Patients</a>
            <a href="/layout-preview?view=overview">Finance</a>
          </nav>
          <div className="sidebar-footer">
            <SidebarPracticeClock practiceName="Harbour Kids Therapy" timeZone="Africa/Johannesburg" />
            <UserAccountMenu
              displayName="Lebo Mokoena"
              email="lebo@harbour.example"
              roleLabel="Therapist"
              workspaceName="Harbour Kids Therapy"
              onLogout={() => undefined}
            />
          </div>
        </Sidebar>
      )}
      topbar={(
        <Topbar
          title={view === 'bookings' ? 'Bookings' : 'Overview'}
          titleAddon={view === 'overview' ? (
            <IconButton className="topbar-refresh" label="Refresh overview" title="Refresh">
              <RefreshIcon size={16} />
            </IconButton>
          ) : undefined}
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
        <div className="overview-dashboard">
          {view === 'overview' ? (
            <>
              <section className="overview-kpi-grid is-compact" aria-label="Today’s practice totals">
                <Card className="overview-kpi-card">
                  <span>Today’s bookings</span>
                  <strong>3</strong>
                  <small>Appointments in the practice today</small>
                </Card>
              </section>
              <Card className="overview-panel">
                <div className="overview-panel-heading">
                  <div>
                    <span>Today’s bookings</span>
                    <h3>Appointments</h3>
                  </div>
                  <div className="overview-panel-actions">
                    <Button variant="secondary" onClick={() => showToast('success')}>Show success notice</Button>
                    <Button variant="secondary" onClick={() => showToast('error')}>Show error notice</Button>
                  </div>
                </div>
                <div className="overview-list">
                  {previewBookings.map((booking) => (
                    <article className="overview-list-item" key={booking.time}>
                      <time>{booking.time}</time>
                      <div>
                        <strong>{booking.patient}</strong>
                        <span>{booking.detail}</span>
                      </div>
                      <StatusBadge>{booking.status}</StatusBadge>
                    </article>
                  ))}
                </div>
              </Card>
            </>
          ) : (
            <Card className="overview-panel">
              <div className="overview-panel-heading">
                <div>
                  <span>Friday, 1 January 2027</span>
                  <h3>Practice calendar</h3>
                </div>
              </div>
              <div className="overview-list">
                {previewBookings.map((booking) => (
                  <article className="overview-list-item" key={booking.time}>
                    <time>{booking.time}</time>
                    <div>
                      <strong>{booking.patient}</strong>
                      <span>{booking.detail}</span>
                    </div>
                    <StatusBadge>{booking.status}</StatusBadge>
                  </article>
                ))}
              </div>
            </Card>
          )}
        </div>
      </MainContent>
    </AppShell>
  )
}
