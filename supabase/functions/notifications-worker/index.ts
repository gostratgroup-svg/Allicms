import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.110.0'
import { buildFinancialPdfBytes } from '../../../src/lib/financePdf.ts'
import { buildInvoicePdfDefinition, invoiceDisplayName, safePdfFilename, type InvoicePdfIssuer, type InvoicePdfLine, type InvoicePdfParty } from '../../../src/lib/invoicePdf.ts'
import { buildPlatformInvoicePdfDefinition, platformInvoiceFilename, type PlatformInvoice } from '../../../src/lib/platformBilling.ts'
import { resolveInvoiceRecipient, resolveNotificationRecipient, type BookingContactEmail } from '../../../src/lib/notifications/bookingContact.ts'
import { readBookingNotificationRecipients } from '../../../src/lib/bookingNotificationContacts.ts'
import { fromHeader, renderBrandedEmail } from '../../../src/lib/notifications/emailLayout.ts'
import {
  PRACTICE_EMAIL_LOGO_CID,
  downloadPracticeEmailLogo,
  loadPracticeEmailBranding,
  scaleLogoForEmail,
  type PracticeEmailLogoFile,
} from '../../../src/lib/notifications/practiceEmailBranding.ts'
import {
  EMAIL_TEMPLATE_DEFAULTS,
  INTAKE_PROMPT,
  displayPersonName,
  eventStartEpoch,
  formatAmount,
  formatAppointmentMode,
  formatAppointmentWhen,
  formatDueDate,
  nextPaymentDueJobKey,
  noticeForKind,
  patientLinkUrl,
  patientNeedsOnboarding,
  isPracticeFacingKind,
  isSupportTicketKind,
  templateKeyForKind,
  type EmailKind,
} from '../../../src/lib/notifications/templates.ts'

