-- Feedback & Communication for Case Management and the session workspace.
-- This file is the migration. It is not applied by the pull request.
-- Apply it only after review, then redeploy notifications-worker.

create table if not exists public.patient_feedback_communications (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  patient_id uuid not null references public.patients(id) on delete restrict,
  booking_id uuid references public.bookings(id) on delete set null,
  session_id uuid references public.sessions(id) on delete set null,
  author_profile_id uuid references public.profiles(id) on delete set null,
  author_display_name text not null,
  subject text not null,
  body text not null,
  recipient_email text,
  recipient_type text,
  email_status text not null default 'queued',
  communication_request_id uuid references public.communication_requests(id) on delete set null,
  sent_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint patient_feedback_communications_subject_check
    check (btrim(subject) <> '' and char_length(subject) <= 200),
  constraint patient_feedback_communications_body_check
    check (btrim(body) <> '' and char_length(body) <= 8000),
  constraint patient_feedback_communications_author_name_check
    check (btrim(author_display_name) <> ''),
  constraint patient_feedback_communications_recipient_type_check
    check (recipient_type is null or recipient_type in ('patient', 'responsible_party')),
  constraint patient_feedback_communications_email_status_check
    check (email_status in ('queued', 'pending', 'accepted', 'dry_run', 'failed', 'bounced', 'complained', 'delayed', 'not_emailed_no_email')),
  constraint patient_feedback_communications_metadata_object_check
    check (jsonb_typeof(metadata) = 'object')
);

create index if not exists patient_feedback_communications_patient_idx
  on public.patient_feedback_communications (tenant_id, patient_id, created_at desc)
  where deleted_at is null;

create index if not exists patient_feedback_communications_session_idx
  on public.patient_feedback_communications (tenant_id, session_id, created_at desc)
  where session_id is not null and deleted_at is null;

drop trigger if exists patient_feedback_communications_set_updated_at on public.patient_feedback_communications;
create trigger patient_feedback_communications_set_updated_at
before update on public.patient_feedback_communications
for each row execute function public.set_updated_at();

alter table public.patient_feedback_communications enable row level security;

drop policy if exists "tenant staff can read feedback communications" on public.patient_feedback_communications;
create policy "tenant staff can read feedback communications"
on public.patient_feedback_communications
for select
to authenticated
using (
  deleted_at is null
  and public.has_tenant_role(tenant_id, array['admin', 'therapist', 'receptionist', 'finance'])
);

revoke all on public.patient_feedback_communications from anon, authenticated;
grant select on public.patient_feedback_communications to authenticated;
grant select, insert, update on public.patient_feedback_communications to service_role;

create or replace function public.feedback_email_is_valid(email_input text)
returns boolean
language sql
immutable
as $$
  select coalesce(email_input, '') ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$';
$$;

create or replace function public.resolve_feedback_notification_recipient(target_patient_id uuid)
returns table(recipient_email text, recipient_type text, responsible_party_id uuid)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  patient_record public.patients%rowtype;
  contact_record public.responsible_parties%rowtype;
begin
  select * into patient_record
  from public.patients
  where id = target_patient_id
    and deleted_at is null;

  if patient_record.id is null then
    return;
  end if;

  if public.feedback_email_is_valid(patient_record.email) then
    recipient_email := btrim(patient_record.email);
    recipient_type := 'patient';
    responsible_party_id := null;
    return next;
    return;
  end if;

  if patient_record.patient_type in ('child', 'teen') then
    select * into contact_record
    from public.responsible_parties
    where patient_id = patient_record.id
      and tenant_id = patient_record.tenant_id
      and deleted_at is null
      and public.feedback_email_is_valid(email)
      and (
        is_billing_contact = true
        or is_primary = true
        or relationship_to_patient ~* '(guardian|parent|mother|father|caregiver)'
      )
    order by is_billing_contact desc, is_primary desc, created_at asc
    limit 1;

    if contact_record.id is not null then
      recipient_email := btrim(contact_record.email);
      recipient_type := 'responsible_party';
      responsible_party_id := contact_record.id;
      return next;
      return;
    end if;
  end if;

  recipient_email := null;
  recipient_type := 'patient';
  responsible_party_id := null;
  return next;
end;
$$;

