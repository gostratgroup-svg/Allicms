-- Ticket emails must stay claimable by the notifications worker.
-- Base this on the current live consumer check from main, and only add the ticket event types.
-- This file is the migration. It is not applied by the pull request.
-- Apply it only after review. Do not apply this to a live Supabase project from the agent.

create or replace function public.workflow_outbox_event_has_consumer(
  event_type_input text,
  idempotency_key_input text
)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
  select
    coalesce(idempotency_key_input, '') like 'email-v1:%'
    and event_type_input in (
      'booking_confirmed',
      'booking_cancelled',
      'booking_rescheduled',
      'invoice_issued',
      'statement_available',
      'practice_onboarding_invited',
      'practice_staff_invited',
      'feedback_communication',
      'support_ticket_created',
      'support_ticket_replied',
      'support_ticket_resolved'
    );
$$;

comment on function public.workflow_outbox_event_has_consumer(text, text) is
  'True when the notifications worker claims this outbox row. Domain audit copies and other event types have no consumer.';

revoke all on function public.workflow_outbox_event_has_consumer(text, text) from public, anon, authenticated;
grant execute on function public.workflow_outbox_event_has_consumer(text, text) to service_role;
