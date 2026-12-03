-- AlliDesk email notifications, phase 1 and 2.
--
-- This file is the migration. It is not applied by the pull request.
-- Do not run it against a live project until the steps in
-- docs/email-notifications.md have been approved.
--
-- It extends the existing communication_requests queue and workflow outbox.
-- Notification events use idempotency keys that start with email-v1:, so the
-- worker does not claim the older pending outbox rows.

alter table public.communication_requests
  add column if not exists provider_message_id text,
  add column if not exists delivery_status text,
  add column if not exists last_error text,
  add column if not exists recipient_email text,
  add column if not exists subject text,
  add column if not exists max_attempts integer not null default 5,
  add column if not exists next_retry_at timestamptz;

alter table public.communication_requests
  drop constraint if exists communication_requests_delivery_status_check,
  drop constraint if exists communication_requests_last_error_check,
  drop constraint if exists communication_requests_subject_check,
  drop constraint if exists communication_requests_recipient_email_check,
  drop constraint if exists communication_requests_max_attempts_check;

alter table public.communication_requests
  add constraint communication_requests_delivery_status_check
    check (delivery_status is null or delivery_status in ('pending', 'accepted', 'dry_run', 'failed', 'bounced', 'complained', 'delayed')),
  add constraint communication_requests_last_error_check
    check (last_error is null or char_length(last_error) <= 1000),
  add constraint communication_requests_subject_check
    check (subject is null or char_length(subject) <= 200),
  add constraint communication_requests_recipient_email_check
    check (recipient_email is null or char_length(recipient_email) <= 320),
  add constraint communication_requests_max_attempts_check
    check (max_attempts > 0);

comment on column public.communication_requests.provider_message_id is 'Provider id returned by Resend. Null in dry-run mode.';
comment on column public.communication_requests.delivery_status is 'accepted, dry_run, failed, or a later provider delivery state.';
comment on column public.communication_requests.last_error is 'Short safe send error. Do not store message bodies or clinical notes here.';

create index if not exists communication_requests_provider_message_idx
  on public.communication_requests (provider_message_id)
  where provider_message_id is not null and deleted_at is null;

create table if not exists public.practice_email_settings (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  practice_profile_id uuid references public.practice_profiles(id) on delete set null,
  appointment_booked_enabled boolean not null default true,
  appointment_reminder_enabled boolean not null default true,
  invoice_available_enabled boolean not null default true,
  statement_available_enabled boolean not null default true,
  payment_due_enabled boolean not null default true,
  reminder_offset_hours integer not null default 24,
  late_payment_first_offset_days integer not null default 3,
  late_payment_repeat_interval_days integer not null default 14,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint practice_email_settings_reminder_offset_check
    check (reminder_offset_hours between 1 and 168),
  constraint practice_email_settings_late_first_check
    check (late_payment_first_offset_days between 1 and 90),
  constraint practice_email_settings_late_repeat_check
    check (late_payment_repeat_interval_days between 1 and 90),
  constraint practice_email_settings_metadata_object_check
    check (jsonb_typeof(metadata) = 'object')
);

create unique index if not exists practice_email_settings_one_per_tenant_idx
  on public.practice_email_settings (tenant_id)
  where deleted_at is null;

drop trigger if exists practice_email_settings_set_updated_at on public.practice_email_settings;
create trigger practice_email_settings_set_updated_at
before update on public.practice_email_settings
for each row execute function public.set_updated_at();

alter table public.practice_email_settings enable row level security;

drop policy if exists "tenant members can read email settings" on public.practice_email_settings;
create policy "tenant members can read email settings"
on public.practice_email_settings
for select
to authenticated
using (
  deleted_at is null
  and (select public.is_tenant_member(tenant_id))
);

drop policy if exists "tenant admins can create email settings" on public.practice_email_settings;
create policy "tenant admins can create email settings"
on public.practice_email_settings
for insert
to authenticated
with check ((select public.has_tenant_role(tenant_id, array['admin'])));

