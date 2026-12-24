import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ErrorState, LoadingState } from '../components/UiState'
import { Button, Card, SearchBar, StatusBadge } from '../components/ui'
import { showErrorNotice, showSuccessNotice } from '../lib/appNotice'
import {
  createSuperAdminTenant,
  listSuperAdminTenants,
  planOptions,
  setupReadyCount,
  tenantStatusOptions,
  type SuperAdminTenantSummary,
} from '../lib/superAdmin'

function statusTone(status: string): 'neutral' | 'success' | 'warning' | 'danger' | 'info' {
  if (status === 'active') return 'success'
  if (status === 'trial') return 'info'
  if (status === 'suspended') return 'warning'
  if (status === 'cancelled' || status === 'archived') return 'danger'
  return 'neutral'
}

export function SuperAdminPage() {
  const [tenants, setTenants] = useState<SuperAdminTenantSummary[]>([])
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [createOpen, setCreateOpen] = useState(false)

  const loadTenants = async () => {
    setLoading(true)
    setError('')
    try {
      setTenants(await listSuperAdminTenants())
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
      <Card className="super-admin-console-hero">
        <div>
          <p>Platform support</p>
          <h2>Practices</h2>
          <span>Overview of AlliDesk practices, setup readiness, staff access, and operational health. Patient records stay with each practice.</span>
        </div>
        <Button onClick={() => setCreateOpen(true)}>New Practice</Button>
      </Card>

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
        <div className="super-admin-tenant-grid">
          {filteredTenants.map((tenant) => {
            const readyCount = setupReadyCount(tenant)
            return (
              <Link className="super-admin-tenant-card" to={`/super-admin/tenants/${tenant.tenant_id}`} key={tenant.tenant_id}>
                <div className="super-admin-tenant-card-top">
                  <div>
                    <strong>{tenant.practice_name}</strong>
                    <span>{tenant.trading_name || tenant.tenant_code}</span>
                  </div>
                  <StatusBadge tone={statusTone(tenant.tenant_status)}>{tenant.tenant_status}</StatusBadge>
                </div>
                <dl>
                  <div><dt>Plan</dt><dd>{tenant.plan_name || 'No plan'}</dd></div>
                  <div><dt>Staff</dt><dd>{tenant.staff_active_count} active / {tenant.staff_total_count}</dd></div>
                  <div><dt>Setup</dt><dd>{readyCount}/3 ready</dd></div>
                  <div><dt>Health</dt><dd>{tenant.failed_queue_count} failed · {tenant.pending_queue_count} pending</dd></div>
                </dl>
                <ul className="super-admin-setup-flags">
                  <li className={tenant.has_practice_email ? 'ready' : ''}>Practice email</li>
                  <li className={tenant.has_price_list ? 'ready' : ''}>Services</li>
                  <li className={tenant.has_billing_settings ? 'ready' : ''}>Billing</li>
                </ul>
                <small>{tenant.active_patients_count} active patients · {tenant.bookings_count} bookings</small>
              </Link>
            )
          })}
        </div>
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
      showSuccessNotice('Practice created with default setup, billing settings, and Johannesburg timezone.')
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
          <button type="button" className="modal-close" onClick={onClose} aria-label="Close create practice">x</button>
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
              <span>Contact email</span>
              <input type="email" value={contactEmail} onChange={(event) => setContactEmail(event.target.value)} />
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
            <p className="super-admin-privacy-note">This creates practice setup only. Super Admin cannot open patient notes, diagnoses, ID numbers, or other patient records from this screen. Use fictional details while testing.</p>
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
