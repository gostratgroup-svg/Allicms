import assert from 'node:assert/strict'
import test from 'node:test'
import {
  collectSuperAdminQueueSignals,
  isPendingCommunicationStatus,
  PENDING_QUEUE_EXPLANATION,
  workflowOutboxEventHasConsumer,
} from './superAdminQueue.ts'

const now = Date.parse('2027-01-01T18:00:00.000Z')
const recent = '2027-01-01T12:00:00.000Z'
const stale = '2026-12-30T12:00:00.000Z'

test('pending queue explanation names waiting emails, reminders and jobs', () => {
  assert.equal(PENDING_QUEUE_EXPLANATION, 'Emails, reminders and background jobs still waiting to run')
})

test('only email-v1 notification events have an outbox consumer', () => {
  assert.equal(workflowOutboxEventHasConsumer('booking_confirmed', 'email-v1:booking_confirmed:abc'), true)
  assert.equal(workflowOutboxEventHasConsumer('invoice_issued', 'email-v1:invoice_issued:abc'), true)
  assert.equal(workflowOutboxEventHasConsumer('feedback_communication', 'email-v1:feedback_communication:abc'), true)
  assert.equal(workflowOutboxEventHasConsumer('practice_login_ready', 'email-v1:practice_login_ready:abc'), true)
  assert.equal(workflowOutboxEventHasConsumer('platform_invoice_sent', 'email-v1:platform_invoice_sent:abc'), true)
  assert.equal(workflowOutboxEventHasConsumer('support_ticket_created', 'email-v1:support_ticket_created:abc'), true)
  assert.equal(workflowOutboxEventHasConsumer('booking_created', 'booking:booking_created:abc'), false)
  assert.equal(workflowOutboxEventHasConsumer('session_completed', 'session:session_completed:abc'), false)
  assert.equal(workflowOutboxEventHasConsumer('booking_confirmed', 'booking:booking_confirmed:abc'), false)
  assert.equal(workflowOutboxEventHasConsumer('draft_invoice_created', 'invoice:draft_invoice_created:abc'), false)
})

test('draft communication rows are not treated as queued work', () => {
  assert.equal(isPendingCommunicationStatus('draft'), false)
  assert.equal(isPendingCommunicationStatus('ready'), true)
  assert.equal(isPendingCommunicationStatus('scheduled'), true)
  assert.equal(isPendingCommunicationStatus('processing'), true)
  assert.equal(isPendingCommunicationStatus('sent'), false)
})

test('stuck signals ignore consumer-less audit events and draft emails', () => {
  const signals = collectSuperAdminQueueSignals(
    [
      {
        tenant_id: 'tenant-a',
        event_type: 'session_completed',
        idempotency_key: 'session:session_completed:1',
        processing_status: 'pending',
        available_at: stale,
        created_at: stale,
        locked_at: null,
      },
      {
        tenant_id: 'tenant-a',
        event_type: 'booking_confirmed',
        idempotency_key: 'email-v1:booking_confirmed:1',
        processing_status: 'pending',
        available_at: stale,
        created_at: stale,
        locked_at: null,
      },
      {
        tenant_id: 'tenant-a',
        event_type: 'invoice_issued',
        idempotency_key: 'email-v1:invoice_issued:1',
        processing_status: 'failed',
        available_at: recent,
        created_at: recent,
        locked_at: null,
      },
    ],
    [
      {
        tenant_id: 'tenant-a',
        status: 'draft',
        scheduled_send_at: stale,
        created_at: stale,
        locked_at: null,
      },
      {
        tenant_id: 'tenant-a',
        status: 'ready',
        scheduled_send_at: stale,
        created_at: stale,
        locked_at: null,
      },
    ],
    now,
  )

  assert.deepEqual(signals, [{ tenant_id: 'tenant-a', failed_count: 1, stuck_count: 2 }])
})
