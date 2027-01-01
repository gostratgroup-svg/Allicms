import type { SupabaseClient } from '@supabase/supabase-js'
import { supabase } from './supabase'
import type { Json } from './database.types'
import { readFunctionInvokeError } from './functionErrors'

function looseClient() {
  const client = requireClient()
  return client as unknown as SupabaseClient
}

export type SuperAdminTenantSummary = {
  tenant_id: string
  practice_name: string
  trading_name: string | null
  tenant_code: string
  tenant_status: string
  plan_code: string | null
  plan_name: string | null
  subscription_status: string | null
  trial_ends_at: string | null
  created_at: string
  staff_active_count: number
  staff_total_count: number
  has_practice_email: boolean
  has_price_list: boolean
  has_billing_settings: boolean
  active_patients_count: number
  bookings_count: number
  pending_queue_count: number
  failed_queue_count: number
}

export type SuperAdminStaffMember = {
  tenant_user_id: string
  profile_id: string
  first_name: string | null
  last_name: string | null
  full_name: string | null
  email: string | null
  role: 'admin' | 'therapist' | 'receptionist' | 'finance'
  is_active: boolean
  invited_at: string | null
  activated_at: string | null
  deactivated_at: string | null
  last_sign_in_at: string | null
}

export type SuperAdminPlatformUser = {
  membership_id: string
  profile_id: string
  full_name: string
  email: string | null
  role: string
  role_label: string
  practice_name: string
  tenant_id: string | null
  is_active: boolean
}

export type SuperAdminPlan = {
  id: string
  plan_code: string
  plan_name: string
  description: string | null
  user_min: number | null
  user_max: number | null
  price_monthly: number | null
  currency_code: string
  is_active: boolean
  is_public: boolean
}

export type SuperAdminPlanUpdate = {
  plan_name: string
  description: string | null
  user_min: number | null
  user_max: number | null
  price_monthly: number | null
  is_active: boolean
  is_public: boolean
}

export type SuperAdminHealthIssue = {
  id: string
  tenant_id: string
  practice_name: string
  severity: 'danger' | 'warning'
  category: string
  summary: string
  count: number
}

export type SuperAdminHealthPractice = {
  tenant_id: string
  practice_name: string
  severity: 'danger' | 'warning'
  issues: SuperAdminHealthIssue[]
}

export type SuperAdminQueueSignal = {
  tenant_id: string
  failed_count: number
  stuck_count: number
}

export const STUCK_PENDING_HOURS = 24

export type SuperAdminAuditLog = {
  id: string
  action: string
  actor_profile_id: string | null
  actor_name: string | null
  actor_email: string | null
  target_profile_id: string | null
  target_name: string | null
  target_email: string | null
  metadata: Json
  created_at: string
}

export type SuperAdminTenantDetail = {
  tenant: {
    id: string
    practice_name: string
    trading_name: string | null
    tenant_code: string
    primary_contact_name: string | null
    primary_contact_email: string | null
    primary_contact_phone: string | null
    country: string
    time_zone: string
    tenant_status: string
    created_at: string
  }
  subscription: {
    subscription_status: string | null
    billing_cycle: string | null
    trial_started_at: string | null
    trial_ends_at: string | null
    next_billing_date: string | null
    plan_code: string | null
    plan_name: string | null
  } | null
  practice_profile: {
    id: string
    legal_name: string | null
    trading_name: string | null
    main_email: string | null
    main_phone: string | null
    website: string | null
    default_time_zone: string
    default_country: string
    default_currency: string
    profile_status: string
  } | null
  billing_settings: {
    id: string
    invoice_prefix: string
    statement_prefix: string
    payment_terms_days: number
    billing_cycle: string
    statement_schedule: string
    monthly_statement_day: Json
    has_default_bank_account: boolean
  } | null
  setup: {
    has_practice_email: boolean
    has_price_list: boolean
    has_billing_settings: boolean
    has_main_location: boolean
  }
  health: {
    staff_active_count: number
    staff_total_count: number
    active_patients_count: number
    bookings_count: number
    pending_queue_count: number
    failed_queue_count: number
  }
  staff: SuperAdminStaffMember[]
  audit_logs: SuperAdminAuditLog[]
}

export type CreateTenantInput = {
  practice_name: string
  trading_name?: string
  primary_contact_name?: string
  primary_contact_email?: string
  primary_contact_phone?: string
  plan_code?: string
  tenant_status?: string
}