const NOTIFICATION_EVENT_TYPES = [
  'booking_confirmed',
  'booking_rescheduled',
  'booking_cancelled',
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

const NOTIFICATION_JOB_TYPES = [
  'appointment_reminder',
  'payment_due',
  'invoice_available',
  'statement_available',
  'practice_onboarding_reminder',
] as const

type OutboxEvent = {
  id: string
  tenant_id: string
  event_type: string
  idempotency_key: string
  booking_id: string | null
  invoice_id: string | null
  patient_id: string | null
  source_record_id: string | null
  attempt_count: number
  payload?: Record<string, unknown> | null
}

type ScheduledJob = {
  id: string
  tenant_id: string
  job_type: string
  idempotency_key: string
  target_entity_type: string | null
  target_entity_id: string | null
  scheduled_for: string
  timezone: string
  attempt_count: number
}

type CommunicationRequest = {
  id: string
  tenant_id: string
  template_key: string | null
  approved_merge_fields: Record<string, unknown>
  recipient_email: string | null
  subject: string | null
  attempt_count: number
  max_attempts: number
  related_booking_id: string | null
  related_invoice_id: string | null
}

type WorkerSummary = {
  dry_run: boolean
  events_claimed: number
  jobs_claimed: number
  requests_claimed: number
  sent: number
  dry_run_marked: number
  failed: number
  blocked: number
  skipped: number
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') {
    return json({ error: 'method_not_allowed' }, 405)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  if (!supabaseUrl || !serviceRoleKey) {
    return json({ error: 'worker_not_configured' }, 503)
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const secrets = await loadWorkerSecrets(supabase)
  if (!secrets.workerSecret || !authorized(request, secrets.workerSecret)) {
    return json({ error: 'unauthorized' }, 401)
  }

  const workerId = `notifications-worker:${crypto.randomUUID()}`
  const dryRun = !secrets.resendApiKey
  const summary: WorkerSummary = {
    dry_run: dryRun,
    events_claimed: 0,
    jobs_claimed: 0,
    requests_claimed: 0,
    sent: 0,
    dry_run_marked: 0,
    failed: 0,
    blocked: 0,
    skipped: 0,
  }

  try {
    const maintenance = await supabase.rpc('maintain_overdue_invoice_collections')
    if (maintenance.error) throw new Error(maintenance.error.message)

    const events = await claimRows<OutboxEvent>(supabase, 'claim_notification_outbox_events', workerId)
    summary.events_claimed = events.length
    for (const event of events) {
      if (!NOTIFICATION_EVENT_TYPES.includes(event.event_type as (typeof NOTIFICATION_EVENT_TYPES)[number])) {
        await completeOutbox(supabase, event.id, workerId)
        summary.skipped += 1
        continue
      }
      try {
        const outcome = await prepareEvent(supabase, event)
        await completeOutbox(supabase, event.id, workerId)
        countOutcome(summary, outcome)
      } catch (error) {
        summary.failed += 1
        await failOutbox(supabase, event.id, workerId, error)
      }
    }

    const jobs = await claimRows<ScheduledJob>(supabase, 'claim_notification_scheduled_jobs', workerId)
    summary.jobs_claimed = jobs.length
    for (const job of jobs) {
      if (!NOTIFICATION_JOB_TYPES.includes(job.job_type as (typeof NOTIFICATION_JOB_TYPES)[number])) {
        await finishJob(supabase, job.id, workerId, 'cancelled', 'unsupported_job')
        summary.skipped += 1
        continue
      }
      try {
        const outcome = await prepareJob(supabase, job)
        countOutcome(summary, outcome)
      } catch (error) {
        summary.failed += 1
        await finishJob(supabase, job.id, workerId, job.attempt_count >= 5 ? 'dead_lettered' : 'failed', safeError(error))
      }
    }

    const requests = await claimRows<CommunicationRequest>(supabase, 'claim_email_communication_requests', workerId)
    summary.requests_claimed = requests.length
    for (const communicationRequest of requests) {
      try {
        const delivered = await deliverRequest(supabase, communicationRequest, dryRun, secrets.resendApiKey)
        if (delivered === 'sent') summary.sent += 1
        if (delivered === 'dry_run') summary.dry_run_marked += 1
        if (delivered === 'skipped') summary.skipped += 1
      } catch (error) {
        summary.failed += 1
        await failRequest(supabase, communicationRequest, safeError(error))
      }
    }
  } catch (error) {
    console.error(JSON.stringify({ worker: 'notifications', error: safeError(error) }))
    return json({ error: 'worker_failed' }, 500)
  }

  console.log(JSON.stringify({ worker: 'notifications', summary }))
  return json(summary, 200)
})

function authorized(request: Request, secret: string) {
  const header = request.headers.get('Authorization') ?? ''
  const token = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : ''
  return secretsMatch(token, secret)
}

function secretsMatch(left: string, right: string) {
  const encoder = new TextEncoder()
  const leftBytes = encoder.encode(left)
  const rightBytes = encoder.encode(right)
  const length = Math.max(leftBytes.length, rightBytes.length)
  let diff = leftBytes.length === rightBytes.length ? 0 : 1
  for (let index = 0; index < length; index += 1) {
    diff |= (leftBytes[index] ?? 0) ^ (rightBytes[index] ?? 0)
  }
  return diff === 0
}

async function loadWorkerSecrets(supabase: SupabaseClient) {
  const envResend = (Deno.env.get('RESEND_API_KEY') ?? '').trim()
  const envWorkerSecret = (Deno.env.get('NOTIFICATIONS_WORKER_SECRET') ?? '').trim()
  if (envResend && envWorkerSecret) {
    return { resendApiKey: envResend, workerSecret: envWorkerSecret }
  }

  const vault = await supabase.rpc('get_notifications_worker_secrets')
  const row = Array.isArray(vault.data) ? vault.data[0] : vault.data
  const vaultResend = typeof row?.resend_api_key === 'string' ? row.resend_api_key.trim() : ''
  const vaultWorkerSecret = typeof row?.worker_secret === 'string' ? row.worker_secret.trim() : ''
  return {
    resendApiKey: envResend || vaultResend,
    workerSecret: envWorkerSecret || vaultWorkerSecret,
  }
}

async function claimRows<T>(supabase: SupabaseClient, fn: string, workerId: string) {
  const { data, error } = await supabase.rpc(fn, { worker_id_input: workerId, batch_size: 25 })
  if (error) throw new Error(error.message)
  return (data ?? []) as T[]
}

async function prepareEvent(supabase: SupabaseClient, event: OutboxEvent): Promise<'queued' | 'blocked' | 'skipped'> {
  if (event.event_type === 'practice_onboarding_invited' || event.event_type === 'practice_staff_invited' || event.event_type === 'practice_login_ready') {
    const kind = event.event_type === 'practice_staff_invited'
      ? 'practice_staff_invite'
      : event.event_type === 'practice_login_ready'
        ? 'practice_login_ready'
        : 'practice_onboarding_invite'
    return preparePracticeEmail(supabase, event.tenant_id, kind, event.idempotency_key, event.payload ?? {})
  }
  if (event.event_type === 'invoice_issued') return prepareInvoice(supabase, event.tenant_id, event.invoice_id, 'invoice_available', event.idempotency_key)
  if (event.event_type === 'statement_available') return prepareStatement(supabase, event)
  if (event.event_type === 'feedback_communication') return prepareFeedbackCommunication(supabase, event)
  if (event.event_type === 'platform_invoice_sent') return preparePlatformInvoiceEmail(supabase, event)
  if (
    event.event_type === 'support_ticket_created'
    || event.event_type === 'support_ticket_replied'
    || event.event_type === 'support_ticket_resolved'
  ) {
    return prepareSupportTicketEmail(supabase, event)
  }
  if (!event.booking_id) return 'skipped'
  return prepareBooking(supabase, {
    tenantId: event.tenant_id,
    bookingId: event.booking_id,
    kind: event.event_type as EmailKind,
    idempotencyKey: event.idempotency_key,
  })
}

async function prepareJob(supabase: SupabaseClient, job: ScheduledJob): Promise<'queued' | 'blocked' | 'skipped'> {
  if (job.job_type === 'appointment_reminder') {
    if (job.target_entity_type !== 'booking' || !job.target_entity_id) {
      await finishJob(supabase, job.id, '', 'cancelled', 'missing_booking')
      return 'skipped'
    }
    const outcome = await prepareBooking(supabase, {
      tenantId: job.tenant_id,
      bookingId: job.target_entity_id,
      kind: 'appointment_reminder',
      idempotencyKey: job.idempotency_key,
    })
    await finishJob(supabase, job.id, '', 'completed', null)
    return outcome
  }

  if (job.job_type === 'payment_due') {
    return preparePaymentDue(supabase, job)
  }

  if (job.job_type === 'invoice_available' && job.target_entity_id) {
    const outcome = await prepareInvoice(supabase, job.tenant_id, job.target_entity_id, 'invoice_available', job.idempotency_key)
    await finishJob(supabase, job.id, '', 'completed', null)
    return outcome
  }

  if (job.job_type === 'practice_onboarding_reminder') {
    return prepareOnboardingReminder(supabase, job)
  }

  if (job.job_type === 'statement_available') {
    await finishJob(supabase, job.id, '', 'completed', null)
    return 'skipped'
  }

  await finishJob(supabase, job.id, '', 'cancelled', 'unsupported_job')
  return 'skipped'
}

function payloadText(payload: Record<string, unknown>, key: string) {
  const value = payload[key]
  return typeof value === 'string' ? value : ''
}

async function prepareSupportTicketEmail(
  supabase: SupabaseClient,
  event: OutboxEvent,
): Promise<'queued' | 'blocked' | 'skipped'> {
  const payload = event.payload ?? {}
  const kind = event.event_type as EmailKind
  const recipientEmail = payloadText(payload, 'recipient_email').trim().toLowerCase()
  const practiceName = payloadText(payload, 'practice_name') || 'A practice'
  const rendered = renderBrandedEmail({
    kind,
    practiceName,
    merge: {
      contact_name: payloadText(payload, 'recipient_name') || 'there',
      practice_name: practiceName,
      ticket_number: payloadText(payload, 'ticket_number'),
      topic_label: payloadText(payload, 'topic_label'),
      kind_label: payloadText(payload, 'kind_label'),
      urgency_label: payloadText(payload, 'urgency_label'),
      staff_name: payloadText(payload, 'staff_name') || 'A staff member',
      help_url: payloadText(payload, 'help_url'),
    },
  })

  const missingRecipient = !recipientEmail.includes('@')
  const status = missingRecipient ? 'cancelled' : 'ready'
  const { error } = await supabase.from('communication_requests').insert({
    tenant_id: event.tenant_id,
    recipient_type: event.event_type === 'support_ticket_created' ? 'tenant_admin' : 'practice_user',
    recipient_email: missingRecipient ? null : recipientEmail,
    channel: 'email',
    template_key: templateKeyForKind(kind),
    template_version: 'email-v1',
    approved_merge_fields: { ...rendered.merge, email_kind: kind, reply_to: '' },
    subject: rendered.subject,
    status,
    delivery_status: status === 'ready' ? 'pending' : null,
    last_error: missingRecipient ? 'missing_recipient_email' : null,
    error_summary: missingRecipient ? 'missing_recipient_email' : null,
    idempotency_key: `request:${kind}:${event.idempotency_key}`,
  })
  if (error && error.code !== '23505') throw new Error(error.message)
  return missingRecipient ? 'skipped' : 'queued'
}

async function preparePracticeEmail(
  supabase: SupabaseClient,
  tenantId: string,
  kind: EmailKind,
  idempotencyKey: string,
  payload: Record<string, unknown>,
): Promise<'queued' | 'blocked' | 'skipped'> {
  const recipientEmail = payloadText(payload, 'recipient_email').trim().toLowerCase()
  const practiceName = payloadText(payload, 'practice_name') || 'Your practice'
  const rendered = renderBrandedEmail({
    kind,
    practiceName,
    merge: {
      contact_name: payloadText(payload, 'contact_name') || 'there',
      practice_name: practiceName,
      onboarding_url: payloadText(payload, 'onboarding_url'),
      login_url: payloadText(payload, 'login_url'),
      staff_role: payloadText(payload, 'staff_role'),
    },
  })

  const missingRecipient = !recipientEmail.includes('@')
  const status = missingRecipient ? 'cancelled' : 'ready'
  const { error } = await supabase.from('communication_requests').insert({
    tenant_id: tenantId,
    recipient_type: 'tenant_admin',
    recipient_email: missingRecipient ? null : recipientEmail,
    channel: 'email',
    template_key: templateKeyForKind(kind),
    template_version: 'email-v1',
    approved_merge_fields: { ...rendered.merge, email_kind: kind, reply_to: '' },
    subject: rendered.subject,
    status,
    delivery_status: status === 'ready' ? 'pending' : null,
    last_error: missingRecipient ? 'missing_recipient_email' : null,
    error_summary: missingRecipient ? 'missing_recipient_email' : null,
    idempotency_key: `request:${kind}:${idempotencyKey}`,
  })
  if (error && error.code !== '23505') throw new Error(error.message)
  return missingRecipient ? 'skipped' : 'queued'
}

async function preparePlatformInvoiceEmail(
  supabase: SupabaseClient,
  event: OutboxEvent,
): Promise<'queued' | 'blocked' | 'skipped'> {
  const invoiceId = typeof event.payload?.platform_invoice_id === 'string'
    ? event.payload.platform_invoice_id
    : event.source_record_id
  if (!invoiceId) return 'skipped'

  const invoiceResult = await supabase
    .from('platform_invoices')
    .select('id, tenant_id, invoice_number, total_amount, due_date, recipient_email, recipient_name, practice_name, currency_code')
    .eq('id', invoiceId)
    .eq('tenant_id', event.tenant_id)
    .is('deleted_at', null)
    .maybeSingle()
  if (invoiceResult.error) throw new Error(invoiceResult.error.message)
  const invoice = invoiceResult.data as {
    invoice_number: string | null
    total_amount: number | string
    due_date: string
    recipient_email: string | null
    recipient_name: string | null
    practice_name: string
    currency_code: string
  } | null
  if (!invoice) return 'skipped'

  const recipientEmail = (invoice.recipient_email || payloadText(event.payload ?? {}, 'recipient_email')).trim().toLowerCase()
  const rendered = renderBrandedEmail({
    kind: 'platform_invoice_available',
    practiceName: invoice.practice_name,
    merge: {
      contact_name: invoice.recipient_name || 'there',
      practice_name: invoice.practice_name,
      invoice_number: invoice.invoice_number || 'AlliDesk invoice',
      amount_due: formatAmount(invoice.total_amount, invoice.currency_code || 'ZAR'),
      due_date: formatDueDate(invoice.due_date, 'Africa/Johannesburg'),
    },
  })

  const missingRecipient = !recipientEmail.includes('@')
  const status = missingRecipient ? 'cancelled' : 'ready'
  const { error } = await supabase.from('communication_requests').insert({
    tenant_id: event.tenant_id,
    recipient_type: 'tenant_admin',
    recipient_email: missingRecipient ? null : recipientEmail,
    channel: 'email',
    template_key: templateKeyForKind('platform_invoice_available'),
    template_version: 'email-v1',
    approved_merge_fields: {
      ...rendered.merge,
      email_kind: 'platform_invoice_available',
      platform_invoice_id: invoiceId,
      reply_to: '',
    },
    subject: rendered.subject,
    status,
    delivery_status: status === 'ready' ? 'pending' : null,
    last_error: missingRecipient ? 'missing_recipient_email' : null,
    error_summary: missingRecipient ? 'missing_recipient_email' : null,
    idempotency_key: `request:platform_invoice_available:${event.idempotency_key}`,
  })
  if (error && error.code !== '23505') throw new Error(error.message)
  return missingRecipient ? 'skipped' : 'queued'
}

async function prepareOnboardingReminder(supabase: SupabaseClient, job: ScheduledJob): Promise<'queued' | 'blocked' | 'skipped'> {
  if (job.target_entity_type !== 'practice_onboarding' || !job.target_entity_id) {
    await finishJob(supabase, job.id, '', 'cancelled', 'missing_onboarding')
    return 'skipped'
  }

  const rotated = await supabase.rpc('rotate_practice_onboarding_reminder_token', {
    target_onboarding_id: job.target_entity_id,
  })
  if (rotated.error) throw new Error(rotated.error.message)
  const payload = (rotated.data ?? {}) as Record<string, unknown>
  if (payload.ok !== true) {
    await finishJob(supabase, job.id, '', 'cancelled', 'details_already_finished')
    return 'skipped'
  }

  const outcome = await preparePracticeEmail(
    supabase,
    job.tenant_id,
    'practice_onboarding_reminder',
    job.idempotency_key,
    payload,
  )
  const stamp = job.idempotency_key.endsWith(':24h')
    ? 'reminder_24h_queued_at'
    : job.idempotency_key.endsWith(':3d')
      ? 'reminder_3d_queued_at'
      : 'reminder_7d_queued_at'
  await supabase.from('practice_onboarding').update({ [stamp]: new Date().toISOString() }).eq('id', job.target_entity_id)
  await finishJob(supabase, job.id, '', 'completed', null)
  return outcome
}

async function prepareFeedbackCommunication(
  supabase: SupabaseClient,
  event: OutboxEvent,
): Promise<'queued' | 'blocked' | 'skipped'> {
  const feedbackId = typeof event.payload?.feedback_id === 'string' ? event.payload.feedback_id : event.patient_id
  const sourceId = event.source_record_id || feedbackId
  if (!sourceId) return 'skipped'

  const feedback = await one<{
    id: string
    tenant_id: string
    patient_id: string
    booking_id: string | null
    session_id: string | null
    subject: string
    body: string
    recipient_email: string | null
    recipient_type: string | null
    metadata: Record<string, unknown> | null
    deleted_at: string | null
  }>(supabase, 'patient_feedback_communications', sourceId, event.tenant_id, 'id, tenant_id, patient_id, booking_id, session_id, subject, body, recipient_email, recipient_type, metadata, deleted_at')

  if (!feedback || feedback.deleted_at) return 'skipped'

  const context = await loadPracticeContext(supabase, event.tenant_id, feedback.patient_id, null, null)
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
  const metadataRecipients = Array.isArray(feedback.metadata?.recipients)
    ? feedback.metadata.recipients.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
    : []
  const fallbackRecipient = resolveNotificationRecipient(context.patient, context.contacts)
  const recipients = (metadataRecipients.length
    ? metadataRecipients.map((email) => email.trim().toLowerCase())
    : feedback.recipient_email
      ? [feedback.recipient_email.trim().toLowerCase()]
      : fallbackRecipient.email
        ? [fallbackRecipient.email]
        : []
  ).filter((email) => emailPattern.test(email))

  const resourceIds = Array.isArray(feedback.metadata?.resource_ids)
    ? feedback.metadata.resource_ids.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
    : []
  let emailBody = feedback.body
  if (resourceIds.length) {
    const resourceResult = await supabase
      .from('practice_resources')
      .select('id, title, resource_type, source_url, share_token, tenant_id, is_active, deleted_at')
      .eq('tenant_id', event.tenant_id)
      .in('id', resourceIds)
      .eq('is_active', true)
      .is('deleted_at', null)
    const owned = (resourceResult.data ?? []) as Array<{
      id: string
      title: string
      resource_type: string
      source_url: string | null
      share_token: string
    }>
    const lines = owned.map((resource) => {
      const shareUrl = resource.resource_type === 'link' || resource.resource_type === 'video'
        ? (resource.source_url ?? '')
        : `https://app.allidesk.co.za/r/${resource.share_token}`
      const safeUrl = /^https:\/\/[^\s]+$/i.test(shareUrl) ? shareUrl : ''
      return safeUrl ? `- ${resource.title}: ${safeUrl}` : ''
    }).filter(Boolean)
    if (lines.length) emailBody = `${feedback.body.trim()}\n\nResources from your practice\n${lines.join('\n')}`
  }

  if (!recipients.length) {
    await supabase.from('patient_feedback_communications').update({
      email_status: 'not_emailed_no_email',
      recipient_email: null,
    }).eq('id', feedback.id).eq('tenant_id', event.tenant_id)
    return 'skipped'
  }

  const rendered = renderBrandedEmail({
    kind: 'feedback_communication',
    practiceName: context.practiceName,
    templateSubject: feedback.subject,
    templateBody: '{{custom_body}}',
    merge: {
      practice_name: context.practiceName,
      custom_subject: feedback.subject,
      custom_body: emailBody,
    },
  })

  let firstRequestId: string | null = null
  for (const recipientEmail of recipients) {
    const insertResult = await supabase.from('communication_requests').insert({
      tenant_id: event.tenant_id,
      recipient_type: recipientEmail === (context.patient.email ?? '').trim().toLowerCase() ? 'patient' : 'responsible_party',
      recipient_patient_id: recipientEmail === (context.patient.email ?? '').trim().toLowerCase() ? feedback.patient_id : null,
      recipient_responsible_party_id: null,
      recipient_email: recipientEmail,
      channel: 'email',
      template_key: 'feedback_communication',
      template_version: 'email-v1',
      approved_merge_fields: {
        ...rendered.merge,
        email_kind: 'feedback_communication',
        custom_subject: feedback.subject,
        custom_body: emailBody,
        feedback_id: feedback.id,
        reply_to: context.replyTo ?? '',
      },
      related_patient_id: feedback.patient_id,
      related_booking_id: feedback.booking_id,
      related_session_id: feedback.session_id,
      subject: feedback.subject,
      status: 'ready',
      delivery_status: 'pending',
      idempotency_key: requestKey('feedback_communication', `${event.idempotency_key}:${recipientEmail}`),
    }).select('id').maybeSingle()

    if (insertResult.error && insertResult.error.code !== '23505') throw new Error(insertResult.error.message)
    firstRequestId ??= (insertResult.data as { id?: string } | null)?.id ?? null
  }

  await supabase.from('patient_feedback_communications').update({
    email_status: 'pending',
    recipient_email: recipients[0],
    recipient_type: recipients[0] === (context.patient.email ?? '').trim().toLowerCase() ? 'patient' : (feedback.recipient_type ?? 'responsible_party'),
    communication_request_id: firstRequestId,
  }).eq('id', feedback.id).eq('tenant_id', event.tenant_id)

  return 'queued'
}

async function prepareBooking(
  supabase: SupabaseClient,
  input: { tenantId: string; bookingId: string; kind: EmailKind; idempotencyKey: string },
): Promise<'queued' | 'blocked' | 'skipped'> {
  const booking = await one<{
    id: string
    tenant_id: string
    patient_id: string
    therapist_profile_id: string | null
    practice_location_id: string | null
    booking_status: string
    appointment_mode: string
    start_at: string | null
    timezone: string | null
    metadata: unknown
    deleted_at: string | null
  }>(supabase, 'bookings', input.bookingId, input.tenantId, 'id, tenant_id, patient_id, therapist_profile_id, practice_location_id, booking_status, appointment_mode, start_at, timezone, metadata, deleted_at')

  if (!booking || booking.deleted_at) return 'skipped'
  const epoch = eventStartEpoch(input.idempotencyKey)
  const currentEpoch = booking.start_at ? Math.floor(new Date(booking.start_at).getTime() / 1000) : null
  if (input.kind !== 'booking_cancelled' && epoch !== null && currentEpoch !== epoch) return 'skipped'
  if (input.kind === 'booking_cancelled' && booking.booking_status !== 'cancelled') return 'skipped'
  if (input.kind !== 'booking_cancelled' && !['scheduled', 'confirmed'].includes(booking.booking_status)) return 'skipped'

  const context = await loadPracticeContext(supabase, input.tenantId, booking.patient_id, booking.practice_location_id, booking.therapist_profile_id)
  const settingEnabled = input.kind === 'appointment_reminder'
    ? context.settings.appointment_reminder_enabled
    : context.settings.appointment_booked_enabled
  const savedRecipients = readBookingNotificationRecipients(booking.metadata)
  const recipient = savedRecipients[0]
    ? {
      email: savedRecipients[0].email,
      recipientType: savedRecipients[0].recipientType,
      responsiblePartyId: savedRecipients[0].responsiblePartyId,
    }
    : resolveNotificationRecipient(context.patient, context.contacts)
  const patientLink = await ensurePatientLink(supabase, input.tenantId, booking.patient_id, recipient.responsiblePartyId, context)
  const when = formatAppointmentWhen(booking.start_at ?? '', context.timeZone)
  const link = patientLinkUrl(patientLink?.public_identifier)
  const needsOnboarding = Boolean(link) && patientNeedsOnboarding({
    requiresIntake: patientLink?.requires_intake,
    linkIntakeCompletedAt: patientLink?.intake_completed_at,
    patientIntakeCompletedAt: context.patientIntakeCompletedAt,
  })
  const rendered = renderBrandedEmail({
    kind: input.kind,
    practiceName: context.practiceName,
    templateBody: context.templates[templateKeyForKind(input.kind)]?.body,
    templateSubject: context.templates[templateKeyForKind(input.kind)]?.subject,
    merge: {
      patient_preferred_name: context.preferredName,
      practice_name: context.practiceName,
      appointment_date: when.date,
      appointment_time: when.time,
      therapist_name: context.therapistName,
      location_name: context.locationName,
      appointment_mode: formatAppointmentMode(booking.appointment_mode),
      patient_link_url: link,
      patient_onboarding_url: needsOnboarding ? link : '',
      intake_prompt: needsOnboarding ? INTAKE_PROMPT : '',
      notice: noticeForKind(input.kind),
    },
  })

  const enabled = settingEnabled && context.templates[templateKeyForKind(input.kind)]?.active !== false
  const recipients = savedRecipients.length
    ? savedRecipients.map((item) => ({
      email: item.email,
      recipientType: item.recipientType,
      responsiblePartyId: item.responsiblePartyId,
    }))
    : [recipient]
  let outcome: 'queued' | 'blocked' | 'skipped' = 'skipped'
  for (const [index, nextRecipient] of recipients.entries()) {
    const result = await insertRequest(supabase, {
      tenantId: input.tenantId,
      kind: input.kind,
      idempotencyKey: index === 0
        ? requestKey(input.kind, input.idempotencyKey)
        : `${requestKey(input.kind, input.idempotencyKey)}:${nextRecipient.email}`,
      recipient: nextRecipient,
      subject: rendered.subject,
      merge: rendered.merge,
      templateId: context.templates[templateKeyForKind(input.kind)]?.id ?? null,
      enabled,
      relatedPatientId: booking.patient_id,
      relatedBookingId: booking.id,
      relatedPatientLinkId: patientLink?.id ?? null,
      replyTo: context.replyTo,
    })
    if (result === 'queued') outcome = 'queued'
  }
  return outcome
}

async function prepareInvoice(
  supabase: SupabaseClient,
  tenantId: string,
  invoiceId: string | null,
  kind: EmailKind,
  idempotencyKey: string,
): Promise<'queued' | 'blocked' | 'skipped'> {
  if (!invoiceId) return 'skipped'
  const invoice = await one<{
    id: string
    tenant_id: string
    patient_id: string
    practice_location_id: string | null
    invoice_number: string | null
    balance_due: number | string
    due_date: string | null
    currency_code: string
    invoice_status: string
    issued_at: string | null
    deleted_at: string | null
  }>(supabase, 'invoices', invoiceId, tenantId, 'id, tenant_id, patient_id, practice_location_id, invoice_number, balance_due, due_date, currency_code, invoice_status, issued_at, deleted_at')

  if (!invoice || invoice.deleted_at || !invoice.issued_at) return 'skipped'
  if (['cancelled', 'voided', 'written_off'].includes(invoice.invoice_status)) return 'skipped'

  const context = await loadPracticeContext(supabase, tenantId, invoice.patient_id, invoice.practice_location_id, null)
  const recipient = resolveInvoiceRecipient(context.patient, context.contacts)
  const patientLink = await ensurePatientLink(supabase, tenantId, invoice.patient_id, recipient.responsiblePartyId, context)
  const rendered = renderBrandedEmail({
    kind,
    practiceName: context.practiceName,
    templateBody: context.templates[templateKeyForKind(kind)]?.body,
    templateSubject: context.templates[templateKeyForKind(kind)]?.subject,
    merge: {
      patient_preferred_name: context.preferredName,
      practice_name: context.practiceName,
      invoice_number: invoice.invoice_number || 'Invoice',
      amount_due: formatAmount(invoice.balance_due, invoice.currency_code),
      due_date: formatDueDate(invoice.due_date, context.timeZone),
      patient_link_url: patientLinkUrl(patientLink?.public_identifier),
    },
  })

  const enabled = kind === 'payment_due'
    ? context.settings.payment_due_enabled
    : context.settings.invoice_available_enabled
  return insertRequest(supabase, {
    tenantId,
    kind,
    idempotencyKey: requestKey(kind, idempotencyKey),
    recipient,
    subject: rendered.subject,
    merge: rendered.merge,
    templateId: context.templates[templateKeyForKind(kind)]?.id ?? null,
    enabled: enabled && context.templates[templateKeyForKind(kind)]?.active !== false,
    relatedPatientId: invoice.patient_id,
    relatedInvoiceId: invoice.id,
    relatedPatientLinkId: patientLink?.id ?? null,
    replyTo: context.replyTo,
  })
}

async function prepareStatement(supabase: SupabaseClient, event: OutboxEvent): Promise<'queued' | 'blocked' | 'skipped'> {
  if (!event.patient_id) return 'skipped'
  const context = await loadPracticeContext(supabase, event.tenant_id, event.patient_id, null, null)
  const recipient = resolveNotificationRecipient(context.patient, context.contacts)
  const patientLink = await ensurePatientLink(supabase, event.tenant_id, event.patient_id, recipient.responsiblePartyId, context)
  const rendered = renderBrandedEmail({
    kind: 'statement_available',
    practiceName: context.practiceName,
    templateBody: context.templates.statement_available?.body,
    templateSubject: context.templates.statement_available?.subject,
    merge: {
      patient_preferred_name: context.preferredName,
      practice_name: context.practiceName,
      statement_label: 'Your latest statement',
      patient_link_url: patientLinkUrl(patientLink?.public_identifier),
    },
  })
  return insertRequest(supabase, {
    tenantId: event.tenant_id,
    kind: 'statement_available',
    idempotencyKey: requestKey('statement_available', event.idempotency_key),
    recipient,
    subject: rendered.subject,
    merge: rendered.merge,
    templateId: context.templates.statement_available?.id ?? null,
    enabled: context.settings.statement_available_enabled && context.templates.statement_available?.active !== false,
    relatedPatientId: event.patient_id,
    relatedPatientLinkId: patientLink?.id ?? null,
    replyTo: context.replyTo,
  })
}

async function preparePaymentDue(supabase: SupabaseClient, job: ScheduledJob): Promise<'queued' | 'blocked' | 'skipped'> {
  const invoiceId = job.target_entity_id
  if (!invoiceId) {
    await finishJob(supabase, job.id, '', 'cancelled', 'missing_invoice')
    return 'skipped'
  }
  const invoice = await one<{
    id: string
    balance_due: number | string
    invoice_status: string
    deleted_at: string | null
    issued_at: string | null
  }>(supabase, 'invoices', invoiceId, job.tenant_id, 'id, balance_due, invoice_status, deleted_at, issued_at')

  const balance = Number(invoice?.balance_due ?? 0)
  const closed = !invoice || invoice.deleted_at || !invoice.issued_at || balance <= 0 || ['paid', 'cancelled', 'voided', 'written_off'].includes(invoice.invoice_status)
  if (closed) {
    await finishJob(supabase, job.id, '', 'completed', null)
    return 'skipped'
  }

  const outcome = await prepareInvoice(supabase, job.tenant_id, invoiceId, 'payment_due', job.idempotency_key)
  const settingsResult = await supabase
    .from('practice_email_settings')
    .select('payment_due_enabled, late_payment_repeat_interval_days')
    .eq('tenant_id', job.tenant_id)
    .is('deleted_at', null)
    .limit(1)
    .maybeSingle()
  if (settingsResult.error) throw new Error(settingsResult.error.message)
  const settings = settingsResult.data as { payment_due_enabled?: boolean; late_payment_repeat_interval_days?: number } | null
  if (outcome === 'queued' && settings?.payment_due_enabled !== false) {
    const intervalDays = settings?.late_payment_repeat_interval_days ?? 14
    const nextAt = new Date(Date.now() + intervalDays * 24 * 60 * 60 * 1000)
    const insertResult = await supabase.from('workflow_scheduled_jobs').insert({
      tenant_id: job.tenant_id,
      target_entity_type: 'invoice',
      target_entity_id: invoiceId,
      job_type: 'payment_due',
      scheduled_for: nextAt.toISOString(),
      timezone: job.timezone || 'Africa/Johannesburg',
      status: 'scheduled',
      idempotency_key: nextPaymentDueJobKey(invoiceId, job.idempotency_key),
    })
    if (insertResult.error && insertResult.error.code !== '23505') throw new Error(insertResult.error.message)
  }
  await finishJob(supabase, job.id, '', 'completed', null)
  return outcome
}

type PracticeContext = {
  practiceName: string
  replyTo: string | null
  timeZone: string
  preferredName: string
  therapistName: string
  locationName: string
  patient: { email: string | null; patientType: string | null }
  patientIntakeCompletedAt: string | null
  contacts: BookingContactEmail[]
  patientLink: { id: string; public_identifier: string; requires_intake: boolean; intake_completed_at: string | null } | null
  settings: {
    appointment_booked_enabled: boolean
    appointment_reminder_enabled: boolean
    invoice_available_enabled: boolean
    statement_available_enabled: boolean
    payment_due_enabled: boolean
    late_payment_repeat_interval_days: number
  }
  templates: Record<string, { id: string; body: string; subject: string | null; active: boolean }>
}

async function loadPracticeContext(
  supabase: SupabaseClient,
  tenantId: string,
  patientId: string | null,
  locationId: string | null,
  therapistId: string | null,
): Promise<PracticeContext> {
  const [profileResult, brandingResult, settingsResult, templateResult, patientResult, contactResult, linkResult, therapistResult, locationResult, mainLocationResult] = await Promise.all([
    supabase.from('practice_profiles').select('trading_name, legal_name, main_email, default_time_zone').eq('tenant_id', tenantId).is('deleted_at', null).limit(1).maybeSingle(),
    supabase.from('practice_branding').select('patient_facing_display_name').eq('tenant_id', tenantId).is('deleted_at', null).limit(1).maybeSingle(),
    supabase.from('practice_email_settings').select('appointment_booked_enabled, appointment_reminder_enabled, invoice_available_enabled, statement_available_enabled, payment_due_enabled, late_payment_repeat_interval_days').eq('tenant_id', tenantId).is('deleted_at', null).limit(1).maybeSingle(),
    supabase.from('communication_templates').select('id, template_key, message_body, metadata, is_active').eq('tenant_id', tenantId).eq('channel', 'email').in('template_key', Object.keys(EMAIL_TEMPLATE_DEFAULTS)).is('deleted_at', null),
    patientId
      ? supabase.from('patients').select('preferred_name, first_name, email, patient_type, intake_completed_at').eq('id', patientId).eq('tenant_id', tenantId).is('deleted_at', null).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    patientId
      ? supabase.from('responsible_parties').select('id, email, is_billing_contact, is_primary, relationship_to_patient').eq('tenant_id', tenantId).eq('patient_id', patientId).is('deleted_at', null)
      : Promise.resolve({ data: [], error: null }),
    patientId
      ? supabase.from('patient_links').select('id, public_identifier, requires_intake, intake_completed_at').eq('tenant_id', tenantId).eq('patient_id', patientId).in('link_status', ['active', 'pending']).is('deleted_at', null).order('created_at', { ascending: false }).limit(1).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    therapistId
      ? supabase.from('therapist_profiles').select('display_name').eq('id', therapistId).eq('tenant_id', tenantId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    locationId
      ? supabase.from('practice_locations').select('location_name, contact_email').eq('id', locationId).eq('tenant_id', tenantId).is('deleted_at', null).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase.from('practice_locations').select('contact_email').eq('tenant_id', tenantId).eq('is_main_location', true).is('deleted_at', null).limit(1).maybeSingle(),
  ])

  const firstError = [profileResult.error, brandingResult.error, settingsResult.error, templateResult.error, patientResult.error, contactResult.error, linkResult.error, therapistResult.error, locationResult.error, mainLocationResult.error].find(Boolean)
  if (firstError) throw new Error(firstError.message)

  const profile = profileResult.data as { trading_name?: string | null; legal_name?: string | null; main_email?: string | null; default_time_zone?: string | null } | null
  const branding = brandingResult.data as { patient_facing_display_name?: string | null } | null
  const settings = settingsResult.data as PracticeContext['settings'] | null
  const patient = patientResult.data as { preferred_name?: string | null; first_name?: string | null; email?: string | null; patient_type?: string | null; intake_completed_at?: string | null } | null
  const location = locationResult.data as { location_name?: string | null; contact_email?: string | null } | null
  const mainLocation = mainLocationResult.data as { contact_email?: string | null } | null
  const therapist = therapistResult.data as { display_name?: string | null } | null
  const templates: PracticeContext['templates'] = {}
  for (const row of (templateResult.data ?? []) as Array<{ id: string; template_key: string; message_body: string; metadata: { subject?: string } | null; is_active: boolean }>) {
    templates[row.template_key] = {
      id: row.id,
      body: row.message_body,
      subject: row.metadata?.subject ?? null,
      active: row.is_active,
    }
  }

  const replyTo = firstValidEmail(profile?.main_email) ?? firstValidEmail(location?.contact_email) ?? firstValidEmail(mainLocation?.contact_email)

  return {
    practiceName: cleanName(branding?.patient_facing_display_name) || cleanName(profile?.trading_name) || cleanName(profile?.legal_name) || 'Your practice',
    replyTo,
    timeZone: profile?.default_time_zone || 'Africa/Johannesburg',
    preferredName: displayPersonName(cleanName(patient?.preferred_name) || cleanName(patient?.first_name)) || 'there',
    therapistName: cleanName(therapist?.display_name) || 'Your therapist',
    locationName: cleanName(location?.location_name) || 'The practice',
    patient: { email: patient?.email ?? null, patientType: patient?.patient_type ?? null },
    patientIntakeCompletedAt: patient?.intake_completed_at ?? null,
    contacts: ((contactResult.data ?? []) as Array<{ id: string; email: string | null; is_billing_contact: boolean; is_primary: boolean; relationship_to_patient: string | null }>).map((contact) => ({
      id: contact.id,
      email: contact.email,
      isBillingContact: contact.is_billing_contact,
      isPrimary: contact.is_primary,
      relationship: contact.relationship_to_patient,
    })),
    patientLink: (linkResult.data as PracticeContext['patientLink']) ?? null,
    settings: {
      appointment_booked_enabled: settings?.appointment_booked_enabled ?? true,
      appointment_reminder_enabled: settings?.appointment_reminder_enabled ?? true,
      invoice_available_enabled: settings?.invoice_available_enabled ?? true,
      statement_available_enabled: settings?.statement_available_enabled ?? true,
      payment_due_enabled: settings?.payment_due_enabled ?? true,
      late_payment_repeat_interval_days: settings?.late_payment_repeat_interval_days ?? 14,
    },
    templates,
  }
}

async function insertRequest(supabase: SupabaseClient, input: {
  tenantId: string
  kind: EmailKind
  idempotencyKey: string
  recipient: { email: string | null; recipientType: 'patient' | 'responsible_party'; responsiblePartyId: string | null }
  subject: string
  merge: Record<string, string>
  templateId: string | null
  enabled: boolean
  relatedPatientId: string
  relatedBookingId?: string
  relatedInvoiceId?: string
  relatedPatientLinkId: string | null
  replyTo: string | null
}): Promise<'queued' | 'blocked' | 'skipped'> {
  const missingRecipient = !input.recipient.email
  const status = !input.enabled || missingRecipient ? 'cancelled' : 'ready'
  const lastError = !input.enabled ? 'disabled_by_practice' : missingRecipient ? 'missing_recipient_email' : null
  const { error } = await supabase.from('communication_requests').insert({
    tenant_id: input.tenantId,
    recipient_type: input.recipient.recipientType,
    recipient_patient_id: input.recipient.recipientType === 'patient' ? input.relatedPatientId : null,
    recipient_responsible_party_id: input.recipient.responsiblePartyId,
    recipient_email: input.recipient.email,
    channel: 'email',
    template_id: input.templateId,
    template_key: templateKeyForKind(input.kind),
    template_version: 'email-v1',
    approved_merge_fields: { ...input.merge, email_kind: input.kind, reply_to: input.replyTo ?? '' },
    related_patient_id: input.relatedPatientId,
    related_booking_id: input.relatedBookingId ?? null,
    related_invoice_id: input.relatedInvoiceId ?? null,
    related_patient_link_id: input.relatedPatientLinkId,
    subject: input.subject,
    status,
    delivery_status: status === 'ready' ? 'pending' : null,
    last_error: lastError,
    error_summary: lastError,
    idempotency_key: input.idempotencyKey,
  })

  if (error && error.code !== '23505') throw new Error(error.message)
  if (!input.enabled || missingRecipient) return 'skipped'
  return 'queued'
}

async function deliverRequest(supabase: SupabaseClient, request: CommunicationRequest, dryRun: boolean, resendApiKey: string) {
  const merge = recordOfStrings(request.approved_merge_fields)
  const kind = (merge.email_kind || 'booking_confirmed') as EmailKind
  const practiceName = merge.practice_name || 'Your practice'
  const templateKey = request.template_key || templateKeyForKind(kind)
  const template = request.template_key
    ? await supabase
      .from('communication_templates')
      .select('message_body, metadata')
      .eq('tenant_id', request.tenant_id)
      .eq('template_key', templateKey)
      .eq('channel', 'email')
      .is('deleted_at', null)
      .limit(1)
      .maybeSingle()
    : { data: null, error: null }
  if (template.error) throw new Error(template.error.message)
  const templateRow = template.data as { message_body?: string; metadata?: { subject?: string } } | null
  const loadedBranding = isPracticeFacingKind(kind)
    ? null
    : await loadPracticeEmailBranding(supabase, request.tenant_id, practiceName, Deno.env.get('SUPABASE_URL'))
  const inlineLogo = loadedBranding?.logoPath
    ? await downloadPracticeEmailLogo(supabase, loadedBranding.logoPath)
    : null
  const scaledLogo = inlineLogo ? scaleLogoForEmail(inlineLogo.width, inlineLogo.height) : null
  const branding = loadedBranding
    ? {
      headerName: loadedBranding.headerName,
      logoUrl: inlineLogo ? `cid:${PRACTICE_EMAIL_LOGO_CID}` : loadedBranding.logoUrl,
      primaryColour: loadedBranding.primaryColour,
      secondaryColour: loadedBranding.secondaryColour,
      logoWidth: scaledLogo?.width,
      logoHeight: scaledLogo?.height,
    }
    : null
  const rendered = renderBrandedEmail({
    kind,
    practiceName,
    templateBody: kind === 'feedback_communication' ? '{{custom_body}}' : templateRow?.message_body,
    templateSubject: request.subject || templateRow?.metadata?.subject,
    merge,
    branding,
  })
  const to = request.recipient_email?.trim() ?? ''
  if (!to) {
    const { error: skipError } = await supabase.from('communication_requests').update({
      status: 'cancelled',
      delivery_status: null,
      last_error: 'missing_recipient_email',
      error_summary: 'missing_recipient_email',
      completed_at: new Date().toISOString(),
      locked_at: null,
      locked_by: null,
    }).eq('id', request.id).eq('status', 'processing')
    if (skipError) throw new Error(skipError.message)
    return 'skipped' as const
  }

  const platformInvoiceId = typeof request.approved_merge_fields?.platform_invoice_id === 'string'
    ? request.approved_merge_fields.platform_invoice_id
    : ''
  const attachment = kind === 'platform_invoice_available' && platformInvoiceId
    ? await ensurePlatformInvoicePdfAttachment(supabase, platformInvoiceId)
    : (kind === 'invoice_available' || kind === 'payment_due') && request.related_invoice_id
      ? await ensureInvoicePdfAttachment(supabase, request.tenant_id, request.related_invoice_id)
      : null

  let providerMessageId: string | null = null
  if (dryRun) {
    console.log(JSON.stringify({
      dry_run: true,
      request_id: request.id,
      template_key: templateKey,
      to,
      from: fromHeader(kind === 'platform_invoice_available' || isSupportTicketKind(kind) ? 'AlliDesk' : practiceName),
      reply_to: merge.reply_to || null,
      subject: request.subject || rendered.subject,
      text: rendered.text,
      attachment: attachment ? { filename: attachment.filename, bytes: attachment.bytes.byteLength } : null,
    }))
  } else {
    providerMessageId = await sendWithResend(resendApiKey, {
      from: fromHeader(kind === 'platform_invoice_available' || isSupportTicketKind(kind) ? 'AlliDesk' : practiceName),
      to,
      replyTo: merge.reply_to || null,
      subject: request.subject || rendered.subject,
      html: rendered.html,
      text: rendered.text,
      attachment,
      inlineLogo,
    })
  }

  const { error } = await supabase.from('communication_requests').update({
    status: 'sent',
    delivery_status: dryRun ? 'dry_run' : 'accepted',
    provider_message_id: providerMessageId,
    completed_at: new Date().toISOString(),
    locked_at: null,
    locked_by: null,
    last_error: null,
    error_summary: null,
    failed_at: null,
  }).eq('id', request.id).eq('status', 'processing')

  if (error) throw new Error(error.message)
  if (merge.feedback_id) {
    await supabase.from('patient_feedback_communications').update({
      email_status: dryRun ? 'dry_run' : 'accepted',
      sent_at: new Date().toISOString(),
      communication_request_id: request.id,
    }).eq('id', merge.feedback_id).eq('tenant_id', request.tenant_id)
  }
  return dryRun ? 'dry_run' as const : 'sent' as const
}

type InvoicePdfAttachment = {
  filename: string
  bytes: Uint8Array
}

async function ensureInvoicePdfAttachment(supabase: SupabaseClient, tenantId: string, invoiceId: string): Promise<InvoicePdfAttachment> {
  const prepared = await supabase.rpc('prepare_generated_invoice_pdf', { target_invoice_id: invoiceId })
  if (prepared.error) throw new Error(prepared.error.message)
  const document = prepared.data as {
    already_exists?: boolean
    document_file_id?: string
    bucket_id?: string
    object_path?: string
    original_filename?: string
    safe_filename?: string
  } | null
  if (!document?.document_file_id || !document.bucket_id || !document.object_path) {
    throw new Error('retryable:invoice_pdf_prepare_failed')
  }

  if (document.already_exists) {
    const downloaded = await supabase.storage.from(document.bucket_id).download(document.object_path)
    if (!downloaded.error && downloaded.data) {
      return {
        filename: document.original_filename || document.safe_filename || 'invoice.pdf',
        bytes: new Uint8Array(await downloaded.data.arrayBuffer()),
      }
    }
  }

  const invoice = await one<{
    id: string
    invoice_number: string | null
    draft_reference: string | null
    invoice_date: string
    due_date: string | null
    invoice_status: string
    payment_status: string
    currency_code: string
    subtotal_amount: number | string
    tax_total: number | string
    total_amount: number | string
    amount_paid: number | string
    balance_due: number | string
  }>(supabase, 'invoices', invoiceId, tenantId, 'id, invoice_number, draft_reference, invoice_date, due_date, invoice_status, payment_status, currency_code, subtotal_amount, tax_total, total_amount, amount_paid, balance_due')
  if (!invoice) throw new Error('invoice_pdf_invoice_missing')

  const [issuerResult, partyResult, linesResult, vatResult] = await Promise.all([
    supabase.from('invoice_issuer_snapshots').select('*').eq('tenant_id', tenantId).eq('invoice_id', invoiceId).is('deleted_at', null).limit(1).maybeSingle(),
    supabase.from('invoice_party_snapshots').select('*').eq('tenant_id', tenantId).eq('invoice_id', invoiceId).is('deleted_at', null).limit(1).maybeSingle(),
    supabase.from('invoice_lines').select('procedure_name, procedure_code, description, service_date, quantity, unit_price, line_total, currency_code, icd10_code, line_order').eq('tenant_id', tenantId).eq('invoice_id', invoiceId).is('deleted_at', null).order('line_order'),
    supabase.from('billing_settings').select('vat_registered').eq('tenant_id', tenantId).is('deleted_at', null).limit(1).maybeSingle(),
  ])
  const firstError = [issuerResult.error, partyResult.error, linesResult.error].find(Boolean)
  if (firstError) throw new Error(firstError.message)
  const vatRegistered = !vatResult.error && Boolean((vatResult.data as { vat_registered?: boolean } | null)?.vat_registered)

  const definition = buildInvoicePdfDefinition({
    invoice: { ...invoice, vat_registered: vatRegistered },
    issuer: (issuerResult.data as InvoicePdfIssuer | null) ?? null,
    party: (partyResult.data as InvoicePdfParty | null) ?? null,
    lines: ((linesResult.data ?? []) as InvoicePdfLine[]),
  })
  const bytes = buildFinancialPdfBytes(definition)
  const filename = document.original_filename || safePdfFilename(`invoice-${invoiceDisplayName(invoice)}`)

  if (!document.already_exists) {
    const upload = await supabase.storage.from(document.bucket_id).upload(document.object_path, bytes, {
      contentType: 'application/pdf',
      upsert: false,
    })
    if (upload.error) throw new Error(`retryable:${upload.error.message}`)
    const completed = await supabase.rpc('complete_generated_invoice_pdf', {
      target_document_file_id: document.document_file_id,
      file_size_bytes_input: bytes.byteLength,
    })
    if (completed.error) throw new Error(completed.error.message)
  }

  return { filename, bytes }
}

async function ensurePlatformInvoicePdfAttachment(supabase: SupabaseClient, invoiceId: string): Promise<InvoicePdfAttachment> {
  const invoiceResult = await supabase
    .from('platform_invoices')
    .select('*')
    .eq('id', invoiceId)
    .is('deleted_at', null)
    .maybeSingle()
  if (invoiceResult.error) throw new Error(invoiceResult.error.message)
  const invoice = invoiceResult.data as PlatformInvoice | null
  if (!invoice) throw new Error('platform_invoice_pdf_missing')
  const definition = buildPlatformInvoicePdfDefinition(invoice)
  return {
    filename: platformInvoiceFilename(invoice),
    bytes: buildFinancialPdfBytes(definition),
  }
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = ''
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte)
  })
  return btoa(binary)
}