create or replace function public.send_patient_feedback_communication(
  target_tenant_id uuid,
  target_patient_id uuid,
  subject_input text,
  body_input text,
  session_id_input uuid default null,
  booking_id_input uuid default null
)
returns public.patient_feedback_communications
language plpgsql
security definer
set search_path = public
as $$
declare
  patient_record public.patients%rowtype;
  session_record public.sessions%rowtype;
  actor_profile public.profiles%rowtype;
  recipient_record record;
  created_row public.patient_feedback_communications%rowtype;
  actor_name text;
  cleaned_subject text;
  cleaned_body text;
  event_key text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if not public.has_tenant_role(target_tenant_id, array['admin', 'therapist', 'receptionist']) then
    raise exception 'Not allowed to send Feedback & Communication for this tenant';
  end if;

  cleaned_subject := btrim(regexp_replace(coalesce(subject_input, ''), '\s+', ' ', 'g'));
  cleaned_body := btrim(coalesce(body_input, ''));
  if cleaned_subject = '' then
    raise exception 'Enter a subject before sending.';
  end if;
  if cleaned_body = '' then
    raise exception 'Enter a message before sending.';
  end if;

  select * into patient_record
  from public.patients
  where id = target_patient_id
    and tenant_id = target_tenant_id
    and deleted_at is null;

  if patient_record.id is null then
    raise exception 'Patient not found';
  end if;

  if session_id_input is not null then
    select * into session_record
    from public.sessions
    where id = session_id_input
      and tenant_id = target_tenant_id
      and patient_id = target_patient_id
      and deleted_at is null;

    if session_record.id is null then
      raise exception 'Session not found';
    end if;

    booking_id_input := coalesce(booking_id_input, session_record.booking_id);
  end if;

  if booking_id_input is not null and not exists (
    select 1 from public.bookings
    where id = booking_id_input
      and tenant_id = target_tenant_id
      and patient_id = target_patient_id
      and deleted_at is null
  ) then
    raise exception 'Booking not found';
  end if;

  select * into actor_profile
  from public.profiles
  where id = auth.uid();

  actor_name := nullif(btrim(concat_ws(' ', actor_profile.first_name, actor_profile.last_name)), '');
  actor_name := coalesce(actor_name, nullif(btrim(actor_profile.email), ''), 'Practice staff');

  select * into recipient_record
  from public.resolve_feedback_notification_recipient(target_patient_id);

  insert into public.patient_feedback_communications (
    tenant_id,
    patient_id,
    booking_id,
    session_id,
    author_profile_id,
    author_display_name,
    subject,
    body,
    recipient_email,
    recipient_type,
    email_status,
    metadata
  )
  values (
    target_tenant_id,
    target_patient_id,
    booking_id_input,
    session_id_input,
    auth.uid(),
    actor_name,
    cleaned_subject,
    cleaned_body,
    recipient_record.recipient_email,
    recipient_record.recipient_type,
    case when recipient_record.recipient_email is null then 'not_emailed_no_email' else 'queued' end,
    jsonb_build_object('source', case when session_id_input is null then 'case_management' else 'session_workspace' end)
  )
  returning * into created_row;

  insert into public.patient_history_events (
    tenant_id,
    patient_id,
    event_type,
    event_title,
    event_body,
    source_table,
    source_id,
    is_patient_visible,
    occurred_at,
    created_by_profile_id,
    metadata
  )
  values (
    target_tenant_id,
    target_patient_id,
    'feedback_communication_sent',
    'Feedback & Communication sent: ' || cleaned_subject,
    case
      when recipient_record.recipient_email is null then 'Sent by ' || actor_name || '. Not emailed: no email on file.'
      else 'Sent by ' || actor_name || '.'
    end,
    'patient_feedback_communications',
    created_row.id,
    false,
    now(),
    auth.uid(),
    jsonb_build_object(
      'subject', cleaned_subject,
      'email_status', created_row.email_status,
      'session_id', session_id_input
    )
  );

  if recipient_record.recipient_email is not null then
    event_key := 'email-v1:feedback_communication:' || created_row.id::text;
    perform public.enqueue_workflow_event(
      target_tenant_id,
      'feedback_communication',
      'patient',
      'patient_feedback_communications',
      created_row.id,
      created_row.id,
      event_key,
      jsonb_build_object(
        'notification', 'email-v1',
        'email_kind', 'feedback_communication',
        'feedback_id', created_row.id,
        'subject', cleaned_subject
      ),
      target_patient_id,
      recipient_record.responsible_party_id,
      booking_id_input,
      session_id_input,
      null,
      null,
      null,
      auth.uid()
    );
  end if;

  return created_row;
end;
$$;

revoke all on function public.feedback_email_is_valid(text) from public, anon;
grant execute on function public.feedback_email_is_valid(text) to authenticated, service_role;

revoke all on function public.resolve_feedback_notification_recipient(uuid) from public, anon, authenticated;
grant execute on function public.resolve_feedback_notification_recipient(uuid) to service_role;

revoke all on function public.send_patient_feedback_communication(uuid, uuid, text, text, uuid, uuid) from public, anon;
grant execute on function public.send_patient_feedback_communication(uuid, uuid, text, text, uuid, uuid) to authenticated;

create or replace function public.claim_notification_outbox_events(worker_id_input text, batch_size integer default 25)
returns setof public.workflow_event_outbox
language plpgsql
security definer
set search_path = public
as $$
begin
  if worker_id_input is null or btrim(worker_id_input) = '' then
    raise exception 'Worker identifier is required';
  end if;

  return query
  with claimable as (
    select id
    from public.workflow_event_outbox
    where deleted_at is null
      and idempotency_key like 'email-v1:%'
      and event_type in (
        'booking_confirmed', 'booking_cancelled', 'booking_rescheduled', 'invoice_issued', 'statement_available',
        'practice_onboarding_invited', 'practice_staff_invited', 'feedback_communication'
      )
      and available_at <= now()
      and attempt_count < max_attempts
      and (
        processing_status in ('pending', 'scheduled', 'failed')
        or (processing_status = 'processing' and locked_at < now() - interval '15 minutes')
      )
    order by priority asc, available_at asc, created_at asc
    limit least(greatest(coalesce(batch_size, 25), 1), 100)
    for update skip locked
  )
  update public.workflow_event_outbox outbox
  set processing_status = 'processing',
      locked_at = now(),
      locked_by = worker_id_input,
      attempt_count = outbox.attempt_count + 1
  from claimable
  where outbox.id = claimable.id
  returning outbox.*;
end;
$$;

revoke all on function public.claim_notification_outbox_events(text, integer) from public, anon, authenticated;
grant execute on function public.claim_notification_outbox_events(text, integer) to service_role;

comment on table public.patient_feedback_communications is 'Patient-facing Feedback & Communication items sent from Case Management or a session.';
comment on function public.send_patient_feedback_communication(uuid, uuid, text, text, uuid, uuid) is 'Stores Feedback & Communication, writes patient history, and queues a branded patient email when a recipient address exists.';
