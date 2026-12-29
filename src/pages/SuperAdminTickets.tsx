import { Card } from '../components/ui'

export function SuperAdminTicketsPage() {
  return (
    <div className="super-admin-console">
      <header className="super-admin-page-header">
        <div>
          <p>Platform</p>
          <h2>Tickets</h2>
          <span>Support tickets will appear here once ticket logging is approved and connected.</span>
        </div>
      </header>

      <Card className="super-admin-empty-card">
        <p className="super-admin-empty-kicker">No tickets yet</p>
        <h3>Support tickets are not connected</h3>
        <p>
          This page is ready for a later tickets feature. There is no ticket table or Super Admin ticket access in the current database, so nothing can be logged or listed from here yet.
        </p>
      </Card>
    </div>
  )
}
