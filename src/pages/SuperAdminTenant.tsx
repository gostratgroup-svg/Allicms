import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ErrorState, LoadingState } from '../components/UiState'
import { CloseButton } from '../components/CloseButton'
import { Button, ButtonLink, Card, StatusBadge, Tabs } from '../components/ui'
import { useEscapeToClose } from '../lib/useEscapeToClose'
import { showErrorNotice, showSuccessNotice } from '../lib/appNotice'
import { onboardingStatusLabel } from '../lib/onboardingClient'
import {
  formatAuditAction,
  formatStaffName,
  formatWhen,
  getSuperAdminTenantDetail,
  inviteSuperAdminUser,
  listPracticeOnboarding,
  resendPracticeInvite,
  PENDING_QUEUE_EXPLANATION,
  planOptions,
  sendSuperAdminPasswordReset,
  staffRoleOptions,
  tenantStatusOptions,
  updateSuperAdminTenantStatus,
  updateSuperAdminUserMembership,
  type SuperAdminStaffMember,
  type SuperAdminTenantDetail,
} from '../lib/superAdmin'
import { formatPlanCostSummary, type PracticePlanCost } from '../lib/platformBilling'
import { getSuperAdminPracticePlanCost } from '../lib/platformBillingClient'

type DetailTab = 'setup' | 'users' | 'activity'

export function SuperAdminTenantPage() {
  const { tenantId = '' } = useParams()
  const [detail, setDetail] = useState<SuperAdminTenantDetail | null>(null)
  const [tab, setTab] = useState<DetailTab>('setup')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [inviteOpen, setInviteOpen] = useState(false)
  const [onboardingStatus, setOnboardingStatus] = useState('setup_done')
  const [resending, setResending] = useState(false)

  const loadDetail = async () => {
    if (!tenantId) return
    setLoading(true)
    setError('')
    try {
      const [nextDetail, onboardingRows] = await Promise.all([getSuperAdminTenantDetail(tenantId), listPracticeOnboarding()])
      setDetail(nextDetail)
      setOnboardingStatus(onboardingRows.find((row) => row.tenant_id === tenantId)?.onboarding_status ?? 'setup_done')
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Practice support details could not be loaded.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadDetail()
  }, [tenantId])

  if (loading) {
    return <LoadingState title="Loading practice" description="Checking Super Admin access and loading setup, staff, and support activity." />
  }

  if (error || !detail) {
    return (
      <ErrorState
        title="Practice unavailable"
        description={error || 'This practice could not be loaded.'}
        actions={<ButtonLink variant="secondary" to="/super-admin">Back to practices</ButtonLink>}
      />
    )
  }

  return (
    <div className="super-admin-console">
      <div className="super-admin-detail-nav">
        <Link to="/super-admin">Back to practices</Link>
      </div>
      <header className="super-admin-page-header">
        <div>
          <p>Practice support</p>
          <h2>{detail.tenant.practice_name}</h2>
          <span>{detail.practice_profile?.trading_name || detail.tenant.trading_name || detail.tenant.tenant_code} · {detail.tenant.time_zone}</span>
        </div>
        <StatusBadge tone={detail.tenant.tenant_status === 'active' ? 'success' : detail.tenant.tenant_status === 'trial' ? 'info' : 'warning'}>
          {detail.tenant.tenant_status}
        </StatusBadge>
        <StatusBadge tone={onboardingStatus === 'setup_done' ? 'success' : 'warning'}>{onboardingStatusLabel(onboardingStatus)}</StatusBadge>
        {onboardingStatus === 'invited' && (
          <Button
            variant="secondary"
            disabled={resending}
            onClick={() => {
              setResending(true)
              void resendPracticeInvite(detail.tenant.id)
                .then(() => showSuccessNotice('A new invite link was queued for the practice admin.'))
                .catch((resendError: unknown) => showErrorNotice(resendError instanceof Error ? resendError.message : 'The invite could not be resent.'))
                .finally(() => setResending(false))
            }}
          >
            {resending ? 'Resending…' : 'Resend link'}
          </Button>
        )}
      </header>

      <Tabs
        className="super-admin-tabs"
        label="Practice support sections"
        value={tab}
        onChange={setTab}
        items={[
          { id: 'setup', label: 'Setup & Health' },
          { id: 'users', label: 'Users & Access' },
          { id: 'activity', label: 'Support Activity' },
        ]}
      />

      {tab === 'setup' && <SetupHealthPanel detail={detail} onUpdated={loadDetail} />}
      {tab === 'users' && (
        <UsersAccessPanel
          detail={detail}
          onInvite={() => setInviteOpen(true)}
          onUpdated={loadDetail}
        />
      )}
      {tab === 'activity' && <SupportActivityPanel detail={detail} />}

      {inviteOpen && (
        <InviteUserModal
          tenantId={detail.tenant.id}
          onClose={() => setInviteOpen(false)}
          onInvited={async () => {
            setInviteOpen(false)
            await loadDetail()
          }}
        />
      )}
    </div>
  )
}

