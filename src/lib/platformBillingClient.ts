import type { SupabaseClient } from '@supabase/supabase-js'
import { supabase } from './supabase'
import {
  readPlatformBillingSettings,
  type PlatformBillingSettings,
  type PlatformInvoice,
  type PracticePlanCost,
} from './platformBilling'

function requireClient() {
  if (!supabase) {
    throw new Error('Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to load AlliDesk billing.')
  }
  return supabase as unknown as SupabaseClient
}

function readErrorMessage(error: { message?: string } | null, fallback: string) {
  return error?.message || fallback
}

export async function getSuperAdminPlatformBilling() {
  const client = requireClient()
  const { data, error } = await client.rpc('super_admin_get_platform_billing')
  if (error) throw new Error(readErrorMessage(error, 'AlliDesk billing settings could not be loaded.'))
  return readPlatformBillingSettings(data)
}

export async function saveSuperAdminPlatformBilling(settings: PlatformBillingSettings) {
  const client = requireClient()
  const { data, error } = await client.rpc('super_admin_save_platform_billing', { p_settings: settings })
  if (error) throw new Error(readErrorMessage(error, 'AlliDesk billing settings could not be saved.'))
  return readPlatformBillingSettings(data)
}

export async function getSuperAdminPracticePlanCost(tenantId: string) {
  const client = requireClient()
  const { data, error } = await client.rpc('super_admin_practice_plan_cost', { p_tenant_id: tenantId })
  if (error) throw new Error(readErrorMessage(error, 'The practice plan cost could not be loaded.'))
  return data as PracticePlanCost
}

export async function generateSuperAdminPlatformInvoices(year: number, month: number) {
  const client = requireClient()
  const { data, error } = await client.rpc('super_admin_generate_platform_invoices', {
    p_usage_year: year,
    p_usage_month: month,
  })
  if (error) throw new Error(readErrorMessage(error, 'The month’s invoices could not be generated.'))
  return data as { created_count: number; skipped_free: number; skipped_existing: number; usage_month_label: string; invoice_date: string }
}

export async function listSuperAdminPlatformInvoices() {
  const client = requireClient()
  const { data, error } = await client.rpc('super_admin_list_platform_invoices')
  if (error) throw new Error(readErrorMessage(error, 'AlliDesk invoices could not be loaded.'))
  return (Array.isArray(data) ? data : []) as PlatformInvoice[]
}

export async function sendSuperAdminPlatformInvoices(invoiceIds: string[]) {
  const client = requireClient()
  const { data, error } = await client.rpc('super_admin_send_platform_invoices', { p_invoice_ids: invoiceIds })
  if (error) throw new Error(readErrorMessage(error, 'The invoices could not be sent.'))
  return data as { sent_count: number; skipped_count: number }
}

export async function markSuperAdminPlatformInvoicePaid(invoiceId: string) {
  const client = requireClient()
  const { data, error } = await client.rpc('super_admin_mark_platform_invoice_paid', {
    p_invoice_id: invoiceId,
    p_paid_method: 'eft',
  })
  if (error) throw new Error(readErrorMessage(error, 'The invoice could not be marked paid.'))
  return data as PlatformInvoice
}

export async function getPracticeAdminPlatformBilling(tenantId: string) {
  const client = requireClient()
  const { data, error } = await client.rpc('practice_admin_platform_billing', { p_tenant_id: tenantId })
  if (error) throw new Error(readErrorMessage(error, 'Your AlliDesk plan could not be loaded.'))
  return data as PracticePlanCost & {
    paystack_enabled: boolean
    payment_terms_days: number
    bank_account_holder: string
    bank_name: string
    bank_account_number: string
    bank_branch_code: string
    bank_account_type: string
    invoices: PlatformInvoice[]
  }
}
