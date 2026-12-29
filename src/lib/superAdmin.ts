import { supabase } from './supabase'
import type { Json } from './database.types'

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
  const client = requireClient()
  const { data, error } = await client.rpc('super_admin_create_tenant', {
    p_practice_name: input.practice_name,
    p_trading_name: input.trading_name || undefined,
    p_primary_contact_name: input.primary_contact_name || undefined,
    p_primary_contact_email: input.primary_contact_email || undefined,
    p_primary_contact_phone: input.primary_contact_phone || undefined,
    p_plan_code: input.plan_code || 'starter',
    p_tenant_status: input.tenant_status || 'trial',
    p_time_zone: 'Africa/Johannesburg',
    p_country: 'South Africa',
  })
  if (error) throw new Error(readErrorMessage(error, 'The practice could not be created.'))
  return data as string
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
  if (error) throw new Error(error.message || 'The staff invitation could not be sent.')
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
  if (error) throw new Error(error.message || 'The password reset email could not be sent.')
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
