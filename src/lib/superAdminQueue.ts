export const STUCK_PENDING_HOURS = 24

export const PENDING_QUEUE_EXPLANATION = 'Emails, reminders and background jobs still waiting to run'

export const CONSUMED_WORKFLOW_EVENT_TYPES = [
  'booking_confirmed',
  'booking_cancelled',
  'booking_rescheduled',
  'invoice_issued',
  'statement_available',
  'practice_onboarding_invited',
  'practice_staff_invited',
  'practice_login_ready',
  'feedback_communication',
  'support_ticket_created',
  'support_ticket_replied',
  'support_ticket_resolved',
  'platform_invoice_sent',
] as const

export const PENDING_COMMUNICATION_STATUSES = ['ready', 'scheduled', 'processing'] as const

export type SuperAdminQueueSignal = {
  tenant_id: string
  failed_count: number
  stuck_count: number
}

export type WorkflowQueueSignalRow = {
  tenant_id: string
  event_type: string
  idempotency_key: string
  processing_status: string
  available_at: string | null
  created_at: string | null
  locked_at: string | null
}

export type CommunicationQueueSignalRow = {
  tenant_id: string
  status: string
  scheduled_send_at: string | null
  created_at: string | null
  locked_at: string | null
}

export function workflowOutboxEventHasConsumer(eventType: string, idempotencyKey: string | null | undefined) {
  return Boolean(idempotencyKey?.startsWith('email-v1:'))
    && (CONSUMED_WORKFLOW_EVENT_TYPES as readonly string[]).includes(eventType)
}

export function isPendingCommunicationStatus(status: string) {
  return (PENDING_COMMUNICATION_STATUSES as readonly string[]).includes(status)
}

function isOlderThanStuckThreshold(value: string | null | undefined, now: number) {
  if (!value) return false
  const timestamp = new Date(value).getTime()
  return !Number.isNaN(timestamp) && now - timestamp >= STUCK_PENDING_HOURS * 60 * 60 * 1000
}

export function collectSuperAdminQueueSignals(
  workflowRows: WorkflowQueueSignalRow[],
  communicationRows: CommunicationQueueSignalRow[],
  now = Date.now(),
) {
  const signals = new Map<string, SuperAdminQueueSignal>()
  const bump = (tenantId: string, field: 'failed_count' | 'stuck_count') => {
    const current = signals.get(tenantId) ?? { tenant_id: tenantId, failed_count: 0, stuck_count: 0 }
    current[field] += 1
    signals.set(tenantId, current)
  }

  for (const row of workflowRows) {
    if (row.processing_status === 'failed' || row.processing_status === 'dead_lettered') {
      bump(row.tenant_id, 'failed_count')
      continue
    }
    if (!workflowOutboxEventHasConsumer(row.event_type, row.idempotency_key)) continue
    if (!['pending', 'scheduled', 'processing'].includes(row.processing_status)) continue
    const stuckFrom = row.processing_status === 'processing' ? row.locked_at || row.available_at || row.created_at : row.available_at || row.created_at
    if (isOlderThanStuckThreshold(stuckFrom, now)) bump(row.tenant_id, 'stuck_count')
  }

  for (const row of communicationRows) {
    if (row.status === 'failed') {
      bump(row.tenant_id, 'failed_count')
      continue
    }
    if (!isPendingCommunicationStatus(row.status)) continue
    const stuckFrom = row.status === 'processing'
      ? row.locked_at || row.scheduled_send_at || row.created_at
      : row.scheduled_send_at || row.created_at
    if (isOlderThanStuckThreshold(stuckFrom, now)) bump(row.tenant_id, 'stuck_count')
  }

  return [...signals.values()]
}
