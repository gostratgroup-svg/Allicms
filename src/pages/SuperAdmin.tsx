import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ErrorState, LoadingState } from '../components/UiState'
import { CloseButton } from '../components/CloseButton'
import { Button, Card, SearchBar, StatusBadge } from '../components/ui'
import { useEscapeToClose } from '../lib/useEscapeToClose'
import { showErrorNotice, showSuccessNotice } from '../lib/appNotice'
import {
  createSuperAdminTenant,
  listPracticeOnboarding,
  listSuperAdminTenants,
  PENDING_QUEUE_EXPLANATION,
  planOptions,
  practiceListSetupIncomplete,
  setupReadyCount,
  tenantStatusOptions,
  type SuperAdminTenantSummary,
} from '../lib/superAdmin'
import { countOpenSupportTickets } from '../lib/supportTickets'
import { onboardingStatusLabel as formatOnboardingStatus } from '../lib/onboardingClient'

function statusTone(status: string): 'neutral' | 'success' | 'warning' | 'danger' | 'info' {
  if (status === 'active') return 'success'
  if (status === 'trial') return 'info'
  if (status === 'suspended') return 'warning'
  if (status === 'cancelled' || status === 'archived') return 'danger'
  return 'neutral'
}

function practiceHealth(tenant: SuperAdminTenantSummary, onboardingStatus?: string): { label: string; tone: 'success' | 'warning' | 'danger' } {
  if (tenant.failed_queue_count > 0) {
    return { label: `${tenant.failed_queue_count} failed`, tone: 'danger' }
  }
  if (tenant.pending_queue_count > 0) {
    return { label: `${tenant.pending_queue_count} pending`, tone: 'warning' }
  }
  if (practiceListSetupIncomplete(onboardingStatus)) {
    return { label: onboardingStatus === 'invited' ? 'Invite not started' : 'Setup incomplete', tone: 'warning' }
  }
  const readyCount = setupReadyCount(tenant)
  if (readyCount < 3) {
    return { label: `Setup ${readyCount}/3`, tone: 'warning' }
  }
  return { label: 'Healthy', tone: 'success' }
}

