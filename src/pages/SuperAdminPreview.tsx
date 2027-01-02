import { Link } from 'react-router-dom'
import { Card, StatusBadge } from '../components/ui'
import { AppShell, MainContent, Topbar } from '../layout/AppShell'
import {
  buildSuperAdminHealthPractices,
  formatWhen,
  PENDING_QUEUE_EXPLANATION,
  setupReadyCount,
  STUCK_PENDING_HOURS,
  type SuperAdminQueueSignal,
  type SuperAdminTenantDetail,
  type SuperAdminTenantSummary,
} from '../lib/superAdmin'
import { onboardingStatusLabel } from '../lib/onboardingClient'
import { SetupHealthPanel } from './SuperAdminTenant'

const previewTenants: SuperAdminTenantSummary[] = [
  {
    tenant_id: 'tenant-oak',
    practice_name: 'Oak & Ivy Therapy',
    trading_name: 'Oak & Ivy',
    tenant_code: 'oak-ivy-therapy',
    tenant_status: 'active',
    plan_code: 'professional',
    plan_name: 'Professional',
    subscription_status: 'active',
    trial_ends_at: null,
    created_at: '2026-11-02T08:00:00.000Z',
    staff_active_count: 4,
    staff_total_count: 4,
    has_practice_email: true,
    has_price_list: true,
    has_billing_settings: true,
    active_patients_count: 38,
    bookings_count: 112,
    pending_queue_count: 0,
    failed_queue_count: 0,
  },
  {
    tenant_id: 'tenant-harbour',
    practice_name: 'Harbour Speech Studio',
    trading_name: 'Harbour Speech',
    tenant_code: 'harbour-speech-studio',
    tenant_status: 'active',
    plan_code: 'starter',
    plan_name: 'Starter',
    subscription_status: 'active',
    trial_ends_at: null,
    created_at: '2026-12-04T08:00:00.000Z',
    staff_active_count: 2,
    staff_total_count: 2,
    has_practice_email: true,
    has_price_list: true,
    has_billing_settings: true,
    active_patients_count: 16,
    bookings_count: 41,
    pending_queue_count: 2,
    failed_queue_count: 0,
  },
  {
    tenant_id: 'tenant-north',
    practice_name: 'Northbank Psychology',
    trading_name: null,
    tenant_code: 'northbank-psychology',
    tenant_status: 'trial',
    plan_code: 'starter',
    plan_name: 'Starter',
    subscription_status: 'trial',
    trial_ends_at: '2027-01-20T00:00:00.000Z',
    created_at: '2026-12-21T08:00:00.000Z',
    staff_active_count: 1,
    staff_total_count: 1,
    has_practice_email: true,
    has_price_list: false,
    has_billing_settings: true,
    active_patients_count: 3,
    bookings_count: 5,
    pending_queue_count: 0,
    failed_queue_count: 1,
  },
]

const previewSignals: SuperAdminQueueSignal[] = [
  { tenant_id: 'tenant-harbour', failed_count: 0, stuck_count: 1 },
  { tenant_id: 'tenant-north', failed_count: 1, stuck_count: 0 },
]

