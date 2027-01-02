-- Queue a one-time "Your AlliDesk login is ready" email after the practice
-- admin finishes onboarding step 1 and sets the first password.
-- File only. Do not apply this migration to a live Supabase project until approved.
-- Redeploy notifications-worker after this file is applied.
-- This version is later than the live ticket and platform billing migrations.
-- It keeps every existing outbox event type and only adds practice_login_ready.
-- It does not redefine tenant creation or plan mapping.

create or replace function public.seed_practice_onboarding_email_templates(target_tenant_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if target_tenant_id is null then
    return;
  end if;

  insert into public.communication_templates (
    tenant_id, template_key, channel, title, message_body, automation_trigger_key, is_active, metadata
  )
  values
    (
      target_tenant_id, 'practice_onboarding_invite', 'email', 'Finish your practice details',
      $body$Hello {{contact_name}},

{{practice_name}} has been created on AlliDesk.

Open this link to confirm the practice details and choose your admin password:
{{onboarding_url}}

This link stays valid until the practice details are finished. It can be used once.$body$,
      'practice_onboarding_invited', true,
      '{"system_default": true, "subject": "Finish setting up your AlliDesk practice"}'::jsonb
    ),
    (
      target_tenant_id, 'practice_onboarding_reminder', 'email', 'Practice details still needed',
      $body$Hello {{contact_name}},

{{practice_name}} is still waiting for its practice details.

Open this link to finish them and choose your admin password:
{{onboarding_url}}

This latest link stays valid until the details are finished.$body$,
      'practice_onboarding_reminder', true,
      '{"system_default": true, "subject": "Reminder: finish your AlliDesk practice details"}'::jsonb
    ),
    (
      target_tenant_id, 'practice_staff_invite', 'email', 'You have been invited to a practice',
      $body$Hello {{contact_name}},

You have been invited to {{practice_name}} on AlliDesk as {{staff_role}}.

Open this link to choose your password:
{{onboarding_url}}$body$,
      'practice_staff_invited', true,
      '{"system_default": true, "subject": "You have been invited to AlliDesk"}'::jsonb
    ),
    (
      target_tenant_id, 'practice_login_ready', 'email', 'Your AlliDesk login is ready',
      $body$Hello {{contact_name}},

Your password has been set and your AlliDesk account for {{practice_name}} is ready.

Log in to AlliDesk:
{{login_url}}

If this wasn't you, contact AlliDesk support.$body$,
      'practice_login_ready', true,
      '{"system_default": true, "subject": "Your AlliDesk login is ready"}'::jsonb
    )
  on conflict (tenant_id, template_key, channel) where deleted_at is null do nothing;
exception
  when undefined_table then
    null;
end;
$$;

insert into public.communication_templates (
  tenant_id, template_key, channel, title, message_body, automation_trigger_key, is_active, metadata
)
select
  tenants.id,
  'practice_login_ready',
  'email',
  'Your AlliDesk login is ready',
  $body$Hello {{contact_name}},

Your password has been set and your AlliDesk account for {{practice_name}} is ready.

Log in to AlliDesk:
{{login_url}}

If this wasn't you, contact AlliDesk support.$body$,
  'practice_login_ready',
  true,
  '{"system_default": true, "subject": "Your AlliDesk login is ready"}'::jsonb
from public.tenants
where tenants.deleted_at is null
on conflict (tenant_id, template_key, channel) where deleted_at is null do nothing;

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
      'practice_login_ready',
      'feedback_communication',
      'support_ticket_created',
      'support_ticket_replied',
      'support_ticket_resolved',
      'platform_invoice_sent'
    );
$$;

comment on function public.workflow_outbox_event_has_consumer(text, text) is
  'True when the notifications worker claims this outbox row. Domain audit copies and other event types have no consumer.';

revoke all on function public.workflow_outbox_event_has_consumer(text, text) from public, anon, authenticated;
grant execute on function public.workflow_outbox_event_has_consumer(text, text) to service_role;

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
        'practice_onboarding_invited', 'practice_staff_invited', 'practice_login_ready', 'feedback_communication',
        'support_ticket_created', 'support_ticket_replied', 'support_ticket_resolved',
        'platform_invoice_sent'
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

