import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ErrorState, LoadingState } from '../components/UiState'
import { Button, Card, StatusBadge } from '../components/ui'
import {
  buildSuperAdminHealthIssues,
  listSuperAdminTenants,
  listSuperAdminUsers,
  type SuperAdminHealthIssue,
  type SuperAdminTenantSummary,
} from '../lib/superAdmin'

export function SuperAdminHealthPage() {
  const [tenants, setTenants] = useState<SuperAdminTenantSummary[]>([])
  const [issues, setIssues] = useState<SuperAdminHealthIssue[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadHealth = async () => {
    setLoading(true)
    setError('')
    try {
      const [nextTenants, nextUsers] = await Promise.all([listSuperAdminTenants(), listSuperAdminUsers()])
      setTenants(nextTenants)
      setIssues(buildSuperAdminHealthIssues(nextTenants, nextUsers))
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Platform health could not be loaded.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadHealth()
  }, [])

  const counts = useMemo(() => ({
    practices: tenants.length,
    failed: tenants.reduce((total, tenant) => total + tenant.failed_queue_count, 0),
    pending: tenants.reduce((total, tenant) => total + tenant.pending_queue_count, 0),
    setup: tenants.filter((tenant) => !tenant.has_practice_email || !tenant.has_price_list || !tenant.has_billing_settings).length,
    issues: issues.length,
  }), [issues.length, tenants])

  const needsAttention = issues.length > 0

  return (
    <div className="super-admin-console">
      <header className="super-admin-page-header">
        <div>
          <p>Platform</p>
          <h2>Platform Health</h2>
          <span>See whether any practice has failed work, stuck queues, incomplete setup, or staff access problems.</span>
        </div>
      </header>

      {loading && <LoadingState title="Loading platform health" description="Checking Super Admin access and scanning practice health." />}
      {!loading && error && (
        <ErrorState
          title="Platform health unavailable"
          description={error}
          actions={<Button onClick={() => void loadHealth()}>Try again</Button>}
        />
      )}

      {!loading && !error && (
        <>
          <Card className={`super-admin-health-banner ${needsAttention ? 'needs-attention' : 'all-good'}`}>
            <div>
              <p>{needsAttention ? 'Needs attention' : 'All good'}</p>
              <h3>{needsAttention ? `${counts.issues} issue${counts.issues === 1 ? '' : 's'} across the platform` : 'No platform issues found'}</h3>
              <span>
                {needsAttention
                  ? 'Open a practice from the list below to review setup, staff, and queue health.'
                  : 'Practices have no failed queues, pending queues, setup gaps, or staff access problems in the current records.'}
              </span>
            </div>
            <StatusBadge tone={needsAttention ? 'warning' : 'success'}>{needsAttention ? 'Needs attention' : 'All good'}</StatusBadge>
          </Card>

          <div className="super-admin-health-metrics">
            <Card><span>Practices</span><strong>{counts.practices}</strong></Card>
            <Card><span>Failed events</span><strong>{counts.failed}</strong></Card>
            <Card><span>Pending events</span><strong>{counts.pending}</strong></Card>
            <Card><span>Incomplete setup</span><strong>{counts.setup}</strong></Card>
          </div>

          <Card className="super-admin-list-card">
            <div className="super-admin-section-heading">
              <div>
                <h3>Issues</h3>
                <p>Each item links to the affected practice.</p>
              </div>
            </div>
            {issues.length === 0 && <p className="super-admin-empty">Nothing needs attention right now.</p>}
            <div className="super-admin-health-issue-list">
              {issues.map((issue) => (
                <Link className="super-admin-health-issue" to={`/super-admin/tenants/${issue.tenant_id}`} key={issue.id}>
                  <div>
                    <strong>{issue.practice_name}</strong>
                    <span>{issue.summary}</span>
                  </div>
                  <span>{issue.category}</span>
                  <StatusBadge tone={issue.severity}>{issue.severity === 'danger' ? 'Urgent' : 'Watch'}</StatusBadge>
                </Link>
              ))}
            </div>
          </Card>
        </>
      )}
    </div>
  )
}
