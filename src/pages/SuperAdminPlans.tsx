import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ErrorState, LoadingState } from '../components/UiState'
import { CloseButton } from '../components/CloseButton'
import { Button, Card, StatusBadge } from '../components/ui'
import { useEscapeToClose } from '../lib/useEscapeToClose'
import { showErrorNotice, showSuccessNotice } from '../lib/appNotice'
import {
  assignSuperAdminPracticePlan,
  formatPlanLimits,
  formatPlanPrice,
  listSuperAdminPlans,
  listSuperAdminTenants,
  updateSuperAdminPlan,
  type SuperAdminPlan,
  type SuperAdminTenantSummary,
} from '../lib/superAdmin'

export function SuperAdminPlansPage() {
  const [plans, setPlans] = useState<SuperAdminPlan[]>([])
  const [tenants, setTenants] = useState<SuperAdminTenantSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [editingPlan, setEditingPlan] = useState<SuperAdminPlan | null>(null)
  const [savingTenantId, setSavingTenantId] = useState('')

  const loadPlans = async () => {
    setLoading(true)
    setError('')
    try {
      const [nextPlans, nextTenants] = await Promise.all([listSuperAdminPlans(), listSuperAdminTenants()])
      setPlans(nextPlans)
      setTenants(nextTenants)
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Plans could not be loaded.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadPlans()
  }, [])

  const practiceCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const tenant of tenants) {
      const key = tenant.plan_code || 'none'
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    return counts
  }, [tenants])

  const changePracticePlan = async (tenant: SuperAdminTenantSummary, planCode: string) => {
    if (!planCode || planCode === tenant.plan_code) return
    setSavingTenantId(tenant.tenant_id)
    try {
      await assignSuperAdminPracticePlan(tenant.tenant_id, tenant.tenant_status, planCode)
      showSuccessNotice(`${tenant.practice_name} is now on ${planCode}.`)
      await loadPlans()
    } catch (assignError) {
      showErrorNotice(assignError instanceof Error ? assignError.message : 'The practice plan could not be changed.')
    } finally {
      setSavingTenantId('')
    }
  }

  return (
    <div className="super-admin-console">
      <header className="super-admin-page-header">
        <div>
          <p>Platform</p>
          <h2>Plans</h2>
          <span>Review plan prices and limits, then change which plan a practice is on.</span>
        </div>
      </header>

      {loading && <LoadingState title="Loading plans" description="Checking Super Admin access and loading subscription plans." />}
      {!loading && error && (
        <ErrorState
          title="Plans unavailable"
          description={error}
          actions={<Button onClick={() => void loadPlans()}>Try again</Button>}
        />
      )}

      {!loading && !error && (
        <>
          <Card className="super-admin-list-card">
            <div className="super-admin-section-heading">
              <div>
                <h3>Plan catalogue</h3>
                <p>Prices, user limits, and whether a plan is active.</p>
              </div>
            </div>
            {plans.length === 0 && <p className="super-admin-empty">No plans are available yet.</p>}
            <div className="super-admin-plan-list">
              {plans.map((plan) => (
                <article className="super-admin-plan-card" key={plan.id}>
                  <div>
                    <strong>{plan.plan_name}</strong>
                    <span>{plan.description || 'No description'}</span>
                  </div>
                  <div>
                    <span>Price</span>
                    <strong>{formatPlanPrice(plan)}</strong>
                  </div>
                  <div>
                    <span>Included</span>
                    <strong>{formatPlanLimits(plan)}</strong>
                  </div>
                  <div>
                    <span>Practices</span>
                    <strong>{practiceCounts.get(plan.plan_code) ?? 0}</strong>
                  </div>
                  <StatusBadge tone={plan.is_active ? 'success' : 'warning'}>{plan.is_active ? 'Active' : 'Inactive'}</StatusBadge>
                  <Button variant="secondary" onClick={() => setEditingPlan(plan)}>Edit plan</Button>
                </article>
              ))}
            </div>
          </Card>

          <Card className="super-admin-list-card">
            <div className="super-admin-section-heading">
              <div>
                <h3>Practice plans</h3>
                <p>Change the plan assigned to each practice. Status stays the same.</p>
              </div>
            </div>
            {tenants.length === 0 && <p className="super-admin-empty">No practices are available yet.</p>}
            <div className="super-admin-plan-practice-list">
              {tenants.map((tenant) => (
                <div className="super-admin-plan-practice-row" key={tenant.tenant_id}>
                  <div>
                    <Link to={`/super-admin/tenants/${tenant.tenant_id}`}>{tenant.practice_name}</Link>
                    <span>{tenant.plan_name || 'No plan'}</span>
                  </div>
                  <label>
                    <span>Plan</span>
                    <select
                      value={tenant.plan_code || ''}
                      disabled={savingTenantId === tenant.tenant_id}
                      onChange={(event) => void changePracticePlan(tenant, event.target.value)}
                    >
                      {!tenant.plan_code && <option value="">No plan</option>}
                      {plans.filter((plan) => plan.is_active || plan.plan_code === tenant.plan_code).map((plan) => (
                        <option value={plan.plan_code} key={plan.id}>{plan.plan_name}</option>
                      ))}
                    </select>
                  </label>
                </div>
              ))}
            </div>
          </Card>
        </>
      )}

      {editingPlan && (
        <EditPlanModal
          plan={editingPlan}
          onClose={() => setEditingPlan(null)}
          onSaved={async () => {
            setEditingPlan(null)
            await loadPlans()
          }}
        />
      )}
    </div>
  )
}

