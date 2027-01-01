import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ErrorState, LoadingState } from '../components/UiState'
import { Button, Card, StatusBadge } from '../components/ui'
import {
  buildSuperAdminHealthPractices,
  listSuperAdminQueueSignals,
  listSuperAdminTenants,
  PENDING_QUEUE_EXPLANATION,
  STUCK_PENDING_HOURS,
  type SuperAdminHealthPractice,
  type SuperAdminTenantSummary,
} from '../lib/superAdmin'

export function SuperAdminHealthPage() {
  const [tenants, setTenants] = useState<SuperAdminTenantSummary[]>([])
  const [practices, setPractices] = useState<SuperAdminHealthPractice[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadHealth = async () => {
    setLoading(true)
    setError('')
    try {
      const [nextTenants, nextSignals] = await Promise.all([listSuperAdminTenants(), listSuperAdminQueueSignals()])
      setTenants(nextTenants)
      setPractices(buildSuperAdminHealthPractices(nextTenants, nextSignals))
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Platform health could not be loaded.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadHealth()
  }, [])

  const counts = useMemo(() => {
    const issues = practices.flatMap((practice) => practice.issues)
    return {
      practices: tenants.length,
      attention: practices.length,
      critical: practices.filter((practice) => practice.severity === 'danger').length,
      failed: issues.filter((issue) => issue.category === 'Failed sends or jobs').reduce((total, issue) => total + issue.count, 0),
      stuck: issues.filter((issue) => issue.category === 'Stuck queue').reduce((total, issue) => total + issue.count, 0),
      issues: issues.length,
    }
  }, [practices, tenants.length])

  const needsAttention = practices.length > 0

  return (
    <div className="super-admin-console">
      <header className="super-admin-page-header">
        <div>
          <p>Platform</p>
          <h2>Platform Health</h2>
          <span>Only shows problems that need a Super Admin to act. Normal pending work and minor setup gaps are left out. Pending work is {PENDING_QUEUE_EXPLANATION.charAt(0).toLowerCase() + PENDING_QUEUE_EXPLANATION.slice(1)}.</span>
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
              <h3>
                {needsAttention
                  ? `${counts.attention} practice${counts.attention === 1 ? '' : 's'} need attention`
                  : 'No platform issues found'}
              </h3>
              <span>
                {needsAttention
                  ? `${counts.issues} actionable issue${counts.issues === 1 ? '' : 's'}, with critical practices listed first.`
                  : 'No failed jobs, stuck queues, blocked practices, expired trials, or live practices without a plan.'}
              </span>
            </div>
            <StatusBadge tone={needsAttention ? 'warning' : 'success'}>{needsAttention ? 'Needs attention' : 'All good'}</StatusBadge>
          </Card>

          <div className="super-admin-health-metrics">
            <Card><span>Practices</span><strong>{counts.practices}</strong></Card>
            <Card><span>Need attention</span><strong>{counts.attention}</strong></Card>
            <Card><span>Failed sends or jobs</span><strong>{counts.failed}</strong></Card>
            <Card>
              <span title={PENDING_QUEUE_EXPLANATION}>Stuck over {STUCK_PENDING_HOURS}h</span>
              <strong>{counts.stuck}</strong>
            </Card>
          </div>

          <Card className="super-admin-list-card">
            <div className="super-admin-section-heading">
              <div>
                <h3>Issues</h3>
                <p>One group per practice. Open a practice to act.</p>
              </div>
            </div>
            {practices.length === 0 && <p className="super-admin-empty">Nothing needs attention right now.</p>}
            <div className="super-admin-health-issue-list">
              {practices.map((practice) => (
                <Link className="super-admin-health-practice" to={`/super-admin/tenants/${practice.tenant_id}`} key={practice.tenant_id}>
                  <div className="super-admin-health-practice-top">
                    <strong>{practice.practice_name}</strong>
                    <StatusBadge tone={practice.severity}>{practice.severity === 'danger' ? 'Critical' : 'Watch'}</StatusBadge>
                  </div>
                  <ul>
                    {practice.issues.map((issue) => (
                      <li key={issue.id}>
                        <span>{issue.category}</span>
                        <strong>{issue.summary}</strong>
                      </li>
                    ))}
                  </ul>
                </Link>
              ))}
            </div>
          </Card>
        </>
      )}
    </div>
  )
}
