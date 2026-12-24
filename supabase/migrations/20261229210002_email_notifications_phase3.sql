-- AlliDesk email notifications, phase 3.
--
-- Patient Link verification emails, server-side invoice PDFs, overdue
-- maintenance, and late-payment reminder reliability.
--
-- This file is the migration. It is not applied by the pull request.
-- Do not run it against a live project until the steps in
-- docs/email-notifications.md have been approved.
--
-- Additive only. This migration does not drop or rewrite
-- invoice_workflow_events_type_check or any invoice workflow event types
-- already present on main, including the values added by later finance
-- migrations.

create table if not exists public.patient_link_verification_request_log (
  id uuid primary key default gen_random_uuid(),
  patient_link_id uuid references public.patient_links(id) on delete set null,
  ip_hash text not null,
  outcome text not null,
  created_at timestamptz not null default now(),
  constraint patient_link_verification_request_log_ip_hash_check
    check (btrim(ip_hash) <> '' and char_length(ip_hash) <= 128),
  constraint patient_link_verification_request_log_outcome_check
    check (outcome in ('accepted', 'rate_limited', 'ignored'))
);

create index if not exists patient_link_verification_request_log_ip_idx
  on public.patient_link_verification_request_log (ip_hash, created_at desc);

create index if not exists patient_link_verification_request_log_link_idx
  on public.patient_link_verification_request_log (patient_link_id, created_at desc)
  where patient_link_id is not null;

alter table public.patient_link_verification_request_log enable row level security;

revoke all on public.patient_link_verification_request_log from public, anon, authenticated;
grant select, insert on public.patient_link_verification_request_log to service_role;

comment on table public.patient_link_verification_request_log is
  'Rate-limit log for Patient Link verification requests. Stores a hashed IP only. No verification codes.';