function EditPlanModal({
  plan,
  onClose,
  onSaved,
}: {
  plan: SuperAdminPlan
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  useEscapeToClose(onClose)
  const [planName, setPlanName] = useState(plan.plan_name)
  const [description, setDescription] = useState(plan.description ?? '')
  const [priceMonthly, setPriceMonthly] = useState(plan.price_monthly == null ? '' : String(plan.price_monthly))
  const [userMin, setUserMin] = useState(plan.user_min == null ? '' : String(plan.user_min))
  const [userMax, setUserMax] = useState(plan.user_max == null ? '' : String(plan.user_max))
  const [isActive, setIsActive] = useState(plan.is_active)
  const [isPublic, setIsPublic] = useState(plan.is_public)
  const [saving, setSaving] = useState(false)

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!planName.trim()) {
      showErrorNotice('Enter the plan name.')
      return
    }
    setSaving(true)
    try {
      await updateSuperAdminPlan(plan.id, {
        plan_name: planName.trim(),
        description: description.trim() || null,
        user_min: userMin === '' ? null : Number(userMin),
        user_max: userMax === '' ? null : Number(userMax),
        price_monthly: priceMonthly === '' ? null : Number(priceMonthly),
        is_active: isActive,
        is_public: isPublic,
      })
      showSuccessNotice(`${planName.trim()} was updated.`)
      await onSaved()
    } catch (saveError) {
      showErrorNotice(saveError instanceof Error ? saveError.message : 'The plan could not be updated.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <section className="modal-window super-admin-modal" aria-label="Edit plan">
        <div className="modal-header">
          <div>
            <p>Plans</p>
            <h2>Edit {plan.plan_name}</h2>
          </div>
          <CloseButton label="Close edit plan" onClick={onClose} />
        </div>
        <form onSubmit={(event) => void handleSubmit(event)}>
          <div className="modal-body super-admin-form-grid">
            <label>
              <span>Plan name *</span>
              <input value={planName} onChange={(event) => setPlanName(event.target.value)} required />
            </label>
            <label>
              <span>Monthly price</span>
              <input type="number" min="0" step="1" value={priceMonthly} onChange={(event) => setPriceMonthly(event.target.value)} />
            </label>
            <label>
              <span>Minimum users</span>
              <input type="number" min="0" step="1" value={userMin} onChange={(event) => setUserMin(event.target.value)} />
            </label>
            <label>
              <span>Maximum users</span>
              <input type="number" min="0" step="1" value={userMax} onChange={(event) => setUserMax(event.target.value)} />
            </label>
            <label className="super-admin-form-wide">
              <span>What is included</span>
              <input value={description} onChange={(event) => setDescription(event.target.value)} />
            </label>
            <label className="super-admin-checkbox">
              <input type="checkbox" checked={isActive} onChange={(event) => setIsActive(event.target.checked)} />
              <span>Plan is active</span>
            </label>
            <label className="super-admin-checkbox">
              <input type="checkbox" checked={isPublic} onChange={(event) => setIsPublic(event.target.checked)} />
              <span>Plan is public</span>
            </label>
          </div>
          <div className="modal-footer">
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save plan'}</Button>
          </div>
        </form>
      </section>
    </div>
  )
}