export const staffRoleOptions = [
  { value: 'admin', label: 'Admin' },
  { value: 'therapist', label: 'Therapist' },
  { value: 'receptionist', label: 'Receptionist' },
  { value: 'finance', label: 'Finance' },
] as const

export const tenantStatusOptions = [
  { value: 'trial', label: 'Trial' },
  { value: 'active', label: 'Active' },
  { value: 'suspended', label: 'Suspended' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'archived', label: 'Archived' },
] as const

export const planOptions = [
  { value: 'free', label: 'Free' },
  { value: 'starter', label: 'Starter' },
  { value: 'professional', label: 'Professional' },
  { value: 'growth', label: 'Growth' },
  { value: 'business', label: 'Business' },
  { value: 'enterprise', label: 'Enterprise' },
] as const

function requireClient() {
  if (!supabase) {
    throw new Error('Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to try Super Admin with live data.')
  }
  return supabase
}

function readErrorMessage(error: { message?: string } | null, fallback: string) {
  return error?.message || fallback
}

export async function listSuperAdminTenants() {
  const client = requireClient()
  const { data, error } = await client.rpc('super_admin_list_tenants')
  if (error) throw new Error(readErrorMessage(error, 'Practices could not be loaded.'))
  return (data ?? []) as SuperAdminTenantSummary[]
}

type PlatformMembershipRow = {
  id: string
  role: string
  is_active: boolean
  tenant_id: string
  profile_id: string
  profile: {
    id: string
    first_name: string | null
    last_name: string | null
    email: string | null
  } | null
  tenant: {
    id: string
    practice_name: string
  } | null
}

type SuperAdminProfileRow = {
  id: string
  first_name: string | null
  last_name: string | null
  email: string | null
}

function profileDisplayName(profile: { first_name?: string | null; last_name?: string | null; email?: string | null } | null) {
  const fullName = [profile?.first_name, profile?.last_name].filter(Boolean).join(' ').trim()
  return fullName || profile?.email || 'Unnamed user'
}

function roleLabel(role: string) {
  if (role === 'super_admin') return 'Super Admin'
  return staffRoleOptions.find((option) => option.value === role)?.label ?? role
}

export async function listSuperAdminUsers() {
  const client = requireClient()
  const [{ data: membershipRows, error: membershipError }, { data: superAdminRows, error: superAdminError }] = await Promise.all([
    client
      .from('tenant_users')
      .select(`
        id,
        role,
        is_active,
        tenant_id,
        profile_id,
        profile:profiles ( id, first_name, last_name, email ),
        tenant:tenants ( id, practice_name )
      `)
      .is('deleted_at', null)
      .order('created_at', { ascending: false }),
    client
      .from('profiles')
      .select('id, first_name, last_name, email')
      .eq('is_super_admin', true)
      .is('deleted_at', null),
  ])

  if (membershipError) throw new Error(readErrorMessage(membershipError, 'Platform users could not be loaded.'))
  if (superAdminError) throw new Error(readErrorMessage(superAdminError, 'Super Admin users could not be loaded.'))

  const memberships = ((membershipRows ?? []) as PlatformMembershipRow[]).map((row) => ({
    membership_id: row.id,
    profile_id: row.profile_id,
    full_name: profileDisplayName(row.profile),
    email: row.profile?.email ?? null,
    role: row.role,
    role_label: roleLabel(row.role),
    practice_name: row.tenant?.practice_name ?? 'Practice unavailable',
    tenant_id: row.tenant_id,
    is_active: row.is_active,
  }))

  const memberProfileIds = new Set(memberships.map((row) => row.profile_id))
  const platformOnlyUsers = ((superAdminRows ?? []) as SuperAdminProfileRow[])
    .filter((profile) => !memberProfileIds.has(profile.id))
    .map((profile) => ({
      membership_id: `super-admin-${profile.id}`,
      profile_id: profile.id,
      full_name: profileDisplayName(profile),
      email: profile.email,
      role: 'super_admin',
      role_label: 'Super Admin',
      practice_name: 'AlliDesk Platform',
      tenant_id: null,
      is_active: true,
    }))

  return [...platformOnlyUsers, ...memberships].sort((left, right) => left.full_name.localeCompare(right.full_name))
}

export async function getSuperAdminTenantDetail(tenantId: string) {
  const client = requireClient()
  const { data, error } = await client.rpc('super_admin_get_tenant_detail', { p_tenant_id: tenantId })
  if (error) throw new Error(readErrorMessage(error, 'Practice support details could not be loaded.'))
  return data as SuperAdminTenantDetail
}