drop policy if exists "tenant admins can update email settings" on public.practice_email_settings;
create policy "tenant admins can update email settings"
on public.practice_email_settings
for update
to authenticated
using (
  deleted_at is null
  and (select public.has_tenant_role(tenant_id, array['admin']))
)
with check ((select public.has_tenant_role(tenant_id, array['admin'])));

revoke all on public.practice_email_settings from anon, authenticated;
grant select, insert, update on public.practice_email_settings to authenticated;
grant select, insert, update on public.practice_email_settings to service_role;

create index if not exists workflow_event_outbox_email_claim_idx
  on public.workflow_event_outbox (available_at, priority, created_at)
  where deleted_at is null
    and processing_status in ('pending', 'scheduled', 'failed', 'processing')
    and idempotency_key like 'email-v1:%';

create index if not exists workflow_scheduled_jobs_email_due_idx
  on public.workflow_scheduled_jobs (scheduled_for, priority, created_at)
  where deleted_at is null
    and status in ('scheduled', 'failed', 'processing')
    and idempotency_key like 'email-v1:%';

create or replace function public.seed_tenant_email_notification_defaults(target_tenant_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $seed$
begin
  if target_tenant_id is null then
    raise exception 'Email notification tenant is required';
  end if;

  if not exists (
    select 1 from public.tenants
    where id = target_tenant_id
      and deleted_at is null
  ) then
    return;
  end if;

  insert into public.practice_email_settings (tenant_id)
  values (target_tenant_id)
  on conflict (tenant_id) where deleted_at is null do nothing;

  insert into public.communication_templates (
    tenant_id, template_key, channel, title, message_body, automation_trigger_key, is_active, metadata
  )
  values
    (
      target_tenant_id, 'appointment_booked', 'email', 'Appointment booked',
      $body$Hello {{patient_preferred_name}},

Your appointment with {{practice_name}} is booked.

When: {{appointment_date}} at {{appointment_time}}
Therapist: {{therapist_name}}
Where: {{location_name}} ({{appointment_mode}})

{{notice}}

{{intake_prompt}}

You can view the appointment here:
{{patient_link_url}}$body$,
      'booking_confirmed', true,
      '{"system_default": true, "subject": "Your appointment is booked"}'::jsonb
    ),
    (
      target_tenant_id, 'appointment_reminder', 'email', 'Appointment reminder',
      $body$Hello {{patient_preferred_name}},

This is a reminder of your appointment with {{practice_name}}.

When: {{appointment_date}} at {{appointment_time}}
Therapist: {{therapist_name}}
Where: {{location_name}} ({{appointment_mode}})

You can view the appointment here:
{{patient_link_url}}$body$,
      'appointment_reminder', true,
      '{"system_default": true, "subject": "Reminder: your appointment is coming up"}'::jsonb
    ),
    (
      target_tenant_id, 'appointment_cancelled', 'email', 'Appointment cancelled',
      $body$Hello {{patient_preferred_name}},

Your appointment with {{practice_name}} on {{appointment_date}} at {{appointment_time}} has been cancelled.

If you still need a time, reply to this email and the practice will help you book another one.$body$,
      'booking_cancelled', true,
      '{"system_default": true, "subject": "Your appointment has been cancelled"}'::jsonb
    ),
    (
      target_tenant_id, 'invoice_available', 'email', 'Invoice available',
      $body$Hello {{patient_preferred_name}},

An invoice from {{practice_name}} is ready.

Invoice: {{invoice_number}}
Amount due: {{amount_due}}
Due date: {{due_date}}

Open your Patient Link to view it:
{{patient_link_url}}$body$,
      'invoice_issued', true,
      '{"system_default": true, "subject": "Your invoice from {{practice_name}}"}'::jsonb
    ),
    (
      target_tenant_id, 'statement_available', 'email', 'Statement available',
      $body$Hello {{patient_preferred_name}},

A statement from {{practice_name}} is ready.

{{statement_label}}

Open your Patient Link to view it:
{{patient_link_url}}$body$,
      'statement_available', true,
      '{"system_default": true, "subject": "Your statement from {{practice_name}}"}'::jsonb
    ),
    (
      target_tenant_id, 'payment_due', 'email', 'Payment due',
      $body$Hello {{patient_preferred_name}},

A payment to {{practice_name}} is still outstanding.

Invoice: {{invoice_number}}
Amount due: {{amount_due}}
Due date: {{due_date}}

Open your Patient Link to view it:
{{patient_link_url}}$body$,
      'payment_due', true,
      '{"system_default": true, "subject": "Payment reminder from {{practice_name}}"}'::jsonb
    )
  on conflict (tenant_id, template_key, channel) where deleted_at is null do nothing;
end;
$seed$;

revoke all on function public.seed_tenant_email_notification_defaults(uuid) from public, anon, authenticated, service_role;

create or replace function public.seed_tenant_email_notification_defaults_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.seed_tenant_email_notification_defaults(NEW.id);
  return NEW;
end;
$$;

drop trigger if exists tenants_seed_email_notification_defaults on public.tenants;
create trigger tenants_seed_email_notification_defaults
after insert on public.tenants
for each row execute function public.seed_tenant_email_notification_defaults_trigger();

revoke all on function public.seed_tenant_email_notification_defaults_trigger() from public, anon, authenticated, service_role;

select public.seed_tenant_email_notification_defaults(id)
from public.tenants
where deleted_at is null;

create or replace function public.enforce_booking_recipient_email()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  patient_email text;
  patient_kind text;
begin
  if NEW.deleted_at is not null or NEW.booking_status not in ('scheduled', 'confirmed') then
    return NEW;
  end if;

  if TG_OP = 'UPDATE'
    and OLD.booking_status is not distinct from NEW.booking_status
    and OLD.start_at is not distinct from NEW.start_at
    and OLD.patient_id is not distinct from NEW.patient_id then
    return NEW;
  end if;

  select p.email, p.patient_type
  into patient_email, patient_kind
  from public.patients p
  where p.id = NEW.patient_id
    and p.tenant_id = NEW.tenant_id
    and p.deleted_at is null;

  if patient_email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    return NEW;
  end if;

  if patient_kind in ('child', 'teen') and exists (
    select 1
    from public.responsible_parties rp
    where rp.patient_id = NEW.patient_id
      and rp.tenant_id = NEW.tenant_id
      and rp.deleted_at is null
      and rp.email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
      and (
        rp.is_billing_contact
        or rp.is_primary
        or coalesce(rp.relationship_to_patient, '') ~* '(guardian|parent|mother|father|caregiver)'
      )
  ) then
    return NEW;
  end if;

  raise exception 'An email address is required before this appointment can be booked. For a child or teen, a parent, guardian, or billing contact email is enough.'
    using errcode = '23514';
end;
$$;

drop trigger if exists bookings_require_recipient_email on public.bookings;
create trigger bookings_require_recipient_email
before insert or update of booking_status, start_at, patient_id
on public.bookings
for each row execute function public.enforce_booking_recipient_email();

revoke all on function public.enforce_booking_recipient_email() from public, anon, authenticated, service_role;

create or replace function public.enqueue_booking_email_notifications()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  practice_tz text;
  offset_hours integer;
  reminders_enabled boolean;
  reminder_at timestamptz;
  reminder_key text;
  event_key text;
  event_type_input text;
  new_job_id uuid;
  active_booked boolean;
  was_booked boolean;
  schedule_changed boolean;
begin
  if NEW.deleted_at is not null then
    update public.workflow_scheduled_jobs
    set status = 'cancelled',
        cancelled_at = now(),
        cancellation_reason = 'booking_deleted',
        locked_at = null,
        locked_by = null
    where tenant_id = NEW.tenant_id
      and target_entity_type = 'booking'
      and target_entity_id = NEW.id
      and job_type = 'appointment_reminder'
      and status in ('scheduled', 'failed')
      and deleted_at is null;
    return NEW;
  end if;

  active_booked := NEW.booking_status in ('scheduled', 'confirmed');
  was_booked := TG_OP = 'UPDATE' and OLD.booking_status in ('scheduled', 'confirmed');
  schedule_changed := TG_OP = 'UPDATE' and OLD.start_at is distinct from NEW.start_at;

  if NEW.booking_status = 'cancelled' and (TG_OP = 'INSERT' or OLD.booking_status is distinct from 'cancelled') then
    update public.workflow_scheduled_jobs
    set status = 'cancelled',
        cancelled_at = now(),
        cancellation_reason = 'booking_cancelled',
        locked_at = null,
        locked_by = null
    where tenant_id = NEW.tenant_id
      and target_entity_type = 'booking'
      and target_entity_id = NEW.id
      and job_type = 'appointment_reminder'
      and status in ('scheduled', 'failed')
      and deleted_at is null;

    if NEW.start_at is not null then
      event_key := 'email-v1:booking_cancelled:' || NEW.id::text || ':' || floor(extract(epoch from NEW.start_at))::bigint::text;
      perform public.enqueue_workflow_event(
        NEW.tenant_id, 'booking_cancelled', 'booking', 'bookings', null, NEW.id, event_key,
        jsonb_build_object('notification', 'email-v1', 'email_kind', 'booking_cancelled'),
        NEW.patient_id, null, NEW.id
      );
    end if;
    return NEW;
  end if;

  if was_booked and not active_booked then
    update public.workflow_scheduled_jobs
    set status = 'cancelled',
        cancelled_at = now(),
        cancellation_reason = 'booking_no_longer_scheduled',
        locked_at = null,
        locked_by = null
    where tenant_id = NEW.tenant_id
      and target_entity_type = 'booking'
      and target_entity_id = NEW.id
      and job_type = 'appointment_reminder'
      and status in ('scheduled', 'failed')
      and deleted_at is null;
    return NEW;
  end if;

  if not active_booked or NEW.start_at is null then
    return NEW;
  end if;

  if schedule_changed and was_booked then
    event_type_input := 'booking_rescheduled';
  elsif not was_booked then
    event_type_input := 'booking_confirmed';
  else
    return NEW;
  end if;

  event_key := 'email-v1:' || event_type_input || ':' || NEW.id::text || ':' || floor(extract(epoch from NEW.start_at))::bigint::text;
  perform public.enqueue_workflow_event(
    NEW.tenant_id, event_type_input, 'booking', 'bookings', null, NEW.id, event_key,
    jsonb_build_object('notification', 'email-v1', 'email_kind', event_type_input),
    NEW.patient_id, null, NEW.id
  );

  select coalesce(pp.default_time_zone, NEW.timezone, 'Africa/Johannesburg')
  into practice_tz
  from public.practice_profiles pp
  where pp.tenant_id = NEW.tenant_id
    and pp.deleted_at is null
  limit 1;
  practice_tz := coalesce(practice_tz, NEW.timezone, 'Africa/Johannesburg');

  select s.reminder_offset_hours, s.appointment_reminder_enabled
  into offset_hours, reminders_enabled
  from public.practice_email_settings s
  where s.tenant_id = NEW.tenant_id
    and s.deleted_at is null
  limit 1;
  offset_hours := coalesce(offset_hours, 24);
  reminders_enabled := coalesce(reminders_enabled, true);

  reminder_key := 'email-v1:appointment_reminder:' || NEW.id::text || ':' || floor(extract(epoch from NEW.start_at))::bigint::text;
  reminder_at := NEW.start_at - make_interval(hours => offset_hours);

  if reminders_enabled and reminder_at > now() then
    insert into public.workflow_scheduled_jobs (
      tenant_id, target_entity_type, target_entity_id, job_type, scheduled_for, timezone, status, idempotency_key
    )
    values (
      NEW.tenant_id, 'booking', NEW.id, 'appointment_reminder', reminder_at, practice_tz, 'scheduled', reminder_key
    )
    on conflict (tenant_id, idempotency_key) where deleted_at is null and status not in ('cancelled', 'superseded')
    do nothing
    returning id into new_job_id;

    if new_job_id is null then
      select id into new_job_id
      from public.workflow_scheduled_jobs
      where tenant_id = NEW.tenant_id
        and idempotency_key = reminder_key
        and deleted_at is null
        and status not in ('cancelled', 'superseded')
      limit 1;
    end if;
  end if;

  update public.workflow_scheduled_jobs
  set status = 'superseded',
      superseded_by_job_id = new_job_id,
      cancelled_at = now(),
      cancellation_reason = 'rescheduled',
      locked_at = null,
      locked_by = null
  where tenant_id = NEW.tenant_id
    and target_entity_type = 'booking'
    and target_entity_id = NEW.id
    and job_type = 'appointment_reminder'
    and status in ('scheduled', 'failed')
    and deleted_at is null
    and idempotency_key <> reminder_key;

  return NEW;
end;
$$;

drop trigger if exists bookings_enqueue_email_notifications on public.bookings;
create trigger bookings_enqueue_email_notifications
after insert or update of booking_status, start_at, patient_id, deleted_at
on public.bookings
for each row execute function public.enqueue_booking_email_notifications();

revoke all on function public.enqueue_booking_email_notifications() from public, anon, authenticated, service_role;

create or replace function public.enqueue_invoice_email_notifications()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  practice_tz text;
  first_offset integer;
  payment_enabled boolean;
  anchor_date date;
  first_at timestamptz;
  payment_key text;
begin
  if NEW.deleted_at is not null
    or NEW.balance_due <= 0
    or NEW.invoice_status in ('paid', 'cancelled', 'voided', 'written_off') then
    update public.workflow_scheduled_jobs
    set status = 'cancelled',
        cancelled_at = now(),
        cancellation_reason = 'invoice_settled',
        locked_at = null,
        locked_by = null
    where tenant_id = NEW.tenant_id
      and target_entity_type = 'invoice'
      and target_entity_id = NEW.id
      and job_type = 'payment_due'
      and status in ('scheduled', 'failed')
      and deleted_at is null;
  end if;

  if TG_OP <> 'UPDATE' or OLD.issued_at is not null or NEW.issued_at is null or NEW.deleted_at is not null then
    if TG_OP = 'UPDATE'
      and NEW.issued_at is not null
      and NEW.due_date is distinct from OLD.due_date
      and NEW.deleted_at is null
      and NEW.balance_due > 0
      and NEW.invoice_status not in ('paid', 'cancelled', 'voided', 'written_off') then
      select coalesce(pp.default_time_zone, 'Africa/Johannesburg'), coalesce(s.late_payment_first_offset_days, 3)
      into practice_tz, first_offset
      from public.practice_profiles pp
      left join public.practice_email_settings s
        on s.tenant_id = NEW.tenant_id
       and s.deleted_at is null
      where pp.tenant_id = NEW.tenant_id
        and pp.deleted_at is null
      limit 1;
      practice_tz := coalesce(practice_tz, 'Africa/Johannesburg');
      first_offset := coalesce(first_offset, 3);
      anchor_date := coalesce(NEW.due_date, (NEW.issued_at at time zone practice_tz)::date + coalesce(NEW.payment_terms_days, 7));
      first_at := ((anchor_date + first_offset)::timestamp + time '08:00') at time zone practice_tz;
      if first_at < now() then
        first_at := now();
      end if;
      update public.workflow_scheduled_jobs
      set scheduled_for = first_at,
          timezone = practice_tz
      where tenant_id = NEW.tenant_id
        and idempotency_key = 'email-v1:payment_due:' || NEW.id::text || ':1'
        and status = 'scheduled'
        and deleted_at is null;
    end if;
    return NEW;
  end if;

  perform public.enqueue_workflow_event(
    NEW.tenant_id, 'invoice_issued', 'invoice', 'invoices', null, NEW.id,
    'email-v1:invoice_issued:' || NEW.id::text,
    jsonb_build_object('notification', 'email-v1', 'email_kind', 'invoice_available'),
    NEW.patient_id, NEW.responsible_party_id, NEW.booking_id, NEW.session_id, NEW.id
  );

  select coalesce(pp.default_time_zone, 'Africa/Johannesburg')
  into practice_tz
  from public.practice_profiles pp
  where pp.tenant_id = NEW.tenant_id
    and pp.deleted_at is null
  limit 1;
  practice_tz := coalesce(practice_tz, 'Africa/Johannesburg');

  select s.late_payment_first_offset_days, s.payment_due_enabled
  into first_offset, payment_enabled
  from public.practice_email_settings s
  where s.tenant_id = NEW.tenant_id
    and s.deleted_at is null
  limit 1;
  first_offset := coalesce(first_offset, 3);
  payment_enabled := coalesce(payment_enabled, true);

  if payment_enabled and NEW.balance_due > 0 and NEW.invoice_status not in ('paid', 'cancelled', 'voided', 'written_off') then
    anchor_date := coalesce(NEW.due_date, (NEW.issued_at at time zone practice_tz)::date + coalesce(NEW.payment_terms_days, 7));
    first_at := ((anchor_date + first_offset)::timestamp + time '08:00') at time zone practice_tz;
    if first_at < now() then
      first_at := now();
    end if;
    payment_key := 'email-v1:payment_due:' || NEW.id::text || ':1';
    insert into public.workflow_scheduled_jobs (
      tenant_id, target_entity_type, target_entity_id, job_type, scheduled_for, timezone, status, idempotency_key
    )
    values (
      NEW.tenant_id, 'invoice', NEW.id, 'payment_due', first_at, practice_tz, 'scheduled', payment_key
    )
    on conflict (tenant_id, idempotency_key) where deleted_at is null and status not in ('cancelled', 'superseded')
    do nothing;
  end if;

  return NEW;
end;
$$;

drop trigger if exists invoices_enqueue_email_notifications on public.invoices;
create trigger invoices_enqueue_email_notifications
after update of invoice_status, issued_at, balance_due, due_date, deleted_at
on public.invoices
for each row execute function public.enqueue_invoice_email_notifications();

revoke all on function public.enqueue_invoice_email_notifications() from public, anon, authenticated, service_role;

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
      and event_type in ('booking_confirmed', 'booking_cancelled', 'booking_rescheduled', 'invoice_issued', 'statement_available')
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

create or replace function public.claim_notification_scheduled_jobs(worker_id_input text, batch_size integer default 25)
returns setof public.workflow_scheduled_jobs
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
    from public.workflow_scheduled_jobs
    where deleted_at is null
      and idempotency_key like 'email-v1:%'
      and job_type in ('appointment_reminder', 'payment_due', 'invoice_available', 'statement_available')
      and scheduled_for <= now()
      and (
        status = 'scheduled'
        or (status = 'failed' and (next_retry_at is null or next_retry_at <= now()))
        or (status = 'processing' and locked_at < now() - interval '15 minutes')
      )
    order by priority asc, scheduled_for asc, created_at asc
    limit least(greatest(coalesce(batch_size, 25), 1), 100)
    for update skip locked
  )
  update public.workflow_scheduled_jobs jobs
  set status = 'processing',
      locked_at = now(),
      locked_by = worker_id_input,
      attempt_count = jobs.attempt_count + 1
  from claimable
  where jobs.id = claimable.id
  returning jobs.*;