async function sendWithResend(apiKey: string, message: { from: string; to: string; replyTo: string | null; subject: string; html: string; text: string; attachment?: InvoicePdfAttachment | null; inlineLogo?: PracticeEmailLogoFile | null }) {
  let response: Response
  try {
    response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: message.from,
        to: [message.to],
        reply_to: message.replyTo || undefined,
        subject: message.subject,
        html: message.html,
        text: message.text,
        attachments: (() => {
          const attachments = [
            ...(message.inlineLogo
              ? [{
                filename: message.inlineLogo.filename,
                content: bytesToBase64(message.inlineLogo.bytes),
                content_type: message.inlineLogo.contentType,
                content_id: PRACTICE_EMAIL_LOGO_CID,
              }]
              : []),
            ...(message.attachment
              ? [{ filename: message.attachment.filename, content: bytesToBase64(message.attachment.bytes) }]
              : []),
          ]
          return attachments.length ? attachments : undefined
        })(),
      }),
    })
  } catch {
    throw new Error('retryable:network')
  }
  const body = await response.json().catch(() => ({})) as { id?: string; message?: string }
  if (!response.ok) {
    const retryable = response.status >= 500 || response.status === 429
    throw new Error(`${retryable ? 'retryable' : 'permanent'}:${response.status}`)
  }
  return body.id ?? null
}