function previewTenantDetail(kind: 'fresh' | 'partial'): SuperAdminTenantDetail {
  const fresh = kind === 'fresh'
  return {
    tenant: {
      id: fresh ? 'tenant-fresh' : 'tenant-partial',
      practice_name: fresh ? 'Willow Tree Therapy' : 'Harbour Kids Therapy',
      trading_name: fresh ? 'Willow Tree Therapy' : 'Harbour Kids',
      tenant_code: fresh ? 'willow-tree-therapy' : 'harbour-kids-therapy',
      primary_contact_name: fresh ? 'Amina Patel' : 'Lebo Mokoena',
      primary_contact_email: fresh ? 'amina@willow-tree.example' : 'lebo@harbour-kids.example',
      primary_contact_phone: null,
      country: 'South Africa',
      time_zone: 'Africa/Johannesburg',
      tenant_status: 'trial',
      created_at: '2027-01-02T07:00:00.000Z',
    },
    subscription: {
      subscription_status: 'trial',
      billing_cycle: 'monthly',
      trial_started_at: '2027-01-02T07:00:00.000Z',
      trial_ends_at: '2027-02-01T07:00:00.000Z',
      next_billing_date: '2027-02-01',
      plan_code: 'starter',
      plan_name: 'Starter',
    },
    practice_profile: {
      id: fresh ? 'profile-fresh' : 'profile-partial',
      legal_name: fresh ? 'Willow Tree Therapy' : 'Harbour Kids Therapy',
      trading_name: fresh ? 'Willow Tree Therapy' : 'Harbour Kids',
      main_email: fresh ? 'amina@willow-tree.example' : 'hello@harbour-kids.example',
      main_phone: fresh ? null : '021 555 0148',
      website: null,
      default_time_zone: 'Africa/Johannesburg',
      default_country: 'South Africa',
      default_currency: 'ZAR',
      profile_status: fresh ? 'draft' : 'active',
    },
    billing_settings: {
      id: fresh ? 'billing-fresh' : 'billing-partial',
      invoice_prefix: 'INV',
      statement_prefix: 'ST',
      payment_terms_days: 7,
      billing_cycle: 'per_invoice',
      statement_schedule: 'monthly',
      monthly_statement_day: 27,
      has_default_bank_account: !fresh,
      vat_configured_at: null,
    },
    setup: {
      has_practice_email: true,
      has_price_list: false,
      has_billing_settings: true,
      has_main_location: true,
      has_price_list_items: false,
      main_location_has_address: !fresh,
    },
    onboarding: {
      onboarding_status: fresh ? 'invited' : 'details_done',
      admin_email: fresh ? 'amina@willow-tree.example' : 'lebo@harbour-kids.example',
      invited_at: '2027-01-02T07:00:00.000Z',
      details_completed_at: fresh ? null : '2027-01-02T08:15:00.000Z',
      banking_saved_at: fresh ? null : '2027-01-02T09:00:00.000Z',
      vat_saved_at: null,
      prices_ready_at: null,
      setup_completed_at: null,
    },
    health: {
      staff_active_count: fresh ? 0 : 1,
      staff_total_count: fresh ? 0 : 1,
      active_patients_count: 0,
      bookings_count: 0,
      pending_queue_count: 0,
      failed_queue_count: 0,
    },
    staff: [],
    audit_logs: [],
  }
}

function statusTone(status: string): 'neutral' | 'success' | 'warning' | 'danger' | 'info' {
  if (status === 'active') return 'success'
  if (status === 'trial') return 'info'
  if (status === 'suspended') return 'warning'
  if (status === 'cancelled' || status === 'archived') return 'danger'
  return 'neutral'
}

function practiceHealth(tenant: SuperAdminTenantSummary): { label: string; tone: 'success' | 'warning' | 'danger' } {
  if (tenant.failed_queue_count > 0) {
    return { label: `${tenant.failed_queue_count} failed`, tone: 'danger' }
  }
  if (tenant.pending_queue_count > 0) {
    return { label: `${tenant.pending_queue_count} pending`, tone: 'warning' }
  }
  const readyCount = setupReadyCount(tenant)
  if (readyCount < 3) {
    return { label: `Setup ${readyCount}/3`, tone: 'warning' }
  }
  return { label: 'Healthy', tone: 'success' }
}

