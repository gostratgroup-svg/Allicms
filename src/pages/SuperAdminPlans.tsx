import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ErrorState, LoadingState } from '../components/UiState'
import { Button, Card, StatusBadge } from '../components/ui'
import { showErrorNotice, showSuccessNotice } from '../lib/appNotice'
import {
  formatPlatformMoney,
  formatPlanCostSummary,
  monthlyPlatformCost,
  platformPlanOptions,
  readPlatformBillingSettings,
  type PlatformBillingSettings,
} from '../lib/platformBilling'
import { getSuperAdminPlatformBilling, saveSuperAdminPlatformBilling } from '../lib/platformBillingClient'
import {
  assignSuperAdminPracticePlan,
  listSuperAdminTenants,
  type SuperAdminTenantSummary,
} from '../lib/superAdmin'

export function SuperAdminPlansPage() {
  const [settings, setSettings] = useState<PlatformBillingSettings | null>(null)
  const [tenants, setTenants] = useState<SuperAdminTenantSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [savingTenantId, setSavingTenantId] = useState('')
  const [basePrice, setBasePrice] = useState('499')
  const [extraPrice, setExtraPrice] = useState('199')

  const loadPlans = async () => {
    setLoading(true)
    setError('')
    try {
      const [nextSettings, nextTenants] = await Promise.all([getSuperAdminPlatformBilling(), listSuperAdminTenants()])
      setSettings(nextSettings)
      setTenants(nextTenants)
      setBasePrice(String(nextSettings.base_price_monthly))
      setExtraPrice(String(nextSettings.additional_user_price))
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
    const counts = { paid: 0, free: 0 }
    for (const tenant of tenants) {
      if (tenant.plan_code === 'free') counts.free += 1
      else counts.paid += 1
    }
    return counts
  }, [tenants])

  const savePrices = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!settings) return
    const nextBase = Number(basePrice)
    const nextExtra = Number(extraPrice)
    if (!Number.isFinite(nextBase) || nextBase < 0 || !Number.isFinite(nextExtra) || nextExtra < 0) {
      showErrorNotice('Enter prices of zero or more.')
      return
    }
    setSaving(true)
    try {
      const saved = await saveSuperAdminPlatformBilling({
        ...settings,
        base_price_monthly: nextBase,
        additional_user_price: nextExtra,
      })
      setSettings(saved)
      showSuccessNotice('Plan prices were updated.')
    } catch (saveError) {
      showErrorNotice(saveError instanceof Error ? saveError.message : 'The plan prices could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  const changePracticePlan = async (tenant: SuperAdminTenantSummary, planCode: string) => {
    if (!planCode || planCode === (tenant.plan_code === 'free' ? 'free' : 'paid')) return
    setSavingTenantId(tenant.tenant_id)
    try {
      await assignSuperAdminPracticePlan(tenant.tenant_id, tenant.tenant_status, planCode)
      showSuccessNotice(`${tenant.practice_name} is now on ${planCode === 'free' ? 'Free' : 'AlliDesk'}.`)
      await loadPlans()
    } catch (assignError) {
      showErrorNotice(assignError instanceof Error ? assignError.message : 'The practice plan could not be changed.')
    } finally {
      setSavingTenantId('')
    }
  }

  const prices = settings ?? readPlatformBillingSettings(null)

  return (
    <div className="super-admin-console">
      <header className="super-admin-page-header">
        <div>
          <p>Platform</p>
          <h2>Plans</h2>
          <span>AlliDesk is {formatPlatformMoney(prices.base_price_monthly)} for the first user, plus {formatPlatformMoney(prices.additional_user_price)} for every extra user. Free stays available for pilots.</span>
        </div>
      </header>

      {loading && <LoadingState title="Loading plans" description="Checking Super Admin access and loading the current prices." />}
      {!loading && error && (
        <ErrorState
          title="Plans unavailable"
          description={error}
          actions={<Button onClick={() => void loadPlans()}>Try again</Button>}
        />
      )}

      {!loading && !error && settings && (
        <>
          <Card className="super-admin-list-card">
            <div className="super-admin-section-heading">
              <div>
                <h3>Plan prices</h3>
                <p>These amounts are used for the monthly cost and for AlliDesk invoices.</p>
              </div>
            </div>
            <form className="super-admin-form-grid" onSubmit={(event) => void savePrices(event)}>
              <label>
                <span>First user, per month</span>
                <input type="number" min="0" step="1" value={basePrice} onChange={(event) => setBasePrice(event.target.value)} />
              </label>
              <label>
                <span>Each extra user, per month</span>
                <input type="number" min="0" step="1" value={extraPrice} onChange={(event) => setExtraPrice(event.target.value)} />
              </label>
              <div className="super-admin-plan-summary">
                <div>
                  <span>AlliDesk</span>
                  <strong>{practiceCounts.paid} practices</strong>
                </div>
                <div>
                  <span>Free</span>
                  <strong>{practiceCounts.free} practices</strong>
                </div>
              </div>
              <div className="super-admin-form-wide">
                <Button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save prices'}</Button>
              </div>
            </form>
          </Card>

          <Card className="super-admin-list-card">
            <div className="super-admin-section-heading">
              <div>
                <h3>Practice plans</h3>
                <p>Assign AlliDesk or Free. The monthly cost uses active staff. Pending invites are not billed until they join.</p>
              </div>
            </div>
            {tenants.length === 0 && <p className="super-admin-empty">No practices are available yet.</p>}
            <div className="super-admin-plan-practice-list">
              {tenants.map((tenant) => {
                const planCode = tenant.plan_code === 'free' ? 'free' : 'paid'
                const monthlyCost = monthlyPlatformCost({
                  planCode,
                  activeUserCount: tenant.staff_active_count,
                  basePrice: settings.base_price_monthly,
                  additionalUserPrice: settings.additional_user_price,
                })
                return (
                  <div className="super-admin-plan-practice-row super-admin-plan-practice-row-cost" key={tenant.tenant_id}>
                    <div>
                      <Link to={`/super-admin/tenants/${tenant.tenant_id}`}>{tenant.practice_name}</Link>
                      <span>{formatPlanCostSummary({
                        plan_code: planCode,
                        active_user_count: tenant.staff_active_count,
                        monthly_cost: monthlyCost,
                        base_price_monthly: settings.base_price_monthly,
                        additional_user_price: settings.additional_user_price,
                      })}</span>
                    </div>
                    <StatusBadge tone={planCode === 'free' ? 'info' : 'success'}>{planCode === 'free' ? 'Free' : 'AlliDesk'}</StatusBadge>
                    <label>
                      <span>Plan</span>
                      <select
                        value={planCode}
                        disabled={savingTenantId === tenant.tenant_id}
                        onChange={(event) => void changePracticePlan(tenant, event.target.value)}
                      >
                        {platformPlanOptions.map((plan) => (
                          <option value={plan.value} key={plan.value}>{plan.label}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                )
              })}
            </div>
          </Card>
        </>
      )}
    </div>
  )
}