export async function createSuperAdminTenant(input: CreateTenantInput) {
  const client = looseClient()
  const { data, error } = await client.rpc('super_admin_create_tenant_onboarding', {
    p_practice_name: input.practice_name,
    p_trading_name: input.trading_name || undefined,
    p_primary_contact_name: input.primary_contact_name || undefined,
    p_primary_contact_email: input.primary_contact_email || undefined,
    p_primary_contact_phone: input.primary_contact_phone || undefined,
    p_plan_code: input.plan_code || 'starter',
    p_tenant_status: input.tenant_status || 'trial',
    p_time_zone: 'Africa/Johannesburg',
    p_country: 'South Africa',
    p_app_origin: typeof window === 'undefined' ? 'https://app.allidesk.co.za' : window.location.origin,
  })
  if (error) throw new Error(readErrorMessage(error, 'The practice could not be created.'))
  return data as string
}

export type PracticeOnboardingSummary = {
  tenant_id: string
  onboarding_status: string
  admin_email: string | null
  invited_at: string | null
  details_completed_at: string | null
  setup_completed_at: string | null
}

export async function listPracticeOnboarding() {
  const client = looseClient()
  const { data, error } = await client.rpc('super_admin_list_practice_onboarding')
  if (error) return [] as PracticeOnboardingSummary[]
  return (data ?? []) as PracticeOnboardingSummary[]
}

export async function resendPracticeInvite(tenantId: string) {
  const client = looseClient()
  const { error } = await client.rpc('super_admin_resend_practice_invite', {
    p_tenant_id: tenantId,
    p_app_origin: typeof window === 'undefined' ? 'https://app.allidesk.co.za' : window.location.origin,
  })
  if (error) throw new Error(readErrorMessage(error, 'The invite could not be resent.'))
}

export async function listSuperAdminPlans() {
  const client = requireClient()
  const { data, error } = await client
    .from('subscription_plans')
    .select('id, plan_code, plan_name, description, user_min, user_max, price_monthly, currency_code, is_active, is_public')
    .is('deleted_at', null)
    .order('price_monthly', { ascending: true, nullsFirst: false })

  if (error) throw new Error(readErrorMessage(error, 'Plans could not be loaded.'))
  return (data ?? []) as SuperAdminPlan[]
}

export async function updateSuperAdminPlan(planId: string, updates: SuperAdminPlanUpdate) {
  const client = requireClient()
  const { error } = await client
    .from('subscription_plans')
    .update({
      plan_name: updates.plan_name,
      description: updates.description,
      user_min: updates.user_min,
      user_max: updates.user_max,
      price_monthly: updates.price_monthly,
      is_active: updates.is_active,
      is_public: updates.is_public,
    })
    .eq('id', planId)
    .is('deleted_at', null)

  if (error) throw new Error(readErrorMessage(error, 'The plan could not be updated.'))

  await client.rpc('super_admin_write_audit_log', {
    p_action: 'plan_updated',
    p_metadata: {
      plan_id: planId,
      plan_name: updates.plan_name,
      price_monthly: updates.price_monthly,
      is_active: updates.is_active,
    },
  })
}

export async function assignSuperAdminPracticePlan(tenantId: string, tenantStatus: string, planCode: string) {
  return updateSuperAdminTenantStatus(tenantId, tenantStatus, planCode)
}

export function formatPlanPrice(plan: Pick<SuperAdminPlan, 'price_monthly' | 'currency_code'>) {
  if (plan.price_monthly == null) return 'Custom'
  return new Intl.NumberFormat('en-ZA', {
    style: 'currency',
    currency: plan.currency_code || 'ZAR',
    maximumFractionDigits: 0,
  }).format(plan.price_monthly)
}

export function formatPlanLimits(plan: Pick<SuperAdminPlan, 'user_min' | 'user_max' | 'description'>) {
  if (plan.user_min == null && plan.user_max == null) {
    return plan.description || 'No user limit set'
  }
  if (plan.user_min != null && plan.user_max != null && plan.user_min === plan.user_max) {
    return `${plan.user_min} user${plan.user_min === 1 ? '' : 's'}`
  }
  if (plan.user_min != null && plan.user_max != null) {
    return `${plan.user_min}–${plan.user_max} users`
  }
  if (plan.user_max != null) return `Up to ${plan.user_max} users`
  return `${plan.user_min}+ users`
}

function isOlderThanStuckThreshold(value: string | null | undefined, now: number) {
  if (!value) return false
  const timestamp = new Date(value).getTime()
  return !Number.isNaN(timestamp) && now - timestamp >= STUCK_PENDING_HOURS * 60 * 60 * 1000
}