create or replace function public.begin_patient_link_email_challenge(
  target_public_identifier text,
  verification_code_input text,
  ip_hash_input text,
  expires_in_minutes integer default 10
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  link_record public.patient_links%rowtype;
  tenant_record public.tenants%rowtype;
  grant_record public.patient_link_access_grants%rowtype;
  salt_value text;
  challenge_record public.patient_link_verification_challenges%rowtype;
  ip_recent integer;
  link_recent integer;
  last_accepted timestamptz;
  retry_after integer := 0;
  cooldown_seconds integer := 60;
  max_per_hour_link integer := 5;
  max_per_hour_ip integer := 8;
begin
  if verification_code_input is null or verification_code_input !~ '^[0-9]{6}$' then
    raise exception 'Verification code is required';
  end if;

  if ip_hash_input is null or btrim(ip_hash_input) = '' then
    raise exception 'Request fingerprint is required';
  end if;

  select count(*)::integer into ip_recent
  from public.patient_link_verification_request_log
  where ip_hash = ip_hash_input
    and created_at > now() - interval '1 hour'
    and outcome in ('accepted', 'ignored');

  if ip_recent >= max_per_hour_ip then
    insert into public.patient_link_verification_request_log (ip_hash, outcome)
    values (ip_hash_input, 'rate_limited');
    return jsonb_build_object(
      'ok', false,
      'rate_limited', true,
      'retry_after_seconds', 3600
    );
  end if;

  select * into link_record
  from public.patient_links
  where public_identifier = target_public_identifier
    and deleted_at is null
  limit 1;

  if link_record.id is not null then
    select created_at into last_accepted
    from public.patient_link_verification_request_log
    where patient_link_id = link_record.id
      and outcome = 'accepted'
    order by created_at desc
    limit 1;

    if last_accepted is not null and last_accepted > now() - make_interval(secs => cooldown_seconds) then
      retry_after := greatest(1, ceil(extract(epoch from (last_accepted + make_interval(secs => cooldown_seconds) - now())))::integer);
      insert into public.patient_link_verification_request_log (patient_link_id, ip_hash, outcome)
      values (link_record.id, ip_hash_input, 'rate_limited');
      return jsonb_build_object(
        'ok', false,
        'rate_limited', true,
        'retry_after_seconds', retry_after
      );
    end if;

    select count(*)::integer into link_recent
    from public.patient_link_verification_request_log
    where patient_link_id = link_record.id
      and created_at > now() - interval '1 hour'
      and outcome = 'accepted';

    if link_recent >= max_per_hour_link then
      insert into public.patient_link_verification_request_log (patient_link_id, ip_hash, outcome)
      values (link_record.id, ip_hash_input, 'rate_limited');
      return jsonb_build_object(
        'ok', false,
        'rate_limited', true,
        'retry_after_seconds', 3600
      );
    end if;
  end if;

  if link_record.id is null or link_record.link_status <> 'active' then
    insert into public.patient_link_verification_request_log (ip_hash, outcome)
    values (ip_hash_input, 'ignored');
    return jsonb_build_object('ok', true, 'created', false);
  end if;

  select * into tenant_record
  from public.tenants
  where id = link_record.tenant_id
    and deleted_at is null
  limit 1;

  if tenant_record.id is null or tenant_record.tenant_status not in ('trial', 'active') then
    insert into public.patient_link_verification_request_log (patient_link_id, ip_hash, outcome)
    values (link_record.id, ip_hash_input, 'ignored');
    return jsonb_build_object('ok', true, 'created', false);
  end if;

  select * into grant_record
  from public.patient_link_access_grants
  where tenant_id = link_record.tenant_id
    and patient_link_id = link_record.id
    and patient_id = link_record.patient_id
    and access_status = 'active'
    and deleted_at is null
  order by last_used_at desc nulls last, created_at asc
  limit 1;

  if grant_record.id is null then
    insert into public.patient_link_access_logs (
      tenant_id, patient_link_id, patient_id, event_type, event_status, failure_reason
    )
    values (
      link_record.tenant_id, link_record.id, link_record.patient_id, 'verification_requested', 'blocked', 'no_active_grant'
    );
    insert into public.patient_link_verification_request_log (patient_link_id, ip_hash, outcome)
    values (link_record.id, ip_hash_input, 'ignored');
    return jsonb_build_object('ok', true, 'created', false);
  end if;

  update public.patient_link_verification_challenges
  set challenge_status = 'revoked',
      updated_at = now()
  where patient_link_id = link_record.id
    and tenant_id = link_record.tenant_id
    and challenge_status = 'pending'
    and deleted_at is null;

  salt_value := encode(extensions.gen_random_bytes(16), 'hex');

  insert into public.patient_link_verification_challenges (
    tenant_id,
    patient_link_id,
    access_grant_id,
    delivery_method,
    destination_hash,
    verification_code_hash,
    code_salt,
    expires_at,
    metadata
  )
  values (
    link_record.tenant_id,
    link_record.id,
    grant_record.id,
    'email',
    grant_record.contact_destination_hash,
    public.hash_patient_link_secret(verification_code_input, salt_value),
    salt_value,
    now() + make_interval(mins => least(greatest(coalesce(expires_in_minutes, 10), 1), 60)),
    jsonb_build_object('delivery_method', 'email', 'delivery_deferred', false)
  )
  returning * into challenge_record;

  insert into public.patient_link_access_logs (
    tenant_id, patient_link_id, access_grant_id, patient_id, event_type, event_status
  )
  values (
    link_record.tenant_id, link_record.id, grant_record.id, link_record.patient_id, 'verification_requested', 'recorded'
  );

  insert into public.patient_link_workflow_events (
    tenant_id, patient_link_id, access_grant_id, patient_id, event_type, event_status, idempotency_key, payload
  )
  values (
    link_record.tenant_id, link_record.id, grant_record.id, link_record.patient_id,
    'patient_link_verification_requested', 'ready',
    'patient_link:' || link_record.id::text || ':challenge:' || challenge_record.id::text || ':verification_requested:v3',
    jsonb_build_object('challenge_id', challenge_record.id, 'delivery_method', 'email', 'delivery_deferred', false)
  )
  on conflict (tenant_id, idempotency_key) where deleted_at is null do nothing;

  insert into public.patient_link_verification_request_log (patient_link_id, ip_hash, outcome)
  values (link_record.id, ip_hash_input, 'accepted');

  return jsonb_build_object(
    'ok', true,
    'created', true,
    'challenge_id', challenge_record.id,
    'expires_at', challenge_record.expires_at,
    'tenant_id', link_record.tenant_id,
    'patient_id', link_record.patient_id,
    'patient_link_id', link_record.id,
    'access_grant_id', grant_record.id,
    'responsible_party_id', grant_record.responsible_party_id
  );
end;
$$;

create or replace function public.revoke_patient_link_email_challenge(target_challenge_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.patient_link_verification_challenges
  set challenge_status = 'revoked',
      updated_at = now()
  where id = target_challenge_id
    and challenge_status = 'pending'
    and deleted_at is null;
end;
$$;

create or replace function public.request_patient_link_public_verification(
  target_public_identifier text,
  delivery_method_input text,
  expires_in_minutes integer default 10
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Browser clients must request a code through the patient-link-verification
  -- Edge Function. That function generates the code, stores only the hash, and
  -- emails it immediately. This public RPC no longer creates an undeliverable code.
  return jsonb_build_object(
    'requested', false,
    'use_email_delivery', true,
    'delivery_deferred', false
  );
end;
$$;

create or replace function public.maintain_overdue_invoice_collections()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  overdue_count integer := 0;
  cancelled_jobs integer := 0;
  scheduled_jobs integer := 0;
  invoice_record public.invoices%rowtype;
  practice_tz text;
  first_offset integer;
  payment_enabled boolean;
  anchor_date date;
  first_at timestamptz;
  payment_key text;
begin
  for invoice_record in
    select *
    from public.invoices
    where deleted_at is null
      and issued_at is not null
      and balance_due > 0
      and due_date is not null
      and due_date < current_date
      and invoice_status not in ('paid', 'cancelled', 'voided', 'written_off', 'draft', 'review_required', 'ready_to_confirm', 'confirmed')
  loop
    if invoice_record.invoice_status is distinct from 'overdue'
      or invoice_record.collection_status is distinct from 'overdue'
      or invoice_record.overdue_since is null then
      update public.invoices
      set invoice_status = case
            when invoice_status in ('disputed') then invoice_status
            else 'overdue'
          end,
          collection_status = case
            when collection_status in ('disputed', 'suspended', 'written_off') then collection_status
            else 'overdue'
          end,
          overdue_since = coalesce(overdue_since, due_date)
      where id = invoice_record.id;
      overdue_count := overdue_count + 1;
    end if;
  end loop;

  update public.workflow_scheduled_jobs jobs
  set status = 'cancelled',
      cancelled_at = now(),
      cancellation_reason = 'invoice_settled',
      locked_at = null,
      locked_by = null
  from public.invoices invoices
  where jobs.tenant_id = invoices.tenant_id
    and jobs.target_entity_type = 'invoice'
    and jobs.target_entity_id = invoices.id
    and jobs.job_type = 'payment_due'
    and jobs.status in ('scheduled', 'failed')
    and jobs.deleted_at is null
    and (
      invoices.deleted_at is not null
      or invoices.balance_due <= 0
      or invoices.invoice_status in ('paid', 'cancelled', 'voided', 'written_off')
    );
  get diagnostics cancelled_jobs = row_count;

  for invoice_record in
    select *
    from public.invoices
    where deleted_at is null
      and issued_at is not null
      and balance_due > 0
      and invoice_status not in ('paid', 'cancelled', 'voided', 'written_off')
  loop
    if exists (
      select 1
      from public.workflow_scheduled_jobs jobs
      where jobs.tenant_id = invoice_record.tenant_id
        and jobs.target_entity_type = 'invoice'
        and jobs.target_entity_id = invoice_record.id
        and jobs.job_type = 'payment_due'
        and jobs.status in ('scheduled', 'processing', 'failed')
        and jobs.deleted_at is null
    ) then
      continue;
    end if;

    select coalesce(pp.default_time_zone, 'Africa/Johannesburg')
    into practice_tz
    from public.practice_profiles pp
    where pp.tenant_id = invoice_record.tenant_id
      and pp.deleted_at is null
    limit 1;
    practice_tz := coalesce(practice_tz, 'Africa/Johannesburg');

    select s.late_payment_first_offset_days, s.payment_due_enabled
    into first_offset, payment_enabled
    from public.practice_email_settings s
    where s.tenant_id = invoice_record.tenant_id
      and s.deleted_at is null
    limit 1;
    first_offset := coalesce(first_offset, 3);
    payment_enabled := coalesce(payment_enabled, true);

    if not payment_enabled then
      continue;
    end if;

    anchor_date := coalesce(invoice_record.due_date, (invoice_record.issued_at at time zone practice_tz)::date + coalesce(invoice_record.payment_terms_days, 7));
    first_at := ((anchor_date + first_offset)::timestamp + time '08:00') at time zone practice_tz;
    if first_at < now() then
      first_at := now();
    end if;
    payment_key := 'email-v1:payment_due:' || invoice_record.id::text || ':1';

    insert into public.workflow_scheduled_jobs (
      tenant_id, target_entity_type, target_entity_id, job_type, scheduled_for, timezone, status, idempotency_key
    )
    values (
      invoice_record.tenant_id, 'invoice', invoice_record.id, 'payment_due', first_at, practice_tz, 'scheduled', payment_key
    )
    on conflict (tenant_id, idempotency_key) where deleted_at is null and status not in ('cancelled', 'superseded')
    do nothing;
    scheduled_jobs := scheduled_jobs + 1;
  end loop;

  return jsonb_build_object(
    'overdue_updated', overdue_count,
    'reminders_cancelled', cancelled_jobs,
    'reminders_scheduled', scheduled_jobs
  );
end;
$$;

create or replace function public.prepare_generated_invoice_pdf(target_invoice_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  invoice_record public.invoices%rowtype;
  existing_record public.document_files%rowtype;
  new_document_id uuid := gen_random_uuid();
  safe_name text;
  generated_path text;
  original_name text;
begin
  select * into invoice_record
  from public.invoices
  where id = target_invoice_id
    and deleted_at is null;

  if invoice_record.id is null or invoice_record.issued_at is null then
    raise exception 'Issued invoice not found';
  end if;

  select * into existing_record
  from public.document_files
  where tenant_id = invoice_record.tenant_id
    and invoice_id = invoice_record.id
    and document_category = 'invoice_pdf'
    and document_status = 'uploaded'
    and deleted_at is null
  order by created_at desc
  limit 1;

  if existing_record.id is not null then
    return jsonb_build_object(
      'already_exists', true,
      'document_file_id', existing_record.id,
      'bucket_id', existing_record.bucket_id,
      'object_path', existing_record.object_path,
      'original_filename', existing_record.original_filename,
      'safe_filename', existing_record.safe_filename
    );
  end if;

  original_name := 'invoice-' || coalesce(invoice_record.invoice_number, invoice_record.draft_reference, invoice_record.id::text) || '.pdf';
  safe_name := public.sanitise_storage_filename(original_name);
  generated_path := 'tenant/' || invoice_record.tenant_id::text || '/generated/invoice_pdf/' || new_document_id::text || '/' || safe_name;

  insert into public.document_files (
    id,
    tenant_id,
    patient_id,
    invoice_id,
    bucket_id,
    object_path,
    original_filename,
    safe_filename,
    content_type,
    file_size_bytes,
    document_category,
    sharing_scope,
    metadata
  )
  values (
    new_document_id,
    invoice_record.tenant_id,
    invoice_record.patient_id,
    invoice_record.id,
    'generated-documents',
    generated_path,
    original_name,
    safe_name,
    'application/pdf',
    1,
    'invoice_pdf',
    'finance',
    jsonb_build_object(
      'document_type', 'invoice_pdf',
      'invoice_id', invoice_record.id,
      'invoice_number', invoice_record.invoice_number,
      'generated_from', 'notifications_worker'
    )
  );

  return jsonb_build_object(
    'already_exists', false,
    'document_file_id', new_document_id,
    'bucket_id', 'generated-documents',
    'object_path', generated_path,
    'original_filename', original_name,
    'safe_filename', safe_name,
    'tenant_id', invoice_record.tenant_id,
    'patient_id', invoice_record.patient_id
  );
end;
$$;

create or replace function public.complete_generated_invoice_pdf(
  target_document_file_id uuid,
  file_size_bytes_input bigint
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  document_record public.document_files%rowtype;
  object_exists boolean;
begin
  select * into document_record
  from public.document_files
  where id = target_document_file_id
    and deleted_at is null
  for update;

  if document_record.id is null or document_record.document_category <> 'invoice_pdf' then
    raise exception 'Invoice PDF document not found';
  end if;

  select exists (
    select 1
    from storage.objects so
    where so.bucket_id = document_record.bucket_id
      and so.name = document_record.object_path
  )
  into object_exists;

  if not object_exists then
    raise exception 'Uploaded invoice PDF was not found';
  end if;

  update public.document_files
  set document_status = 'uploaded',
      file_size_bytes = greatest(coalesce(file_size_bytes_input, file_size_bytes), 1),
      upload_completed_at = coalesce(upload_completed_at, now())
  where id = document_record.id
  returning * into document_record;

  return jsonb_build_object(
    'document_file_id', document_record.id,
    'bucket_id', document_record.bucket_id,
    'object_path', document_record.object_path,
    'original_filename', document_record.original_filename,
    'safe_filename', document_record.safe_filename
  );
end;
$$;

-- Keep every approved lifecycle RPC already allowed on main, including
-- review resolution, voiding, and payment reversal. The only addition is
-- maintain_overdue_invoice_collections.
create or replace function public.prevent_direct_invoice_lifecycle_update()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  call_stack text := '';
  lifecycle_change boolean;
  approved_rpc_call boolean;
  approved_total_recalculation boolean;
begin
  get diagnostics call_stack = pg_context;

  lifecycle_change :=
    old.invoice_status is distinct from new.invoice_status
    or old.payment_status is distinct from new.payment_status
    or old.confirmed_at is distinct from new.confirmed_at
    or old.issued_at is distinct from new.issued_at
    or old.last_payment_at is distinct from new.last_payment_at
    or old.cancelled_at is distinct from new.cancelled_at
    or old.voided_at is distinct from new.voided_at
    or old.amount_paid is distinct from new.amount_paid
    or old.balance_due is distinct from new.balance_due;

  approved_rpc_call :=
    call_stack like '%PL/pgSQL function confirm_invoice(%'
    or call_stack like '%PL/pgSQL function issue_invoice(%'
    or call_stack like '%PL/pgSQL function recalculate_invoice_payment_balance(%'
    or call_stack like '%PL/pgSQL function apply_session_terminal_outcome(%'
    or call_stack like '%PL/pgSQL function resolve_invoice_review(%'
    or call_stack like '%PL/pgSQL function void_invoice(%'
    or call_stack like '%PL/pgSQL function reverse_payment(%'
    or call_stack like '%PL/pgSQL function maintain_overdue_invoice_collections(%';

  approved_total_recalculation :=
    old.invoice_status in ('draft', 'review_required', 'ready_to_confirm')
    and new.invoice_status = old.invoice_status
    and new.payment_status is not distinct from old.payment_status
    and new.confirmed_at is not distinct from old.confirmed_at
    and new.issued_at is not distinct from old.issued_at
    and new.last_payment_at is not distinct from old.last_payment_at
    and new.cancelled_at is not distinct from old.cancelled_at
    and new.voided_at is not distinct from old.voided_at
    and new.amount_paid is not distinct from old.amount_paid
    and new.balance_due = greatest(0, round((new.total_amount - new.amount_paid)::numeric, 2))
    and exists (
      select 1
      from public.invoice_internal_recalculation_context c
      where c.transaction_id = txid_current()
        and c.backend_pid = pg_backend_pid()
        and c.tenant_id = new.tenant_id
        and c.invoice_id = new.id
        and c.operation = 'recalculate_invoice_totals'
    );

  if lifecycle_change
    and auth.uid() is not null
    and not approved_rpc_call
    and not approved_total_recalculation
  then
    raise exception 'Invoice lifecycle changes must use approved RPCs';
  end if;

  return new;
end;
$$;

revoke all on function public.begin_patient_link_email_challenge(text, text, text, integer) from public, anon, authenticated;
revoke all on function public.revoke_patient_link_email_challenge(uuid) from public, anon, authenticated;
revoke all on function public.maintain_overdue_invoice_collections() from public, anon, authenticated;
revoke all on function public.prepare_generated_invoice_pdf(uuid) from public, anon, authenticated;
revoke all on function public.complete_generated_invoice_pdf(uuid, bigint) from public, anon, authenticated;
revoke all on function public.prevent_direct_invoice_lifecycle_update() from public, anon, authenticated;

comment on function public.prevent_direct_invoice_lifecycle_update() is
  'Blocks direct authenticated invoice lifecycle mutations. Approved lifecycle RPCs from main, including review resolution, voiding and payment reversal, remain allowed. Overdue maintenance is also allowed.';

grant execute on function public.begin_patient_link_email_challenge(text, text, text, integer) to service_role;
grant execute on function public.revoke_patient_link_email_challenge(uuid) to service_role;
grant execute on function public.maintain_overdue_invoice_collections() to service_role;
grant execute on function public.prepare_generated_invoice_pdf(uuid) to service_role;
grant execute on function public.complete_generated_invoice_pdf(uuid, bigint) to service_role;

comment on function public.begin_patient_link_email_challenge(text, text, text, integer) is
  'Service-role Patient Link challenge writer. Hashes the code, invalidates older pending codes, and applies request rate limits. Never returns the plaintext code.';
comment on function public.maintain_overdue_invoice_collections() is
  'Marks past-due unpaid invoices overdue and cancels or restores late-payment reminder jobs.';
comment on function public.prepare_generated_invoice_pdf(uuid) is
  'Returns an existing invoice PDF or creates a pending generated-documents row for the notifications worker.';
comment on function public.request_patient_link_public_verification(text, text, integer) is
  'Deprecated public verification request. Codes are issued by the patient-link-verification Edge Function.';

-- Seed the verification template for practices that already have email templates.
insert into public.communication_templates (
  tenant_id, practice_profile_id, template_key, title, channel, message_body, automation_trigger_key, metadata, is_active
)
select
  pp.tenant_id,
  pp.id,
  'patient_link_verification',
  'Patient Link verification code',
  'email',
  E'Hello,\n\nUse this code to open your Patient Link for {{practice_name}}.\n\nVerification code: {{verification_code}}\n\nThis code expires at {{code_expires_at}}. If you did not request it, you can ignore this email.',
  'patient_link_verification',
  jsonb_build_object('system_default', true, 'subject', 'Your Patient Link verification code', 'email_kind', 'patient_link_verification'),
  true
from public.practice_profiles pp
where pp.deleted_at is null
on conflict (tenant_id, template_key, channel) where deleted_at is null do nothing;

update public.communication_templates
set message_body = E'Hello {{patient_preferred_name}},\n\nAn invoice from {{practice_name}} is ready.\n\nInvoice: {{invoice_number}}\nAmount due: {{amount_due}}\nDue date: {{due_date}}\n\nThe invoice PDF is attached to this email.\n\nOpen your Patient Link to view it:\n{{patient_link_url}}'
where channel = 'email'
  and template_key = 'invoice_available'
  and deleted_at is null
  and coalesce(metadata ->> 'system_default', 'false') = 'true';

update public.communication_templates
set message_body = E'Hello {{patient_preferred_name}},\n\nA payment to {{practice_name}} is still outstanding.\n\nInvoice: {{invoice_number}}\nAmount due: {{amount_due}}\nDue date: {{due_date}}\n\nThe invoice PDF is attached to this email.\n\nOpen your Patient Link to view it:\n{{patient_link_url}}'
where channel = 'email'
  and template_key = 'payment_due'
  and deleted_at is null
  and coalesce(metadata ->> 'system_default', 'false') = 'true';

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

The invoice PDF is attached to this email.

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

The invoice PDF is attached to this email.

Open your Patient Link to view it:
{{patient_link_url}}$body$,
      'payment_due', true,
      '{"system_default": true, "subject": "Payment reminder from {{practice_name}}"}'::jsonb
    ),
    (
      target_tenant_id, 'patient_link_verification', 'email', 'Patient Link verification code',
      $body$Hello,

Use this code to open your Patient Link for {{practice_name}}.

Verification code: {{verification_code}}

This code expires at {{code_expires_at}}. If you did not request it, you can ignore this email.$body$,
      'patient_link_verification', true,
      '{"system_default": true, "subject": "Your Patient Link verification code"}'::jsonb
    )
  on conflict (tenant_id, template_key, channel) where deleted_at is null do nothing;
end;
$seed$;

revoke all on function public.seed_tenant_email_notification_defaults(uuid) from public, anon, authenticated, service_role;