function SetupHealthPanel({ detail, onUpdated }: { detail: SuperAdminTenantDetail; onUpdated: () => Promise<void> }) {
  const [status, setStatus] = useState(detail.tenant.tenant_status)
  const [planCode, setPlanCode] = useState(detail.subscription?.plan_code === 'free' ? 'free' : 'paid')
  const [planCost, setPlanCost] = useState<PracticePlanCost | null>(null)

  useEffect(() => {
    void getSuperAdminPracticePlanCost(detail.tenant.id)
      .then(setPlanCost)
      .catch(() => setPlanCost(null))
  }, [detail.tenant.id, detail.subscription?.plan_code, detail.health.staff_active_count])
  const [saving, setSaving] = useState(false)
  const statementDay = typeof detail.billing_settings?.monthly_statement_day === 'number'
    ? detail.billing_settings.monthly_statement_day
    : 27
  const billingCycleLabel = detail.billing_settings?.billing_cycle === 'per_statement'
    ? `Per statement · day ${statementDay}`
    : 'Per invoice'
  const setupItems = useMemo(() => ([
    { label: 'Practice email', ready: detail.setup.has_practice_email, help: 'Add the main practice email in Practice Setup.' },
    { label: 'Services and price list', ready: detail.setup.has_price_list, help: 'Create at least one price list under Practice Setup.' },
    { label: 'Billing settings', ready: detail.setup.has_billing_settings, help: 'Default billing settings should exist after the practice is created.' },
    { label: 'Main location', ready: detail.setup.has_main_location, help: 'A default Johannesburg location is created with the practice.' },
  ]), [detail.setup])
  const setupReadyCount = setupItems.filter((item) => item.ready).length

  const saveStatus = async () => {
    setSaving(true)
    try {
      await updateSuperAdminTenantStatus(detail.tenant.id, status, planCode)
      showSuccessNotice('Practice status and plan updated.')
      await onUpdated()
    } catch (saveError) {
      showErrorNotice(saveError instanceof Error ? saveError.message : 'Practice status could not be updated.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="super-admin-detail-grid">
      <Card>
        <h3>Practice setup</h3>
        <dl className="super-admin-detail-list">
          <div><dt>Trading name</dt><dd>{detail.practice_profile?.trading_name || detail.tenant.trading_name || 'Not set'}</dd></div>
          <div><dt>Main email</dt><dd>{detail.practice_profile?.main_email || detail.tenant.primary_contact_email || 'Not set'}</dd></div>
          <div><dt>Billing cycle</dt><dd>{billingCycleLabel}</dd></div>
          <div><dt>Plan</dt><dd>{planCost?.plan_name || detail.subscription?.plan_name || 'No plan'}</dd></div>
          <div><dt>Active users</dt><dd>{planCost?.active_user_count ?? detail.health.staff_active_count}</dd></div>
          <div><dt>Monthly cost</dt><dd>{planCost ? formatPlanCostSummary(planCost) : 'Loading...'}</dd></div>
          {typeof planCost?.pending_invite_count === 'number' && planCost.pending_invite_count > 0 && (
            <div><dt>Pending invites</dt><dd>{planCost.pending_invite_count} not billed until they join</dd></div>
          )}
          <div><dt>Subscription</dt><dd>{detail.subscription?.subscription_status || 'None'}</dd></div>
        </dl>
        <div className="super-admin-status-form">
          <label>
            <span>Practice status</span>
            <select value={status} onChange={(event) => setStatus(event.target.value)}>
              {tenantStatusOptions.map((option) => (
                <option value={option.value} key={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
          <label>
            <span>Plan</span>
            <select value={planCode} onChange={(event) => setPlanCode(event.target.value)}>
              {planOptions.map((option) => (
                <option value={option.value} key={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
          <Button onClick={() => void saveStatus()} disabled={saving}>{saving ? 'Saving...' : 'Update status'}</Button>
        </div>
      </Card>

      <Card className="super-admin-checklist-card">
        <div className="super-admin-section-heading">
          <h3>Setup completeness</h3>
          <span>{setupReadyCount} of {setupItems.length} complete</span>
        </div>
        <ul className="super-admin-checklist">
          {setupItems.map((item) => (
            <li key={item.label} className={item.ready ? 'ready' : ''}>
              <div>
                <strong>{item.label}</strong>
                {!item.ready && <small>{item.help}</small>}
              </div>
              <StatusBadge tone={item.ready ? 'success' : 'warning'}>{item.ready ? 'Ready' : 'To do'}</StatusBadge>
            </li>
          ))}
        </ul>
        <p className="super-admin-checklist-note">Use this checklist to help a practice finish setup.</p>
      </Card>

      <Card>
        <h3>Operational health</h3>
        <dl className="super-admin-detail-list">
          <div><dt>Active staff</dt><dd>{detail.health.staff_active_count} / {detail.health.staff_total_count}</dd></div>
          <div><dt>Active patients</dt><dd>{detail.health.active_patients_count} count only</dd></div>
          <div><dt>Bookings</dt><dd>{detail.health.bookings_count} count only</dd></div>
          <div>
            <dt title={PENDING_QUEUE_EXPLANATION}>Pending queue</dt>
            <dd title={PENDING_QUEUE_EXPLANATION}>{detail.health.pending_queue_count}</dd>
          </div>
          <p className="super-admin-checklist-note">{PENDING_QUEUE_EXPLANATION}.</p>
          <div><dt>Failed queue</dt><dd>{detail.health.failed_queue_count}</dd></div>
        </dl>
      </Card>
    </div>
  )
}

function UsersAccessPanel({
  detail,
  onInvite,
  onUpdated,
}: {
  detail: SuperAdminTenantDetail
  onInvite: () => void
  onUpdated: () => Promise<void>
}) {
  const [busyId, setBusyId] = useState('')

  const changeRole = async (member: SuperAdminStaffMember, role: string) => {
    setBusyId(member.tenant_user_id)
    try {
      await updateSuperAdminUserMembership(member.tenant_user_id, { role })
      showSuccessNotice(`${formatStaffName(member)} is now ${role}.`)
      await onUpdated()
    } catch (updateError) {
      showErrorNotice(updateError instanceof Error ? updateError.message : 'The role could not be changed.')
    } finally {
      setBusyId('')
    }
  }

  const toggleActive = async (member: SuperAdminStaffMember) => {
    setBusyId(member.tenant_user_id)
    try {
      await updateSuperAdminUserMembership(member.tenant_user_id, { is_active: !member.is_active })
      showSuccessNotice(member.is_active ? `${formatStaffName(member)} was deactivated.` : `${formatStaffName(member)} was reactivated.`)
      await onUpdated()
    } catch (updateError) {
      showErrorNotice(updateError instanceof Error ? updateError.message : 'Staff access could not be updated.')
    } finally {
      setBusyId('')
    }
  }

  const sendReset = async (member: SuperAdminStaffMember) => {
    setBusyId(member.tenant_user_id)
    try {
      const result = await sendSuperAdminPasswordReset({
        tenant_id: detail.tenant.id,
        profile_id: member.profile_id,
        email: member.email,
      })
      showSuccessNotice(result.message || 'Password reset email sent.')
      await onUpdated()
    } catch (resetError) {
      showErrorNotice(resetError instanceof Error ? resetError.message : 'The password reset email could not be sent.')
    } finally {
      setBusyId('')
    }
  }

  return (
    <Card>
      <div className="super-admin-section-heading">
        <div>
          <h3>Users and access</h3>
          <p>Add staff, change roles, restore access, or send a password reset when someone is locked out.</p>
        </div>
        <Button onClick={onInvite}>Add / Invite User</Button>
      </div>
      {detail.staff.length === 0 && <p className="super-admin-empty">No staff have been added to this practice yet.</p>}
      <div className="super-admin-staff-list">
        {detail.staff.map((member) => (
          <article key={member.tenant_user_id}>
            <div>
              <strong>{formatStaffName(member)}</strong>
              <span>{member.email || 'No email'} · Last sign-in {formatWhen(member.last_sign_in_at)}</span>
            </div>
            <StatusBadge tone={member.is_active ? 'success' : 'warning'}>{member.is_active ? 'Active' : 'Inactive'}</StatusBadge>
            <label>
              <span>Role</span>
              <select
                value={member.role}
                disabled={busyId === member.tenant_user_id}
                onChange={(event) => void changeRole(member, event.target.value)}
              >
                {staffRoleOptions.map((option) => (
                  <option value={option.value} key={option.value}>{option.label}</option>
                ))}
              </select>
            </label>
            <div className="super-admin-staff-actions">
              <Button variant="secondary" disabled={busyId === member.tenant_user_id} onClick={() => void toggleActive(member)}>
                {member.is_active ? 'Deactivate' : 'Reactivate'}
              </Button>
              <Button variant="secondary" disabled={busyId === member.tenant_user_id || !member.email} onClick={() => void sendReset(member)}>
                Send Password Reset
              </Button>
            </div>
          </article>
        ))}
      </div>
    </Card>
  )
}

function SupportActivityPanel({ detail }: { detail: SuperAdminTenantDetail }) {
  return (
    <Card>
      <h3>Support activity</h3>
      <p>Recent Super Admin actions for this practice. Patient records are not included.</p>
      {detail.audit_logs.length === 0 && <p className="super-admin-empty">No Super Admin support actions have been logged for this practice yet.</p>}
      <ol className="super-admin-audit-list">
        {detail.audit_logs.map((entry) => (
          <li key={entry.id}>
            <strong>{formatAuditAction(entry.action)}</strong>
            <span>{entry.actor_name || entry.actor_email || 'Super Admin'} · {formatWhen(entry.created_at)}</span>
            {(entry.target_name || entry.target_email) && <small>{entry.target_name || entry.target_email}</small>}
          </li>
        ))}
      </ol>
    </Card>
  )
}

function InviteUserModal({
  tenantId,
  onClose,
  onInvited,
}: {
  tenantId: string
  onClose: () => void
  onInvited: () => Promise<void>
}) {
  useEscapeToClose(onClose)
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('admin')
  const [saving, setSaving] = useState(false)

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSaving(true)
    try {
      const result = await inviteSuperAdminUser({
        tenant_id: tenantId,
        email: email.trim(),
        full_name: fullName.trim(),
        role,
      })
      showSuccessNotice(result.message || 'Staff member added.')
      await onInvited()
    } catch (inviteError) {
      showErrorNotice(inviteError instanceof Error ? inviteError.message : 'The staff invitation could not be sent.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <section className="modal-window super-admin-modal" aria-label="Add or invite user">
        <div className="modal-header">
          <div>
            <p>Users and access</p>
            <h2>Add / Invite User</h2>
          </div>
          <CloseButton label="Close invite user" onClick={onClose} />
        </div>
        <form onSubmit={(event) => void handleSubmit(event)}>
          <div className="modal-body super-admin-form-grid">
            <label>
              <span>Full name *</span>
              <input value={fullName} onChange={(event) => setFullName(event.target.value)} required />
            </label>
            <label>
              <span>Email *</span>
              <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
            </label>
            <label>
              <span>Role *</span>
              <select value={role} onChange={(event) => setRole(event.target.value)}>
                {staffRoleOptions.map((option) => (
                  <option value={option.value} key={option.value}>{option.label}</option>
                ))}
              </select>
            </label>
            <p className="super-admin-privacy-note">If invitation email is not configured, AlliDesk still creates the login and reports that clearly.</p>
          </div>
          <div className="modal-footer">
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Add user'}</Button>
          </div>
        </form>
      </section>
    </div>
  )
}
