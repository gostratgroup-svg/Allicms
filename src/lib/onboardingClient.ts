import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { supabase } from './supabase'

export function onboardingClient(): SupabaseClient | null {
  if (!supabase) return null
  return supabase as unknown as SupabaseClient
}

export function publicOnboardingClient(): SupabaseClient | null {
  const url = import.meta.env.VITE_SUPABASE_URL?.trim()
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim()
  if (!url || !key) return null
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
}

export function appOrigin() {
  if (typeof window === 'undefined') return 'https://app.allidesk.co.za'
  return window.location.origin
}

export type OnboardingInvite = {
  ok: boolean
  reason?: string
  practice_name?: string
  trading_name?: string | null
  contact_name?: string | null
  contact_email?: string
  contact_phone?: string | null
}

export type SetupChecklist = {
  required: boolean
  tenant_id?: string
  branding_saved?: boolean
  banking_saved?: boolean
  vat_saved?: boolean
  prices_ready?: boolean
  therapist_done?: boolean
  staff_done?: boolean
  musts_done?: boolean
}

export function onboardingStatusLabel(status: string | null | undefined) {
  if (status === 'invited') return 'Invited'
  if (status === 'details_done') return 'Details done'
  if (status === 'setup_done') return 'Setup done'
  return 'Setup done'
}