async function failRequest(supabase: SupabaseClient, request: CommunicationRequest, message: string) {
  const retryable = message.startsWith('retryable:') || message === 'network_error'
  const exhausted = request.attempt_count >= (request.max_attempts || 5)
  const retryAt = new Date(Date.now() + Math.min(60, 2 ** Math.max(request.attempt_count, 1)) * 60 * 1000)
  await supabase.from('communication_requests').update({
    status: !retryable || exhausted ? 'failed' : 'failed',
    delivery_status: 'failed',
    last_error: message.slice(0, 1000),
    error_summary: message.slice(0, 1000),
    failed_at: new Date().toISOString(),
    next_retry_at: retryable && !exhausted ? retryAt.toISOString() : null,
    locked_at: null,
    locked_by: null,
  }).eq('id', request.id).eq('status', 'processing')
  const merge = recordOfStrings(request.approved_merge_fields)
  if (merge.feedback_id) {
    await supabase.from('patient_feedback_communications').update({
      email_status: 'failed',
      communication_request_id: request.id,
    }).eq('id', merge.feedback_id).eq('tenant_id', request.tenant_id)
  }
}

async function completeOutbox(supabase: SupabaseClient, id: string, workerId: string) {
  const { error } = await supabase.rpc('complete_workflow_outbox_event', {
    target_outbox_id: id,
    worker_id_input: workerId,
  })
  if (error) throw new Error(error.message)
}