end;
$$;

create or replace function public.claim_email_communication_requests(worker_id_input text, batch_size integer default 25)
returns setof public.communication_requests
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
    from public.communication_requests
    where deleted_at is null
      and channel = 'email'
      and idempotency_key like 'request:%email-v1:%'
      and attempt_count < max_attempts
      and (scheduled_send_at is null or scheduled_send_at <= now())
      and (
        status in ('ready', 'scheduled')
        or (status = 'failed' and next_retry_at is not null and next_retry_at <= now())
        or (status = 'processing' and locked_at < now() - interval '15 minutes')
      )
    order by created_at asc
    limit least(greatest(coalesce(batch_size, 25), 1), 100)
    for update skip locked
  )
  update public.communication_requests requests
  set status = 'processing',
      locked_at = now(),
      locked_by = worker_id_input,
      attempt_count = requests.attempt_count + 1
  from claimable
  where requests.id = claimable.id
  returning requests.*;
end;
$$;

revoke all on function public.claim_notification_outbox_events(text, integer) from public, anon, authenticated;
revoke all on function public.claim_notification_scheduled_jobs(text, integer) from public, anon, authenticated;
revoke all on function public.claim_email_communication_requests(text, integer) from public, anon, authenticated;

grant execute on function public.claim_notification_outbox_events(text, integer) to service_role;
grant execute on function public.claim_notification_scheduled_jobs(text, integer) to service_role;
grant execute on function public.claim_email_communication_requests(text, integer) to service_role;