export async function listSuperAdminQueueSignals() {
  const client = requireClient()
  const [{ data: workflowRows, error: workflowError }, { data: communicationRows, error: communicationError }] = await Promise.all([
    client
      .from('workflow_event_outbox')
      .select('tenant_id, processing_status, available_at, created_at, locked_at')
      .is('deleted_at', null)
      .in('processing_status', ['pending', 'scheduled', 'processing', 'failed', 'dead_lettered']),
    client
      .from('communication_requests')
      .select('tenant_id, status, scheduled_send_at, created_at, locked_at')
      .is('deleted_at', null)
      .in('status', ['draft', 'ready', 'scheduled', 'processing', 'failed']),
  ])

  if (workflowError) throw new Error(readErrorMessage(workflowError, 'Workflow health could not be loaded.'))
  if (communicationError) throw new Error(readErrorMessage(communicationError, 'Notification health could not be loaded.'))

  const now = Date.now()
  const signals = new Map<string, SuperAdminQueueSignal>()
  const bump = (tenantId: string, field: 'failed_count' | 'stuck_count') => {
    const current = signals.get(tenantId) ?? { tenant_id: tenantId, failed_count: 0, stuck_count: 0 }
    current[field] += 1
    signals.set(tenantId, current)
  }

  for (const row of workflowRows ?? []) {
    if (row.processing_status === 'failed' || row.processing_status === 'dead_lettered') {
      bump(row.tenant_id, 'failed_count')
      continue
    }
    const stuckFrom = row.processing_status === 'processing' ? row.locked_at || row.available_at || row.created_at : row.available_at || row.created_at
    if (isOlderThanStuckThreshold(stuckFrom, now)) bump(row.tenant_id, 'stuck_count')
  }

  for (const row of communicationRows ?? []) {
    if (row.status === 'failed') {
      bump(row.tenant_id, 'failed_count')
      continue
    }
    const stuckFrom = row.status === 'processing'
      ? row.locked_at || row.scheduled_send_at || row.created_at
      : row.scheduled_send_at || row.created_at
    if (isOlderThanStuckThreshold(stuckFrom, now)) bump(row.tenant_id, 'stuck_count')
  }

  return [...signals.values()]
}

export function buildSuperAdminHealthPractices(
  tenants: SuperAdminTenantSummary[],
  queueSignals: SuperAdminQueueSignal[],
): SuperAdminHealthPractice[] {
  const signalsByTenant = new Map(queueSignals.map((signal) => [signal.tenant_id, signal]))
  const practices: SuperAdminHealthPractice[] = []

  for (const tenant of tenants) {
    const issues: SuperAdminHealthIssue[] = []
    const signal = signalsByTenant.get(tenant.tenant_id)
    const failedCount = signal?.failed_count ?? tenant.failed_queue_count
    const stuckCount = signal?.stuck_count ?? 0
    const isLivePractice = tenant.tenant_status === 'active'

    if (failedCount > 0) {
      issues.push({
        id: `${tenant.tenant_id}-failed`,
        tenant_id: tenant.tenant_id,
        practice_name: tenant.practice_name,
        severity: 'danger',
        category: 'Failed sends or jobs',
        summary: `${failedCount} failed send${failedCount === 1 ? '' : 's'} or job${failedCount === 1 ? '' : 's'}`,
        count: failedCount,
      })
    }

    if (tenant.staff_active_count === 0 && tenant.tenant_status !== 'cancelled' && tenant.tenant_status !== 'archived') {
      issues.push({
        id: `${tenant.tenant_id}-staff`,
        tenant_id: tenant.tenant_id,
        practice_name: tenant.practice_name,
        severity: 'danger',
        category: 'Cannot operate',
        summary: 'No active staff can sign in',
        count: 1,
      })
    }

    if (tenant.tenant_status === 'suspended') {
      issues.push({
        id: `${tenant.tenant_id}-suspended`,
        tenant_id: tenant.tenant_id,
        practice_name: tenant.practice_name,
        severity: 'danger',
        category: 'Cannot operate',
        summary: 'Practice is suspended',
        count: 1,
      })
    }

    if (stuckCount > 0) {
      issues.push({
        id: `${tenant.tenant_id}-stuck`,
        tenant_id: tenant.tenant_id,
        practice_name: tenant.practice_name,
        severity: 'warning',
        category: 'Stuck queue',
        summary: `${stuckCount} event${stuckCount === 1 ? '' : 's'} pending for more than ${STUCK_PENDING_HOURS} hours`,
        count: stuckCount,
      })
    }

    if (tenant.trial_ends_at) {
      const trialEnds = new Date(tenant.trial_ends_at)
      if (!Number.isNaN(trialEnds.getTime()) && trialEnds.getTime() < Date.now() && tenant.tenant_status === 'trial') {
        issues.push({
          id: `${tenant.tenant_id}-trial`,
          tenant_id: tenant.tenant_id,
          practice_name: tenant.practice_name,
          severity: 'warning',
          category: 'Expired trial',
          summary: 'Trial end date has passed',
          count: 1,
        })
      }
    }

    if (isLivePractice && !tenant.plan_code) {
      issues.push({
        id: `${tenant.tenant_id}-plan`,
        tenant_id: tenant.tenant_id,
        practice_name: tenant.practice_name,
        severity: 'warning',
        category: 'No plan',
        summary: 'Live practice has no plan assigned',
        count: 1,
      })
    }

    if (isLivePractice && (!tenant.has_billing_settings || !tenant.has_price_list)) {
      const missing = [
        !tenant.has_price_list ? 'services' : null,
        !tenant.has_billing_settings ? 'billing settings' : null,
      ].filter(Boolean)
      issues.push({
        id: `${tenant.tenant_id}-setup`,
        tenant_id: tenant.tenant_id,
        practice_name: tenant.practice_name,
        severity: 'warning',
        category: 'Blocked setup',
        summary: `Live practice is missing ${missing.join(' and ')}`,
        count: missing.length,
      })
    }

    if (issues.length === 0) continue

    practices.push({
      tenant_id: tenant.tenant_id,
      practice_name: tenant.practice_name,
      severity: issues.some((issue) => issue.severity === 'danger') ? 'danger' : 'warning',
      issues,
    })
  }

  return practices.sort((left, right) => {
    if (left.severity !== right.severity) return left.severity === 'danger' ? -1 : 1
    return left.practice_name.localeCompare(right.practice_name)
  })
}

