import type { Database } from './database.types'
import {
  aggregatePracticeReport,
  parsePracticeReport,
  type PracticeReport,
  type ReportBooking,
  type ReportDateRange,
  type ReportInvoice,
  type ReportInvoiceLine,
  type ReportLookups,
  type ReportPayment,
} from './practiceReport'
import { supabase } from './supabase'

type InvoiceRow = Pick<
  Database['public']['Tables']['invoices']['Row'],
  | 'id'
  | 'invoice_status'
  | 'payment_status'
  | 'total_amount'
  | 'balance_due'
  | 'due_date'
  | 'invoice_date'
  | 'issued_at'
  | 'therapist_profile_id'
  | 'practice_location_id'
  | 'currency_code'
>
type InvoiceLineRow = Pick<Database['public']['Tables']['invoice_lines']['Row'], 'invoice_id' | 'procedure_name' | 'quantity' | 'line_total'>
type PaymentRow = Pick<
  Database['public']['Tables']['payments']['Row'],
  'amount' | 'payment_date' | 'payment_method' | 'payment_status' | 'therapist_profile_id' | 'practice_location_id'
>
type BookingRow = Pick<
  Database['public']['Tables']['bookings']['Row'],
  'patient_id' | 'therapist_profile_id' | 'practice_location_id' | 'booking_status' | 'start_at' | 'duration_minutes'
>

function isMissingRpc(error: { message?: string; code?: string } | null) {
  const message = error?.message?.toLowerCase() ?? ''
  return error?.code === 'PGRST202' || message.includes('get_practice_report') || message.includes('could not find the function')
}

export async function loadPracticeReportLookups(tenantId: string): Promise<ReportLookups> {
  if (!supabase) return { therapists: [], locations: [] }

  const [therapistsResult, locationsResult] = await Promise.all([
    supabase
      .from('therapist_profiles')
      .select('id, display_name')
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .order('display_name'),
    supabase
      .from('practice_locations')
      .select('id, location_name')
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .order('location_name'),
  ])

  if (therapistsResult.error) throw therapistsResult.error
  if (locationsResult.error) throw locationsResult.error

  return {
    therapists: therapistsResult.data ?? [],
    locations: locationsResult.data ?? [],
  }
}

async function loadPracticeReportFallback(
  tenantId: string,
  range: ReportDateRange,
  timeZone: string,
  therapistId?: string,
  locationId?: string,
): Promise<PracticeReport> {
  if (!supabase) throw new Error('Supabase is not configured for this workspace yet.')

  const lookbackStart = range.prevStart

  const [invoicesResult, paymentsResult, bookingsResult, lookups] = await Promise.all([
    supabase
      .from('invoices')
      .select('id, invoice_status, payment_status, total_amount, balance_due, due_date, invoice_date, issued_at, therapist_profile_id, practice_location_id, currency_code')
      .eq('tenant_id', tenantId)
      .is('deleted_at', null),
    supabase
      .from('payments')
      .select('amount, payment_date, payment_method, payment_status, therapist_profile_id, practice_location_id')
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .gte('payment_date', lookbackStart)
      .lte('payment_date', range.end),
    supabase
      .from('bookings')
      .select('patient_id, therapist_profile_id, practice_location_id, booking_status, start_at, duration_minutes')
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .not('start_at', 'is', null),
    loadPracticeReportLookups(tenantId),
  ])

  if (invoicesResult.error) throw invoicesResult.error
  if (paymentsResult.error) throw paymentsResult.error
  if (bookingsResult.error) throw bookingsResult.error

  const invoices = (invoicesResult.data ?? []) as InvoiceRow[]
  const invoiceIds = invoices.map((invoice) => invoice.id)
  let invoiceLines: ReportInvoiceLine[] = []

  if (invoiceIds.length) {
    const linesResult = await supabase
      .from('invoice_lines')
      .select('invoice_id, procedure_name, quantity, line_total')
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .in('invoice_id', invoiceIds)
    if (linesResult.error) throw linesResult.error
    invoiceLines = (linesResult.data ?? []) as InvoiceLineRow[]
  }

  return aggregatePracticeReport({
    invoices: invoices as ReportInvoice[],
    invoiceLines,
    payments: (paymentsResult.data ?? []) as ReportPayment[],
    bookings: (bookingsResult.data ?? []) as ReportBooking[],
    lookups,
    range,
    timeZone,
    therapistId,
    locationId,
  })
}

export async function loadPracticeReport(options: {
  tenantId: string
  range: ReportDateRange
  timeZone: string
  therapistId?: string
  locationId?: string
}): Promise<PracticeReport> {
  if (!supabase) throw new Error('Supabase is not configured for this workspace yet.')

  const rpcResult = await supabase.rpc('get_practice_report', {
    p_tenant_id: options.tenantId,
    p_start: options.range.start,
    p_end: options.range.end,
    p_prev_start: options.range.prevStart,
    p_prev_end: options.range.prevEnd,
    p_therapist_profile_id: options.therapistId || undefined,
    p_practice_location_id: options.locationId || undefined,
    p_time_zone: options.timeZone,
  })

  if (!rpcResult.error) {
    return parsePracticeReport(rpcResult.data, options.timeZone)
  }

  if (!isMissingRpc(rpcResult.error)) {
    throw rpcResult.error
  }

  return loadPracticeReportFallback(
    options.tenantId,
    options.range,
    options.timeZone,
    options.therapistId,
    options.locationId,
  )
}