async function failOutbox(supabase: SupabaseClient, id: string, workerId: string, error: unknown) {
  await supabase.rpc('fail_workflow_outbox_event', {
    target_outbox_id: id,
    worker_id_input: workerId,
    error_code_input: 'notification_prepare_failed',
    error_summary_input: safeError(error),
    retryable_input: true,
  })
}

async function finishJob(supabase: SupabaseClient, id: string, _workerId: string, status: 'completed' | 'cancelled' | 'failed' | 'dead_lettered', reason: string | null) {
  await supabase.from('workflow_scheduled_jobs').update({
    status,
    completed_at: status === 'completed' ? new Date().toISOString() : null,
    cancelled_at: status === 'cancelled' || status === 'dead_lettered' ? new Date().toISOString() : null,
    cancellation_reason: reason,
    locked_at: null,
    locked_by: null,
    next_retry_at: status === 'failed' ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null,
  }).eq('id', id).eq('status', 'processing')
}

async function one<T>(supabase: SupabaseClient, table: string, id: string, tenantId: string, columns: string) {
  const { data, error } = await supabase.from(table).select(columns).eq('id', id).eq('tenant_id', tenantId).maybeSingle()
  if (error) throw new Error(error.message)
  return data as T | null
}

async function ensurePatientLink(
  supabase: SupabaseClient,
  tenantId: string,
  patientId: string,
  responsiblePartyId: string | null,
  context: PracticeContext,
) {
  const ensured = await supabase.rpc('ensure_patient_link_for_email', {
    target_tenant_id: tenantId,
    target_patient_id: patientId,
    responsible_party_id_input: responsiblePartyId,
  })
  if (ensured.error) {
    return context.patientLink
  }
  const row = (ensured.data ?? {}) as {
    patient_link_id?: string
    public_identifier?: string
    access_token?: string
    requires_intake?: boolean
    intake_completed_at?: string | null
  }
  if (!row.patient_link_id || !(row.access_token || row.public_identifier)) return context.patientLink
  return {
    id: row.patient_link_id,
    public_identifier: row.access_token || row.public_identifier || '',
    requires_intake: row.requires_intake !== false,
    intake_completed_at: row.intake_completed_at ?? null,
  }
}

function requestKey(kind: EmailKind, sourceKey: string) {
  return `request:${kind}:${sourceKey}`
}

function recordOfStrings(value: Record<string, unknown>) {
  const result: Record<string, string> = {}
  for (const [key, entry] of Object.entries(value ?? {})) {
    if (typeof entry === 'string') result[key] = entry
  }
  return result
}

function firstValidEmail(value: string | null | undefined) {
  const trimmed = value?.trim() ?? ''
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed) ? trimmed : null
}

function cleanName(value: string | null | undefined) {
  return value?.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) ?? ''
}

function safeError(error: unknown) {
  const message = error instanceof Error ? error.message : 'unknown_error'
  return message.replace(/[\r\n]/g, ' ').slice(0, 300)
}

function countOutcome(summary: WorkerSummary, outcome: 'queued' | 'blocked' | 'skipped') {
  if (outcome === 'blocked') summary.blocked += 1
  if (outcome === 'skipped') summary.skipped += 1
}

function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}
