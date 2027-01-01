import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types.ts'

export type PatientHistoryInsert = Database['public']['Tables']['patient_history_events']['Insert']

export function formatHistoryActorName(profile: {
  first_name?: string | null
  last_name?: string | null
  email?: string | null
} | null | undefined) {
  const fullName = [profile?.first_name, profile?.last_name].filter(Boolean).join(' ').trim()
  return fullName || profile?.email?.trim() || 'Practice staff'
}

export function formatHistoryOccurredAt(iso: string) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function buildInvoiceConfirmedHistoryTitle(invoiceNumber: string, actorName: string) {
  return `Invoice ${invoiceNumber} confirmed by ${actorName}`
}

export function buildInvoiceIssuedHistoryTitle(invoiceNumber: string, actorName: string) {
  return `Invoice ${invoiceNumber} issued by ${actorName}`
}

export function buildProcessNoteHistoryTitle(actorName: string) {
  return `Process note completed by ${actorName}`
}

export function buildPersonalTodoHistoryEvent(input: {
  tenantId: string
  patientId: string | null
  todoId: string
  title: string
  actorName: string
  actorProfileId: string | null
  completedAt: string
}): PatientHistoryInsert | null {
  if (!input.patientId) return null
  const title = input.title.trim()
  if (!title) return null
  return {
    tenant_id: input.tenantId,
    patient_id: input.patientId,
    event_type: 'user_todo_completed',
    event_title: `Task completed: ${title}`,
    event_body: `Completed by ${input.actorName} at ${formatHistoryOccurredAt(input.completedAt)}`,
    source_table: 'user_todos',
    source_id: input.todoId,
    is_patient_visible: false,
    occurred_at: input.completedAt,
    created_by_profile_id: input.actorProfileId,
    metadata: {
      todo_title: title,
      completed_by: input.actorName,
    },
  }
}

export function shouldWritePersonalTodoHistory(todo: { patient_id: string | null; completed_at: string | null }) {
  return Boolean(todo.patient_id && todo.completed_at)
}

export async function recordPatientHistoryEvent(
  supabase: SupabaseClient<Database>,
  event: PatientHistoryInsert,
) {
  if (event.source_table && event.source_id) {
    const existing = await supabase
      .from('patient_history_events')
      .select('id')
      .eq('tenant_id', event.tenant_id)
      .eq('patient_id', event.patient_id)
      .eq('source_table', event.source_table)
      .eq('source_id', event.source_id)
      .eq('event_type', event.event_type)
      .is('deleted_at', null)
      .limit(1)
      .maybeSingle()
    if (existing.error) throw existing.error
    if (existing.data) return existing.data
  }

  const result = await supabase.from('patient_history_events').insert(event).select('id').single()
  if (result.error) throw result.error
  return result.data
}

export async function voidPersonalTodoHistoryEvent(
  supabase: SupabaseClient<Database>,
  tenantId: string,
  todoId: string,
) {
  const rpcResult = await supabase.rpc('void_user_todo_patient_history', { target_todo_id: todoId })
  if (!rpcResult.error) return

  const fallback = await supabase
    .from('patient_history_events')
    .update({ deleted_at: new Date().toISOString() })
    .eq('tenant_id', tenantId)
    .eq('source_table', 'user_todos')
    .eq('source_id', todoId)
    .eq('event_type', 'user_todo_completed')
    .is('deleted_at', null)
  if (fallback.error) throw fallback.error
}