export async function updateSuperAdminTenantStatus(tenantId: string, tenantStatus: string, planCode?: string) {
  const client = requireClient()
  const { data, error } = await client.rpc('super_admin_update_tenant_status', {
    p_tenant_id: tenantId,
    p_tenant_status: tenantStatus,
    p_plan_code: planCode || undefined,
  })
  if (error) throw new Error(readErrorMessage(error, 'Practice status could not be updated.'))
  return data
}

export async function updateSuperAdminUserMembership(tenantUserId: string, updates: { role?: string; is_active?: boolean }) {
  const client = requireClient()
  const { data, error } = await client.rpc('super_admin_update_user_membership', {
    p_tenant_user_id: tenantUserId,
    p_role: updates.role,
    p_is_active: updates.is_active,
  })
  if (error) throw new Error(readErrorMessage(error, 'Staff access could not be updated.'))
  return data
}

export async function inviteSuperAdminUser(input: {
  tenant_id: string
  email: string
  full_name: string
  role: string
}) {
  const client = requireClient()
  const { data, error } = await client.functions.invoke('super-admin-users', {
    body: { action: 'invite', ...input },
  })
  if (error) throw new Error(await readFunctionInvokeError(error, 'The staff invitation could not be sent.'))
  if (data?.error) throw new Error(data.message || 'The staff invitation could not be sent.')
  return data as { message?: string; email_sent?: boolean; invite_status?: string }
}

export async function sendSuperAdminPasswordReset(input: {
  tenant_id: string
  profile_id: string
  email?: string | null
}) {
  const client = requireClient()
  const { data, error } = await client.functions.invoke('super-admin-users', {
    body: { action: 'password_reset', ...input },
  })
  if (error) throw new Error(await readFunctionInvokeError(error, 'The password reset email could not be sent.'))
  if (data?.error) throw new Error(data.message || 'The password reset email could not be sent.')
  return data as { message?: string; email_sent?: boolean }
}

export function setupReadyCount(tenant: Pick<SuperAdminTenantSummary, 'has_practice_email' | 'has_price_list' | 'has_billing_settings'>) {
  return [tenant.has_practice_email, tenant.has_price_list, tenant.has_billing_settings].filter(Boolean).length
}

export function formatStaffName(member: Pick<SuperAdminStaffMember, 'full_name' | 'email'>) {
  return member.full_name || member.email || 'Staff member'
}

export function formatAuditAction(action: string) {
  return action.replaceAll('_', ' ')
}

export function formatWhen(value: string | null | undefined) {
  if (!value) return 'Not yet'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('en-ZA', { dateStyle: 'medium', timeStyle: 'short' })
}