comment on table public.communication_requests is 'Outbound communication queue. The notifications worker sends ready email rows through Resend, or marks them dry_run when RESEND_API_KEY is absent.';

-- pg_cron and pg_net let the database call the worker every five minutes.
-- The scheduled command does nothing until both Vault secrets exist:
-- notifications_worker_url and notifications_worker_secret.
-- See docs/email-notifications.md. This block is safe to apply only after
-- those extensions are available; on a project without them it records a notice
-- and leaves the tables in place.
do $extensions$
begin
  begin
    create extension if not exists pg_cron with schema pg_catalog;
  exception
    when others then
      raise notice 'pg_cron was not enabled (%). Email tables are still created. See docs/email-notifications.md.', sqlerrm;
  end;

  begin
    create extension if not exists pg_net with schema extensions;
  exception
    when others then
      raise notice 'pg_net was not enabled (%). Email tables are still created. See docs/email-notifications.md.', sqlerrm;
  end;

  if exists (select 1 from pg_extension where extname = 'pg_cron')
     and exists (select 1 from pg_extension where extname = 'pg_net') then
    begin
    if exists (select 1 from cron.job where jobname = 'allidesk-notifications-worker') then
      perform cron.unschedule('allidesk-notifications-worker');
    end if;

    perform cron.schedule(
      'allidesk-notifications-worker',
      '*/5 * * * *',
      $job$
      do $invoke$
      begin
        if to_regclass('vault.decrypted_secrets') is null then
          return;
        end if;

        perform net.http_post(
          url := url_secret.decrypted_secret,
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'Authorization', 'Bearer ' || auth_secret.decrypted_secret
          ),
          body := '{"source":"pg_cron"}'::jsonb,
          timeout_milliseconds := 15000
        )
        from vault.decrypted_secrets as url_secret
        join vault.decrypted_secrets as auth_secret
          on auth_secret.name = 'notifications_worker_secret'
        where url_secret.name = 'notifications_worker_url'
          and url_secret.decrypted_secret ~ '^https://[a-z0-9]+\.supabase\.co/functions/v1/notifications-worker$'
          and length(auth_secret.decrypted_secret) > 0;
      end
      $invoke$;
      $job$
    );
    exception
      when others then
        raise notice 'Notification worker cron was not scheduled: %. See docs/email-notifications.md.', sqlerrm;
    end;
  else
    raise notice 'Notification worker cron was not scheduled because pg_cron or pg_net is unavailable.';
  end if;
end
$extensions$;