export function SuperAdminPreviewPage() {
  const params = new URLSearchParams(window.location.search)
  const requestedView = params.get('view')
  const view = requestedView === 'health' || requestedView === 'fresh' || requestedView === 'partial' ? requestedView : 'practices'
  const previewDetail = view === 'fresh' || view === 'partial' ? previewTenantDetail(view) : null
  const practices = buildSuperAdminHealthPractices(previewTenants, previewSignals)
  const issues = practices.flatMap((practice) => practice.issues)
  const counts = {
    practices: previewTenants.length,
    attention: practices.length,
    failed: issues.filter((issue) => issue.category === 'Failed sends or jobs').reduce((total, issue) => total + issue.count, 0),
    stuck: issues.filter((issue) => issue.category === 'Stuck queue').reduce((total, issue) => total + issue.count, 0),
    issues: issues.length,
  }

  return (
    <AppShell
      sidebar={(
        <nav className="main-nav platform-nav" aria-label="Super Admin preview">
          <Link to="/super-admin-preview">Practices</Link>
          <Link to="/super-admin-preview?view=health">Health</Link>
          <Link to="/super-admin-preview?view=fresh">Fresh practice</Link>
          <Link to="/super-admin-preview?view=partial">Partly set up</Link>
        </nav>
      )}
      topbar={<Topbar title="Super Admin" />}
    >
      <MainContent>
        {previewDetail ? (
          <div className="super-admin-console">
            <header className="super-admin-page-header">
              <div>
                <p>Practice support</p>
                <h2>{previewDetail.tenant.practice_name}</h2>
                <span>{previewDetail.practice_profile?.trading_name || previewDetail.tenant.tenant_code} · {previewDetail.tenant.time_zone}</span>
              </div>
              <StatusBadge tone="info">{previewDetail.tenant.tenant_status}</StatusBadge>
              <StatusBadge tone="warning">{onboardingStatusLabel(previewDetail.onboarding?.onboarding_status)}</StatusBadge>
              {previewDetail.onboarding?.onboarding_status === 'invited' && (
                <span>Invite sent {formatWhen(previewDetail.onboarding.invited_at)}</span>
              )}
            </header>
            <SetupHealthPanel
              detail={previewDetail}
              onboarding={previewDetail.onboarding ? { tenant_id: previewDetail.tenant.id, ...previewDetail.onboarding } : null}
              resending={false}
              onResend={() => undefined}
              onUpdated={async () => undefined}
            />
          </div>
        ) : view === 'practices' ? (
          <div className="super-admin-console">
            <header className="super-admin-page-header">
              <div>
                <p>Platform</p>
                <h2>Practices</h2>
                <span>Fictional preview data. Pending counts only include emails, reminders and background jobs still waiting to run.</span>
              </div>
            </header>
            <Card className="super-admin-list-card">
              <div className="super-admin-practice-list" role="table" aria-label="Practices">
                <div className="super-admin-practice-list-head" role="row">
                  <span>Practice</span>
                  <span>Plan</span>
                  <span>Status</span>
                  <span>Staff</span>
                  <span>Patients</span>
                  <span>Onboarding</span>
                  <span title={PENDING_QUEUE_EXPLANATION}>Health</span>
                </div>
                {previewTenants.map((tenant) => {
                  const health = practiceHealth(tenant)
                  return (
                    <div className="super-admin-practice-row" key={tenant.tenant_id} role="row">
                      <div>
                        <strong>{tenant.practice_name}</strong>
                        <span>{tenant.trading_name || tenant.plan_name || tenant.tenant_code}</span>
                      </div>
                      <span>{tenant.plan_name || 'No plan'}</span>
                      <StatusBadge tone={statusTone(tenant.tenant_status)}>{tenant.tenant_status}</StatusBadge>
                      <span>{tenant.staff_active_count} active</span>
                      <span>{tenant.active_patients_count}</span>
                      <StatusBadge tone="success">Setup done</StatusBadge>
                      <span title={health.label.endsWith(' pending') ? PENDING_QUEUE_EXPLANATION : undefined}>
                        <StatusBadge tone={health.tone}>{health.label}</StatusBadge>
                      </span>
                    </div>
                  )
                })}
              </div>
            </Card>
          </div>
        ) : (
          <div className="super-admin-console">
            <header className="super-admin-page-header">
              <div>
                <p>Platform</p>
                <h2>Platform Health</h2>
                <span>Fictional preview data. Pending work is {PENDING_QUEUE_EXPLANATION.charAt(0).toLowerCase() + PENDING_QUEUE_EXPLANATION.slice(1)}.</span>
              </div>
            </header>
            <Card className={`super-admin-health-banner ${practices.length > 0 ? 'needs-attention' : 'all-good'}`}>
              <div>
                <p>{practices.length > 0 ? 'Needs attention' : 'All good'}</p>
                <h3>{practices.length} practices need attention</h3>
                <span>{counts.issues} actionable issues, with critical practices listed first.</span>
              </div>
              <StatusBadge tone="warning">Needs attention</StatusBadge>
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
              <div className="super-admin-health-issue-list">
                {practices.map((practice) => (
                  <div className="super-admin-health-practice" key={practice.tenant_id}>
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
                  </div>
                ))}
              </div>
            </Card>
          </div>
        )}
      </MainContent>
    </AppShell>
  )
}