export function SuperAdminPage() {
  const [tenants, setTenants] = useState<SuperAdminTenantSummary[]>([])
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [onboardingByTenant, setOnboardingByTenant] = useState<Record<string, string>>({})
  const [openTicketCount, setOpenTicketCount] = useState(0)

  const loadTenants = async () => {
    setLoading(true)
    setError('')
    try {
      const [nextTenants, onboardingRows, nextOpenTickets] = await Promise.all([
        listSuperAdminTenants(),
        listPracticeOnboarding(),
        countOpenSupportTickets().catch(() => 0),
      ])
      setTenants(nextTenants)
      setOnboardingByTenant(Object.fromEntries(onboardingRows.map((row) => [row.tenant_id, row.onboarding_status])))
      setOpenTicketCount(nextOpenTickets)
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Practices could not be loaded.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadTenants()
  }, [])

  const filteredTenants = useMemo(() => {
    const searchValue = query.trim().toLowerCase()
    return tenants.filter((tenant) => {
      if (statusFilter !== 'all' && tenant.tenant_status !== statusFilter) return false
      if (!searchValue) return true
      return [tenant.practice_name, tenant.trading_name, tenant.tenant_code, tenant.plan_name, tenant.tenant_status]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(searchValue)
    })
  }, [query, statusFilter, tenants])

  return (
    <div className="super-admin-console">
      <header className="super-admin-page-header">
        <div>
          <p>Platform</p>
          <h2>Practices</h2>
          <span>Scan each practice, then open it for setup, staff, and health details. Patient records stay with the practice.</span>
        </div>
        <Button onClick={() => setCreateOpen(true)}>New Practice</Button>
      </header>

      <Card className="super-admin-open-tickets">
        <div>
          <p>Support tickets</p>
          <strong>{openTicketCount} open ticket{openTicketCount === 1 ? '' : 's'}</strong>
          <span>Practice staff tickets waiting for the AlliDesk team.</span>
        </div>
        <Link to="/super-admin/tickets">Open tickets</Link>
      </Card>

      <Card className="super-admin-toolbar-card">
        <div className="super-admin-console-toolbar">
          <SearchBar label="Search practices" value={query} placeholder="Search by name, plan, or status" onChange={setQuery} />
          <label className="super-admin-filter">
            <span>Status</span>
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="all">All statuses</option>
              {tenantStatusOptions.map((option) => (
                <option value={option.value} key={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
        </div>
      </Card>

      {loading && <LoadingState title="Loading practices" description="Checking Super Admin access and loading the practice overview." />}
      {!loading && error && (
        <ErrorState
          title="Practices unavailable"
          description={error}
          actions={<Button onClick={() => void loadTenants()}>Try again</Button>}
        />
      )}
      {!loading && !error && filteredTenants.length === 0 && (
        <Card>
          <p className="super-admin-empty">No practices match this search. Create a practice to start onboarding.</p>
        </Card>
      )}
      {!loading && !error && filteredTenants.length > 0 && (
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
            {filteredTenants.map((tenant) => {
              const health = practiceHealth(tenant, onboardingByTenant[tenant.tenant_id])
              return (
                <Link className="super-admin-practice-row" to={`/super-admin/tenants/${tenant.tenant_id}`} key={tenant.tenant_id} role="row">
                  <div>
                    <strong>{tenant.practice_name}</strong>
                    <span>{tenant.trading_name || tenant.plan_name || tenant.tenant_code}</span>
                  </div>
                  <span>{tenant.plan_name || 'No plan'}</span>
                  <StatusBadge tone={statusTone(tenant.tenant_status)}>{tenant.tenant_status}</StatusBadge>
                  <span>{tenant.staff_active_count} active</span>
                  <span>{tenant.active_patients_count}</span>
                  <StatusBadge tone={onboardingByTenant[tenant.tenant_id] === 'setup_done' || !onboardingByTenant[tenant.tenant_id] ? 'success' : 'warning'}>
                    {formatOnboardingStatus(onboardingByTenant[tenant.tenant_id])}
                  </StatusBadge>
                  <span title={health.label.endsWith(' pending') ? PENDING_QUEUE_EXPLANATION : undefined}>
                    <StatusBadge tone={health.tone}>{health.label}</StatusBadge>
                  </span>
                </Link>
              )
            })}
          </div>
        </Card>
      )}

      {createOpen && (
        <CreatePracticeModal
          onClose={() => setCreateOpen(false)}
          onCreated={async () => {
            setCreateOpen(false)
            await loadTenants()
          }}
        />
      )}
    </div>
  )
}

function CreatePracticeModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => Promise<void> }) {
  useEscapeToClose(onClose)
  const [practiceName, setPracticeName] = useState('')
  const [tradingName, setTradingName] = useState('')
  const [contactName, setContactName] = useState('')
  const [contactEmail, setContactEmail] = useState('')
  const [contactPhone, setContactPhone] = useState('')
  const [planCode, setPlanCode] = useState('starter')
  const [saving, setSaving] = useState(false)

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!practiceName.trim()) {
      showErrorNotice('Enter the practice name.')
      return
    }
    if (!contactEmail.trim()) {
      showErrorNotice('Enter the contact email. The practice admin uses it to finish setup.')
      return
    }
    setSaving(true)
    try {
      await createSuperAdminTenant({
        practice_name: practiceName.trim(),
        trading_name: tradingName.trim() || undefined,
        primary_contact_name: contactName.trim() || undefined,
        primary_contact_email: contactEmail.trim() || undefined,
        primary_contact_phone: contactPhone.trim() || undefined,
        plan_code: planCode,
        tenant_status: 'trial',
      })
      showSuccessNotice('Practice created. The primary contact is the main admin and will receive a link to finish the practice details.')
      await onCreated()
    } catch (createError) {
      showErrorNotice(createError instanceof Error ? createError.message : 'The practice could not be created.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <section className="modal-window super-admin-modal" aria-label="Create practice">
        <div className="modal-header">
          <div>
            <p>Super Admin</p>
            <h2>New Practice</h2>
          </div>
          <CloseButton label="Close create practice" onClick={onClose} />
        </div>
        <form onSubmit={(event) => void handleSubmit(event)}>
          <div className="modal-body super-admin-form-grid">
            <label>
              <span>Practice name *</span>
              <input value={practiceName} onChange={(event) => setPracticeName(event.target.value)} required />
            </label>
            <label>
              <span>Trading name</span>
              <input value={tradingName} onChange={(event) => setTradingName(event.target.value)} />
            </label>
            <label>
              <span>Primary contact</span>
              <input value={contactName} onChange={(event) => setContactName(event.target.value)} />
            </label>
            <label>
              <span>Contact email *</span>
              <input type="email" value={contactEmail} onChange={(event) => setContactEmail(event.target.value)} required />
            </label>
            <label>
              <span>Contact phone</span>
              <input value={contactPhone} onChange={(event) => setContactPhone(event.target.value)} />
            </label>
            <label>
              <span>Plan</span>
              <select value={planCode} onChange={(event) => setPlanCode(event.target.value)}>
                {planOptions.map((option) => (
                  <option value={option.value} key={option.value}>{option.label}</option>
                ))}
              </select>
            </label>
            <p className="super-admin-privacy-note">This creates the practice and invites the primary contact as the main admin. Super Admin cannot fill in the practice details form.</p>
          </div>
          <div className="modal-footer">
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={saving}>{saving ? 'Creating...' : 'Create practice'}</Button>
          </div>
        </form>
      </section>
    </div>
  )
}