create or replace function public.complete_practice_onboarding_details(
  raw_token text,
  profile_id_input uuid,
  details_input jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  onboarding_row public.practice_onboarding%rowtype;
  v_legal_name text := nullif(btrim(coalesce(details_input->>'legal_name', '')), '');
  v_trading_name text := nullif(btrim(coalesce(details_input->>'trading_name', '')), '');
  v_registration_number text := nullif(btrim(coalesce(details_input->>'business_registration_number', '')), '');
  v_tax_number text := nullif(btrim(coalesce(details_input->>'tax_number', '')), '');
  v_vat_number text := nullif(btrim(coalesce(details_input->>'vat_number', '')), '');
  v_main_email text := nullif(btrim(coalesce(details_input->>'main_email', '')), '');
  v_main_phone text := nullif(btrim(coalesce(details_input->>'main_phone', '')), '');
  v_website text := nullif(btrim(coalesce(details_input->>'website', '')), '');
  v_address_line_1 text := nullif(btrim(coalesce(details_input->>'address_line_1', '')), '');
  v_address_line_2 text := nullif(btrim(coalesce(details_input->>'address_line_2', '')), '');
  v_suburb text := nullif(btrim(coalesce(details_input->>'suburb', '')), '');
  v_city text := nullif(btrim(coalesce(details_input->>'city', '')), '');
  v_province text := nullif(btrim(coalesce(details_input->>'province', '')), '');
  v_postal_code text := nullif(btrim(coalesce(details_input->>'postal_code', '')), '');
  name_parts text[];
begin
  if profile_id_input is null then
    raise exception 'Admin login is required';
  end if;

  if raw_token is null or raw_token !~ '^[0-9a-f]{64}$' then
    raise exception 'This invite link is invalid';
  end if;

  select * into onboarding_row
  from public.practice_onboarding
  where token_hash = public.hash_onboarding_token(raw_token)
  for update;

  if onboarding_row.id is null or onboarding_row.details_completed_at is not null then
    raise exception 'This invite link is invalid or has already been used';
  end if;

  if v_legal_name is null or v_trading_name is null or v_main_email is null or v_main_phone is null
     or v_address_line_1 is null or v_suburb is null or v_city is null or v_province is null or v_postal_code is null then
    raise exception 'Complete the required practice details';
  end if;

  if v_main_email !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Enter a valid practice email';
  end if;

  if v_website is not null and v_website !~* '^https?://' then
    v_website := 'https://' || v_website;
  end if;

  update public.practice_profiles p
  set legal_name = v_legal_name,
      trading_name = v_trading_name,
      business_registration_number = v_registration_number,
      tax_number = v_tax_number,
      vat_number = coalesce(v_vat_number, p.vat_number),
      main_email = lower(v_main_email),
      main_phone = v_main_phone,
      website = v_website,
      profile_status = 'active'
  where p.tenant_id = onboarding_row.tenant_id
    and p.deleted_at is null;

  update public.practice_locations l
  set address_line_1 = v_address_line_1,
      address_line_2 = v_address_line_2,
      suburb = v_suburb,
      city = v_city,
      province = v_province,
      postal_code = v_postal_code,
      contact_email = lower(v_main_email),
      contact_phone = v_main_phone,
      location_name = v_trading_name
  where l.tenant_id = onboarding_row.tenant_id
    and l.is_main_location = true
    and l.deleted_at is null;

  update public.tenants t
  set practice_name = v_legal_name,
      trading_name = v_trading_name,
      company_registration_number = v_registration_number,
      vat_number = coalesce(v_vat_number, t.vat_number),
      primary_contact_email = onboarding_row.admin_email,
      primary_contact_phone = coalesce(onboarding_row.admin_phone, v_main_phone)
  where t.id = onboarding_row.tenant_id;

  name_parts := regexp_split_to_array(btrim(coalesce(onboarding_row.admin_name, '')), '\s+');

  insert into public.profiles (id, first_name, last_name, email, phone, is_super_admin)
  values (
    profile_id_input,
    nullif(name_parts[1], ''),
    nullif(array_to_string(name_parts[2:array_length(name_parts, 1)], ' '), ''),
    onboarding_row.admin_email,
    onboarding_row.admin_phone,
    false
  )
  on conflict (id) do update
  set email = excluded.email,
      phone = coalesce(excluded.phone, public.profiles.phone),
      first_name = coalesce(public.profiles.first_name, excluded.first_name),
      last_name = coalesce(public.profiles.last_name, excluded.last_name),
      deleted_at = null,
      updated_at = now();

  insert into public.tenant_users (tenant_id, profile_id, role, is_active, invited_at, activated_at)
  values (onboarding_row.tenant_id, profile_id_input, 'admin', true, onboarding_row.invited_at, now())
  on conflict (tenant_id, profile_id) do update
  set role = 'admin',
      is_active = true,
      deleted_at = null,
      activated_at = now(),
      deactivated_at = null;

  update public.practice_onboarding
  set details_completed_at = now(),
      admin_profile_id = profile_id_input,
      token_hash = null
  where id = onboarding_row.id;

  update public.workflow_scheduled_jobs
  set status = 'cancelled',
      cancelled_at = now(),
      cancellation_reason = 'practice_details_completed'
  where tenant_id = onboarding_row.tenant_id
    and job_type = 'practice_onboarding_reminder'
    and status in ('scheduled', 'failed')
    and deleted_at is null;

  perform public.queue_onboarding_email_event(
    onboarding_row.tenant_id,
    'practice_login_ready',
    'email-v1:practice_login_ready:' || onboarding_row.tenant_id::text,
    jsonb_build_object(
      'email_kind', 'practice_login_ready',
      'recipient_email', onboarding_row.admin_email,
      'contact_name', coalesce(nullif(btrim(onboarding_row.admin_name), ''), 'there'),
      'practice_name', coalesce(v_trading_name, v_legal_name, 'Your practice'),
      'login_url', 'https://allidesk.co.za/'
    )
  );

  return jsonb_build_object('ok', true, 'tenant_id', onboarding_row.tenant_id);
end;
$$;

revoke all on function public.complete_practice_onboarding_details(text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.complete_practice_onboarding_details(text, uuid, jsonb) to service_role;
