-- AlliDesk practice onboarding, steps 1-3.
-- File only. Do not apply this migration to a live Supabase project until approved.
--
-- Adds:
--   practice_onboarding (invite token hash only)
--   practice_staff_invites
--   VAT settings on billing_settings
--   Super Admin invite / resend / status
--   public token lookup
--   first-login checklist enforcement
--   booking lock until an active price list has items
--   VAT applied to new invoice lines
--   therapist profile created when a therapist user is added
--
-- Email queue writes are best-effort. If the notification tables or functions
-- are missing, practice creation still succeeds and the invite can be resent later.
--
-- Backward compatible with live main:
--   the existing 9-argument super_admin_create_tenant is not dropped or replaced.
--   bookings and therapist auto-create apply only to practices created by
--   super_admin_create_tenant_onboarding.
--   VAT stays off until a practice saves the new VAT setting.

alter table public.billing_settings
  add column if not exists vat_registered boolean not null default false,
  add column if not exists vat_percentage numeric(5, 2) not null default 15,
  add column if not exists vat_configured_at timestamptz;

alter table public.billing_settings
  drop constraint if exists billing_settings_vat_percentage_check;
alter table public.billing_settings
  add constraint billing_settings_vat_percentage_check
  check (vat_percentage >= 0 and vat_percentage <= 100);

create table if not exists public.practice_onboarding (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  admin_email text not null,
  admin_name text,
  admin_phone text,
  token_hash text,
  token_generation integer not null default 1,
  app_origin text not null default 'https://app.allidesk.co.za',
  invited_at timestamptz not null default now(),
  last_resent_at timestamptz,
  details_completed_at timestamptz,
  admin_profile_id uuid references public.profiles(id) on delete set null,
  branding_saved_at timestamptz,
  banking_saved_at timestamptz,
  vat_saved_at timestamptz,
  prices_ready_at timestamptz,
  therapist_step_done_at timestamptz,
  staff_step_done_at timestamptz,
  setup_completed_at timestamptz,
  reminder_24h_queued_at timestamptz,
  reminder_3d_queued_at timestamptz,
  reminder_7d_queued_at timestamptz,
  queue_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint practice_onboarding_admin_email_check check (admin_email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  constraint practice_onboarding_token_hash_check check (token_hash is null or token_hash ~ '^[0-9a-f]{64}$'),
  constraint practice_onboarding_origin_check check (app_origin ~ '^https://[A-Za-z0-9.-]+(?::[0-9]+)?$')
);

create unique index if not exists practice_onboarding_one_per_tenant_idx
  on public.practice_onboarding (tenant_id);

create unique index if not exists practice_onboarding_token_hash_idx
  on public.practice_onboarding (token_hash)
  where token_hash is not null;

create table if not exists public.practice_staff_invites (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  email text not null,
  full_name text not null,
  role text not null,
  token_hash text not null,
  invited_by_profile_id uuid references public.profiles(id) on delete set null,
  accepted_at timestamptz,
  accepted_profile_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint practice_staff_invites_email_check check (email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  constraint practice_staff_invites_role_check check (role in ('admin', 'therapist', 'receptionist', 'finance')),
  constraint practice_staff_invites_token_hash_check check (token_hash ~ '^[0-9a-f]{64}$'),
  constraint practice_staff_invites_name_check check (btrim(full_name) <> '')
);

create unique index if not exists practice_staff_invites_token_hash_idx
  on public.practice_staff_invites (token_hash);

create unique index if not exists practice_staff_invites_open_email_idx
  on public.practice_staff_invites (tenant_id, lower(email))
  where accepted_at is null;

alter table public.practice_onboarding enable row level security;
alter table public.practice_staff_invites enable row level security;

drop policy if exists "super admins and practice admins can read onboarding" on public.practice_onboarding;
create policy "super admins and practice admins can read onboarding"
on public.practice_onboarding
for select
to authenticated
using (
  (select public.is_super_admin())
  or (select public.has_tenant_role(tenant_id, array['admin']))
);

drop policy if exists "practice admins can read staff invites" on public.practice_staff_invites;
create policy "practice admins can read staff invites"
on public.practice_staff_invites
for select
to authenticated
using ((select public.has_tenant_role(tenant_id, array['admin'])));

revoke all on public.practice_onboarding from public, anon, authenticated;
revoke all on public.practice_staff_invites from public, anon, authenticated;
grant select on public.practice_onboarding to authenticated;
grant select on public.practice_staff_invites to authenticated;
grant select, insert, update on public.practice_onboarding to service_role;
grant select, insert, update on public.practice_staff_invites to service_role;

create trigger practice_onboarding_set_updated_at
before update on public.practice_onboarding
for each row execute function public.set_updated_at();

create trigger practice_staff_invites_set_updated_at
before update on public.practice_staff_invites
for each row execute function public.set_updated_at();

-- Existing practices are left untouched. A practice_onboarding row is created
-- only when the new Super Admin onboarding path creates a practice.

create or replace function public.hash_onboarding_token(raw_token text)
returns text
language sql
immutable
set search_path = public, extensions, pg_temp
as $$
  select encode(extensions.digest(convert_to(raw_token, 'utf8'), 'sha256'), 'hex');
$$;

create or replace function public.normalise_app_origin(origin_input text)
returns text
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  cleaned text := btrim(coalesce(origin_input, ''));
begin
  if cleaned ~ '^https://[A-Za-z0-9.-]+(?::[0-9]+)?$' then
    return cleaned;
  end if;
  raise exception 'A valid https app origin is required';
end;
$$;

create or replace function public.practice_onboarding_status(target_tenant_id uuid)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when o.id is null then 'setup_done'
    when o.setup_completed_at is not null then 'setup_done'
    when o.details_completed_at is not null then 'details_done'
    else 'invited'
  end
  from public.tenants t
  left join public.practice_onboarding o on o.tenant_id = t.id
  where t.id = target_tenant_id;
$$;

create or replace function public.tenant_has_active_price_list_items(target_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.price_lists pl
    join public.price_list_items pli on pli.price_list_id = pl.id
    where pl.tenant_id = target_tenant_id
      and pl.deleted_at is null
      and pl.is_active = true
      and pli.deleted_at is null
      and pli.is_active = true
  );
$$;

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
    )
  on conflict (tenant_id, template_key, channel) where deleted_at is null do nothing;
exception
  when undefined_table then
    null;
end;
$$;

create or replace function public.queue_onboarding_email_event(
  target_tenant_id uuid,
  event_type_input text,
  idempotency_key_input text,
  payload_input jsonb
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.seed_practice_onboarding_email_templates(target_tenant_id);
  perform public.enqueue_workflow_event(
    target_tenant_id,
    event_type_input,
    'system',
    'practice_onboarding',
    gen_random_uuid(),
    target_tenant_id,
    idempotency_key_input,
    payload_input
  );
exception
  when undefined_function or undefined_table or insufficient_privilege then
    update public.practice_onboarding
    set queue_error = 'email_queue_unavailable'
    where tenant_id = target_tenant_id;
  when others then
    update public.practice_onboarding
    set queue_error = left(SQLERRM, 300)
    where tenant_id = target_tenant_id;
end;
$$;

create or replace function public.schedule_practice_onboarding_reminders(target_tenant_id uuid, invited_at_input timestamptz)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  onboarding_id uuid;
begin
  select id into onboarding_id
  from public.practice_onboarding
  where tenant_id = target_tenant_id;

  if onboarding_id is null then
    return;
  end if;

  insert into public.workflow_scheduled_jobs (
    tenant_id, target_entity_type, target_entity_id, job_type, scheduled_for, timezone, status, idempotency_key
  )
  values
    (target_tenant_id, 'practice_onboarding', onboarding_id, 'practice_onboarding_reminder', invited_at_input + interval '24 hours', 'Africa/Johannesburg', 'scheduled', 'email-v1:practice_onboarding_reminder:' || onboarding_id::text || ':24h'),
    (target_tenant_id, 'practice_onboarding', onboarding_id, 'practice_onboarding_reminder', invited_at_input + interval '3 days', 'Africa/Johannesburg', 'scheduled', 'email-v1:practice_onboarding_reminder:' || onboarding_id::text || ':3d'),
    (target_tenant_id, 'practice_onboarding', onboarding_id, 'practice_onboarding_reminder', invited_at_input + interval '7 days', 'Africa/Johannesburg', 'scheduled', 'email-v1:practice_onboarding_reminder:' || onboarding_id::text || ':7d')
  on conflict (tenant_id, idempotency_key) where deleted_at is null and status not in ('cancelled', 'superseded') do nothing;
exception
  when undefined_table or undefined_column then
    null;
end;
$$;

create or replace function public.issue_practice_onboarding_token(target_tenant_id uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  raw_token text;
begin
  raw_token := encode(extensions.gen_random_bytes(32), 'hex');

  update public.practice_onboarding
  set token_hash = public.hash_onboarding_token(raw_token),
      token_generation = token_generation + 1,
      queue_error = null
  where tenant_id = target_tenant_id
    and details_completed_at is null;

  if not found then
    raise exception 'This practice invite is no longer open';
  end if;

  return raw_token;
end;
$$;

create or replace function public.start_practice_onboarding(
  target_tenant_id uuid,
  origin_input text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  tenant_row public.tenants%rowtype;
  raw_token text;
  resolved_origin text;
begin
  select * into tenant_row
  from public.tenants
  where id = target_tenant_id
    and deleted_at is null;

  if tenant_row.id is null then
    raise exception 'Practice not found';
  end if;

  if tenant_row.primary_contact_email is null or btrim(tenant_row.primary_contact_email) = '' then
    raise exception 'Contact email is required so the practice admin can finish setup';
  end if;

  resolved_origin := public.normalise_app_origin(origin_input);

  insert into public.practice_onboarding (
    tenant_id, admin_email, admin_name, admin_phone, app_origin, invited_at
  )
  values (
    tenant_row.id,
    lower(btrim(tenant_row.primary_contact_email)),
    tenant_row.primary_contact_name,
    tenant_row.primary_contact_phone,
    resolved_origin,
    now()
  )
  on conflict (tenant_id) do update
  set admin_email = excluded.admin_email,
      admin_name = excluded.admin_name,
      admin_phone = excluded.admin_phone,
      app_origin = excluded.app_origin
  where public.practice_onboarding.details_completed_at is null;

  raw_token := public.issue_practice_onboarding_token(tenant_row.id);

  perform public.queue_onboarding_email_event(
    tenant_row.id,
    'practice_onboarding_invited',
    'email-v1:practice_onboarding_invited:' || tenant_row.id::text || ':' || (
      select token_generation::text from public.practice_onboarding where tenant_id = tenant_row.id
    ),
    jsonb_build_object(
      'notification', 'email-v1',
      'email_kind', 'practice_onboarding_invite',
      'contact_name', coalesce(tenant_row.primary_contact_name, 'there'),
      'practice_name', coalesce(tenant_row.trading_name, tenant_row.practice_name),
      'recipient_email', lower(btrim(tenant_row.primary_contact_email)),
      'onboarding_url', resolved_origin || '/onboarding/' || raw_token
    )
  );

  perform public.schedule_practice_onboarding_reminders(tenant_row.id, now());
end;
$$;

-- Live main keeps calling the existing 9-argument super_admin_create_tenant.
-- This separate function is only used by the onboarding frontend.
create or replace function public.super_admin_create_tenant_onboarding(
  p_practice_name text,
  p_trading_name text default null,
  p_primary_contact_name text default null,
  p_primary_contact_email text default null,
  p_primary_contact_phone text default null,
  p_plan_code text default 'starter',
  p_tenant_status text default 'trial',
  p_time_zone text default 'Africa/Johannesburg',
  p_country text default 'South Africa',
  p_app_origin text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor_id uuid;
  new_tenant_id uuid;
  practice_profile_id uuid;
  plan_id uuid;
  resolved_plan_code text := coalesce(nullif(btrim(p_plan_code), ''), 'starter');
  resolved_status text := coalesce(nullif(btrim(p_tenant_status), ''), 'trial');
  resolved_time_zone text := coalesce(nullif(btrim(p_time_zone), ''), 'Africa/Johannesburg');
  resolved_country text := coalesce(nullif(btrim(p_country), ''), 'South Africa');
  trial_end timestamptz := now() + interval '30 days';
begin
  actor_id := public.require_super_admin();

  if p_practice_name is null or btrim(p_practice_name) = '' then
    raise exception 'Practice name is required';
  end if;

  if p_primary_contact_email is null or btrim(p_primary_contact_email) = '' then
    raise exception 'Contact email is required so the practice admin can finish setup';
  end if;

  if p_primary_contact_email !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Enter a valid contact email';
  end if;

  if resolved_status not in ('trial', 'active', 'suspended', 'cancelled', 'archived') then
    raise exception 'Unsupported practice status';
  end if;

  select sp.id
  into plan_id
  from public.subscription_plans sp
  where sp.plan_code = resolved_plan_code
    and sp.deleted_at is null
  limit 1;

  if plan_id is null then
    raise exception 'Subscription plan not found';
  end if;

  insert into public.tenants (
    practice_name, trading_name, primary_contact_name, primary_contact_email, primary_contact_phone,
    country, time_zone, tenant_status
  )
  values (
    btrim(p_practice_name),
    nullif(btrim(coalesce(p_trading_name, '')), ''),
    nullif(btrim(coalesce(p_primary_contact_name, '')), ''),
    lower(btrim(p_primary_contact_email)),
    nullif(btrim(coalesce(p_primary_contact_phone, '')), ''),
    resolved_country,
    resolved_time_zone,
    resolved_status
  )
  returning id into new_tenant_id;

  insert into public.tenant_subscriptions (
    tenant_id, subscription_plan_id, subscription_status, billing_cycle, trial_started_at, trial_ends_at, next_billing_date
  )
  values (
    new_tenant_id, plan_id,
    case when resolved_status = 'active' then 'active' else 'trial' end,
    'monthly', now(), trial_end, (trial_end::date)
  );

  insert into public.practice_profiles (
    tenant_id, legal_name, trading_name, main_email, main_phone,
    default_time_zone, default_country, default_currency, profile_status
  )
  values (
    new_tenant_id,
    btrim(p_practice_name),
    coalesce(nullif(btrim(coalesce(p_trading_name, '')), ''), btrim(p_practice_name)),
    lower(btrim(p_primary_contact_email)),
    nullif(btrim(coalesce(p_primary_contact_phone, '')), ''),
    resolved_time_zone, resolved_country, 'ZAR', 'draft'
  )
  returning id into practice_profile_id;

  insert into public.billing_settings (
    tenant_id, practice_profile_id, invoice_prefix, statement_prefix, payment_terms_days, metadata
  )
  values (
    new_tenant_id, practice_profile_id, 'INV', 'ST', 7,
    jsonb_build_object('billing_cycle', 'per_invoice', 'statement_schedule', 'monthly', 'monthly_statement_day', 27)
  );

  insert into public.practice_locations (
    tenant_id, practice_profile_id, location_name, location_type, country, is_main_location, is_active
  )
  values (
    new_tenant_id, practice_profile_id,
    coalesce(nullif(btrim(coalesce(p_trading_name, '')), ''), btrim(p_practice_name)),
    'practice', resolved_country, true, true
  );

  perform public.super_admin_write_audit_log(
    'practice_created',
    new_tenant_id,
    null,
    null,
    jsonb_build_object(
      'practice_name', btrim(p_practice_name),
      'plan_code', resolved_plan_code,
      'tenant_status', resolved_status,
      'time_zone', resolved_time_zone,
      'onboarding', 'invited'
    )
  );

  perform public.start_practice_onboarding(new_tenant_id, p_app_origin);

  return new_tenant_id;
end;
$$;

create or replace function public.super_admin_resend_practice_invite(
  p_tenant_id uuid,
  p_app_origin text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor_id uuid;
  onboarding_row public.practice_onboarding%rowtype;
  raw_token text;
  resolved_origin text;
begin
  actor_id := public.require_super_admin();

  select * into onboarding_row
  from public.practice_onboarding
  where tenant_id = p_tenant_id
  for update;

  if onboarding_row.id is null then
    raise exception 'This practice does not have an open onboarding invite';
  end if;

  if onboarding_row.details_completed_at is not null then
    raise exception 'Practice details are already finished';
  end if;

  resolved_origin := public.normalise_app_origin(coalesce(p_app_origin, onboarding_row.app_origin));
  raw_token := public.issue_practice_onboarding_token(p_tenant_id);

  update public.practice_onboarding
  set last_resent_at = now(),
      app_origin = resolved_origin
  where id = onboarding_row.id;

  perform public.queue_onboarding_email_event(
    p_tenant_id,
    'practice_onboarding_invited',
    'email-v1:practice_onboarding_invited:' || p_tenant_id::text || ':' || (
      select token_generation::text from public.practice_onboarding where tenant_id = p_tenant_id
    ),
    jsonb_build_object(
      'notification', 'email-v1',
      'email_kind', 'practice_onboarding_invite',
      'contact_name', coalesce(onboarding_row.admin_name, 'there'),
      'practice_name', (
        select coalesce(trading_name, practice_name) from public.tenants where id = p_tenant_id
      ),
      'recipient_email', onboarding_row.admin_email,
      'onboarding_url', resolved_origin || '/onboarding/' || raw_token
    )
  );

  perform public.super_admin_write_audit_log(
    'practice_invite_resent',
    p_tenant_id,
    null,
    null,
    jsonb_build_object('admin_email', onboarding_row.admin_email)
  );

  return jsonb_build_object('ok', true, 'resent', true);
end;
$$;

create or replace function public.super_admin_list_practice_onboarding()
returns table (
  tenant_id uuid,
  onboarding_status text,
  admin_email text,
  invited_at timestamptz,
  details_completed_at timestamptz,
  setup_completed_at timestamptz
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.require_super_admin();

  return query
  select
    t.id,
    public.practice_onboarding_status(t.id),
    o.admin_email,
    o.invited_at,
    o.details_completed_at,
    o.setup_completed_at
  from public.tenants t
  left join public.practice_onboarding o on o.tenant_id = t.id
  where t.deleted_at is null;
end;
$$;

create or replace function public.get_practice_onboarding_invite(raw_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  onboarding_row public.practice_onboarding%rowtype;
  tenant_row public.tenants%rowtype;
begin
  if raw_token is null or raw_token !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;

  select * into onboarding_row
  from public.practice_onboarding
  where token_hash = public.hash_onboarding_token(raw_token);

  if onboarding_row.id is null then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;

  if onboarding_row.details_completed_at is not null then
    return jsonb_build_object('ok', false, 'reason', 'completed');
  end if;

  select * into tenant_row from public.tenants where id = onboarding_row.tenant_id and deleted_at is null;
  if tenant_row.id is null then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;

  return jsonb_build_object(
    'ok', true,
    'practice_name', tenant_row.practice_name,
    'trading_name', tenant_row.trading_name,
    'contact_name', onboarding_row.admin_name,
    'contact_email', onboarding_row.admin_email,
    'contact_phone', onboarding_row.admin_phone
  );
end;
$$;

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
  legal_name text := nullif(btrim(coalesce(details_input->>'legal_name', '')), '');
  trading_name text := nullif(btrim(coalesce(details_input->>'trading_name', '')), '');
  registration_number text := nullif(btrim(coalesce(details_input->>'business_registration_number', '')), '');
  tax_number text := nullif(btrim(coalesce(details_input->>'tax_number', '')), '');
  vat_number text := nullif(btrim(coalesce(details_input->>'vat_number', '')), '');
  main_email text := nullif(btrim(coalesce(details_input->>'main_email', '')), '');
  main_phone text := nullif(btrim(coalesce(details_input->>'main_phone', '')), '');
  website text := nullif(btrim(coalesce(details_input->>'website', '')), '');
  address_line_1 text := nullif(btrim(coalesce(details_input->>'address_line_1', '')), '');
  address_line_2 text := nullif(btrim(coalesce(details_input->>'address_line_2', '')), '');
  suburb text := nullif(btrim(coalesce(details_input->>'suburb', '')), '');
  city text := nullif(btrim(coalesce(details_input->>'city', '')), '');
  province text := nullif(btrim(coalesce(details_input->>'province', '')), '');
  postal_code text := nullif(btrim(coalesce(details_input->>'postal_code', '')), '');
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

  if legal_name is null or trading_name is null or main_email is null or main_phone is null
     or address_line_1 is null or suburb is null or city is null or province is null or postal_code is null then
    raise exception 'Complete the required practice details';
  end if;

  if main_email !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Enter a valid practice email';
  end if;

  if website is not null and website !~* '^https?://' then
    raise exception 'Website must start with http:// or https://';
  end if;

  update public.practice_profiles
  set legal_name = legal_name,
      trading_name = trading_name,
      business_registration_number = registration_number,
      tax_number = tax_number,
      vat_number = vat_number,
      main_email = lower(main_email),
      main_phone = main_phone,
      website = website,
      profile_status = 'active'
  where tenant_id = onboarding_row.tenant_id
    and deleted_at is null;

  update public.practice_locations
  set address_line_1 = address_line_1,
      address_line_2 = address_line_2,
      suburb = suburb,
      city = city,
      province = province,
      postal_code = postal_code,
      contact_email = lower(main_email),
      contact_phone = main_phone,
      location_name = trading_name
  where tenant_id = onboarding_row.tenant_id
    and is_main_location = true
    and deleted_at is null;

  update public.tenants
  set practice_name = legal_name,
      trading_name = trading_name,
      company_registration_number = registration_number,
      vat_number = vat_number,
      primary_contact_email = onboarding_row.admin_email,
      primary_contact_phone = coalesce(onboarding_row.admin_phone, main_phone)
  where id = onboarding_row.tenant_id;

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

  return jsonb_build_object('ok', true, 'tenant_id', onboarding_row.tenant_id);
end;
$$;

create or replace function public.rotate_practice_onboarding_reminder_token(target_onboarding_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  onboarding_row public.practice_onboarding%rowtype;
  raw_token text;
begin
  select * into onboarding_row
  from public.practice_onboarding
  where id = target_onboarding_id
  for update;

  if onboarding_row.id is null or onboarding_row.details_completed_at is not null then
    return jsonb_build_object('ok', false, 'reason', 'closed');
  end if;

  raw_token := public.issue_practice_onboarding_token(onboarding_row.tenant_id);

  return jsonb_build_object(
    'ok', true,
    'tenant_id', onboarding_row.tenant_id,
    'contact_name', coalesce(onboarding_row.admin_name, 'there'),
    'recipient_email', onboarding_row.admin_email,
    'practice_name', (
      select coalesce(trading_name, practice_name) from public.tenants where id = onboarding_row.tenant_id
    ),
    'onboarding_url', onboarding_row.app_origin || '/onboarding/' || raw_token
  );
end;
$$;

create or replace function public.get_practice_setup_checklist()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  membership public.tenant_users%rowtype;
  onboarding_row public.practice_onboarding%rowtype;
  prices_ready boolean;
begin
  select * into membership
  from public.tenant_users
  where profile_id = auth.uid()
    and is_active = true
    and deleted_at is null
    and role = 'admin'
  order by created_at
  limit 1;

  if membership.id is null then
    return jsonb_build_object('required', false);
  end if;

  select * into onboarding_row
  from public.practice_onboarding
  where tenant_id = membership.tenant_id;

  if onboarding_row.id is null or onboarding_row.setup_completed_at is not null then
    return jsonb_build_object('required', false, 'tenant_id', membership.tenant_id);
  end if;

  prices_ready := public.tenant_has_active_price_list_items(membership.tenant_id);
  if prices_ready and onboarding_row.prices_ready_at is null then
    update public.practice_onboarding set prices_ready_at = now() where id = onboarding_row.id;
    onboarding_row.prices_ready_at := now();
  end if;

  return jsonb_build_object(
    'required', true,
    'tenant_id', membership.tenant_id,
    'branding_saved', onboarding_row.branding_saved_at is not null,
    'banking_saved', onboarding_row.banking_saved_at is not null,
    'vat_saved', onboarding_row.vat_saved_at is not null,
    'prices_ready', prices_ready,
    'therapist_done', onboarding_row.therapist_step_done_at is not null,
    'staff_done', onboarding_row.staff_step_done_at is not null,
    'musts_done', onboarding_row.branding_saved_at is not null
      and onboarding_row.banking_saved_at is not null
      and onboarding_row.vat_saved_at is not null
      and prices_ready
  );
end;
$$;

create or replace function public.mark_practice_setup_step(step_input text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  membership public.tenant_users%rowtype;
  onboarding_row public.practice_onboarding%rowtype;
begin
  select * into membership
  from public.tenant_users
  where profile_id = auth.uid()
    and role = 'admin'
    and is_active = true
    and deleted_at is null
  limit 1;

  if membership.id is null then
    raise exception 'Only the practice admin can update setup';
  end if;

  select * into onboarding_row
  from public.practice_onboarding
  where tenant_id = membership.tenant_id
  for update;

  if onboarding_row.id is null then
    raise exception 'Practice setup is not open';
  end if;

  if step_input = 'branding' then
    if not exists (
      select 1 from public.practice_branding
      where tenant_id = membership.tenant_id and deleted_at is null
    ) then
      raise exception 'Save branding before continuing';
    end if;
    update public.practice_onboarding set branding_saved_at = coalesce(branding_saved_at, now()) where id = onboarding_row.id;
  elsif step_input = 'banking' then
    if not exists (
      select 1
      from public.billing_settings bs
      join public.bank_accounts ba on ba.id = bs.default_bank_account_id
      where bs.tenant_id = membership.tenant_id
        and bs.deleted_at is null
        and ba.deleted_at is null
        and ba.is_active = true
        and ba.owner_type = 'tenant'
    ) then
      raise exception 'Save a practice bank account and set it as the default before continuing';
    end if;
    update public.billing_settings
    set allow_therapist_billing = true,
        allow_therapist_bank_accounts = true
    where tenant_id = membership.tenant_id
      and deleted_at is null;
    update public.practice_onboarding set banking_saved_at = coalesce(banking_saved_at, now()) where id = onboarding_row.id;
  elsif step_input = 'vat' then
    if not exists (
      select 1 from public.billing_settings
      where tenant_id = membership.tenant_id
        and deleted_at is null
        and vat_configured_at is not null
    ) then
      raise exception 'Save the VAT setting before continuing';
    end if;
    update public.practice_onboarding set vat_saved_at = coalesce(vat_saved_at, now()) where id = onboarding_row.id;
  elsif step_input = 'prices' then
    if not public.tenant_has_active_price_list_items(membership.tenant_id) then
      raise exception 'Add at least one active price list with items before continuing';
    end if;
    update public.practice_onboarding set prices_ready_at = coalesce(prices_ready_at, now()) where id = onboarding_row.id;
  elsif step_input = 'therapist' then
    update public.practice_onboarding set therapist_step_done_at = coalesce(therapist_step_done_at, now()) where id = onboarding_row.id;
  elsif step_input = 'staff' then
    update public.practice_onboarding set staff_step_done_at = coalesce(staff_step_done_at, now()) where id = onboarding_row.id;
  elsif step_input = 'finish' then
    if onboarding_row.branding_saved_at is null
       or onboarding_row.banking_saved_at is null
       or onboarding_row.vat_saved_at is null
       or not public.tenant_has_active_price_list_items(membership.tenant_id) then
      raise exception 'Finish branding, banking, VAT, and services before completing setup';
    end if;
    update public.practice_onboarding
    set setup_completed_at = now(),
        prices_ready_at = coalesce(prices_ready_at, now()),
        therapist_step_done_at = coalesce(therapist_step_done_at, now()),
        staff_step_done_at = coalesce(staff_step_done_at, now())
    where id = onboarding_row.id;
  else
    raise exception 'Unknown setup step';
  end if;

  return public.get_practice_setup_checklist();
end;
$$;

create or replace function public.save_practice_vat_setting(
  vat_registered_input boolean,
  vat_percentage_input numeric
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  membership public.tenant_users%rowtype;
begin
  select * into membership
  from public.tenant_users
  where profile_id = auth.uid()
    and role in ('admin', 'finance')
    and is_active = true
    and deleted_at is null
  limit 1;

  if membership.id is null then
    raise exception 'Only practice admin or finance can change VAT';
  end if;

  if vat_percentage_input is null or vat_percentage_input < 0 or vat_percentage_input > 100 then
    raise exception 'VAT percentage must be between 0 and 100';
  end if;

  update public.billing_settings
  set vat_registered = coalesce(vat_registered_input, false),
      vat_percentage = case when coalesce(vat_registered_input, false) then vat_percentage_input else 0 end,
      vat_configured_at = now()
  where tenant_id = membership.tenant_id
    and deleted_at is null;

  return jsonb_build_object(
    'vat_registered', coalesce(vat_registered_input, false),
    'vat_percentage', case when coalesce(vat_registered_input, false) then vat_percentage_input else 0 end
  );
end;
$$;

create or replace function public.ensure_therapist_profile_for_membership()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  profile_row public.profiles%rowtype;
begin
  if new.deleted_at is not null or new.is_active is not true or new.role <> 'therapist' then
    return new;
  end if;

  -- Existing practices keep the current therapist invite behaviour.
  if not exists (
    select 1 from public.practice_onboarding
    where tenant_id = new.tenant_id
  ) then
    return new;
  end if;

  if exists (
    select 1 from public.therapist_profiles
    where tenant_id = new.tenant_id
      and user_id = new.profile_id
      and deleted_at is null
  ) then
    return new;
  end if;

  select * into profile_row from public.profiles where id = new.profile_id;

  insert into public.therapist_profiles (tenant_id, user_id, display_name, is_active)
  values (
    new.tenant_id,
    new.profile_id,
    coalesce(nullif(btrim(concat_ws(' ', profile_row.first_name, profile_row.last_name)), ''), profile_row.email, 'Therapist'),
    true
  );

  return new;
end;
$$;

drop trigger if exists tenant_users_ensure_therapist_profile on public.tenant_users;
create trigger tenant_users_ensure_therapist_profile
after insert or update of role, is_active, deleted_at
on public.tenant_users
for each row execute function public.ensure_therapist_profile_for_membership();

create or replace function public.practice_bookings_locked(target_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.practice_onboarding
    where tenant_id = target_tenant_id
      and setup_completed_at is null
  )
  and not public.tenant_has_active_price_list_items(target_tenant_id);
$$;

create or replace function public.guard_booking_requires_price_list()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.deleted_at is not null then
    return new;
  end if;

  -- Only practices created through the new onboarding path are locked.
  if not exists (
    select 1
    from public.practice_onboarding
    where tenant_id = new.tenant_id
      and setup_completed_at is null
  ) then
    return new;
  end if;

  if not public.tenant_has_active_price_list_items(new.tenant_id) then
    raise exception 'Bookings stay locked until the practice has at least one active price list with items';
  end if;

  return new;
end;
$$;

drop trigger if exists bookings_require_price_list on public.bookings;
create trigger bookings_require_price_list
before insert or update of tenant_id, deleted_at
on public.bookings
for each row execute function public.guard_booking_requires_price_list();

create or replace function public.apply_practice_vat_to_invoice_line()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  settings_row public.billing_settings%rowtype;
begin
  if new.tax_rate is not null and new.tax_rate <> 0 then
    return new;
  end if;

  select * into settings_row
  from public.billing_settings
  where tenant_id = new.tenant_id
    and deleted_at is null
  limit 1;

  -- Practices that have not saved the new VAT setting keep the current zero tax rate.
  if settings_row.id is not null and settings_row.vat_registered and settings_row.vat_configured_at is not null then
    new.tax_rate := settings_row.vat_percentage;
  end if;

  return new;
end;
$$;

drop trigger if exists invoice_lines_apply_practice_vat on public.invoice_lines;
create trigger invoice_lines_apply_practice_vat
before insert on public.invoice_lines
for each row execute function public.apply_practice_vat_to_invoice_line();

create or replace function public.create_practice_staff_invite(
  email_input text,
  full_name_input text,
  role_input text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  membership public.tenant_users%rowtype;
  raw_token text;
  invite_id uuid;
  origin text;
begin
  select * into membership
  from public.tenant_users
  where profile_id = auth.uid()
    and role = 'admin'
    and is_active = true
    and deleted_at is null
  limit 1;

  if membership.id is null then
    raise exception 'Only the practice admin can invite staff';
  end if;

  if email_input is null or email_input !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Enter a valid staff email';
  end if;
  if full_name_input is null or btrim(full_name_input) = '' then
    raise exception 'Enter the staff member name';
  end if;
  if role_input not in ('admin', 'therapist', 'receptionist', 'finance') then
    raise exception 'Choose a staff role';
  end if;

  raw_token := encode(extensions.gen_random_bytes(32), 'hex');

  insert into public.practice_staff_invites (
    tenant_id, email, full_name, role, token_hash, invited_by_profile_id
  )
  values (
    membership.tenant_id, lower(btrim(email_input)), btrim(full_name_input), role_input,
    public.hash_onboarding_token(raw_token), auth.uid()
  )
  returning id into invite_id;

  select coalesce(app_origin, 'https://app.allidesk.co.za') into origin
  from public.practice_onboarding
  where tenant_id = membership.tenant_id;

  perform public.queue_onboarding_email_event(
    membership.tenant_id,
    'practice_staff_invited',
    'email-v1:practice_staff_invited:' || invite_id::text,
    jsonb_build_object(
      'notification', 'email-v1',
      'email_kind', 'practice_staff_invite',
      'contact_name', btrim(full_name_input),
      'practice_name', (select coalesce(trading_name, practice_name) from public.tenants where id = membership.tenant_id),
      'recipient_email', lower(btrim(email_input)),
      'staff_role', role_input,
      'onboarding_url', coalesce(origin, 'https://app.allidesk.co.za') || '/staff-invite/' || raw_token
    )
  );

  return jsonb_build_object('ok', true, 'invite_id', invite_id);
end;
$$;

create or replace function public.get_practice_staff_invite(raw_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  invite_row public.practice_staff_invites%rowtype;
begin
  if raw_token is null or raw_token !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false);
  end if;

  select * into invite_row
  from public.practice_staff_invites
  where token_hash = public.hash_onboarding_token(raw_token);

  if invite_row.id is null or invite_row.accepted_at is not null then
    return jsonb_build_object('ok', false);
  end if;

  return jsonb_build_object(
    'ok', true,
    'practice_name', (select coalesce(trading_name, practice_name) from public.tenants where id = invite_row.tenant_id),
    'full_name', invite_row.full_name,
    'email', invite_row.email,
    'role', invite_row.role
  );
end;
$$;

create or replace function public.complete_practice_staff_invite(raw_token text, profile_id_input uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  invite_row public.practice_staff_invites%rowtype;
  name_parts text[];
begin
  if raw_token is null or raw_token !~ '^[0-9a-f]{64}$' or profile_id_input is null then
    raise exception 'This staff invite is invalid';
  end if;

  select * into invite_row
  from public.practice_staff_invites
  where token_hash = public.hash_onboarding_token(raw_token)
  for update;

  if invite_row.id is null or invite_row.accepted_at is not null then
    raise exception 'This staff invite is invalid or has already been used';
  end if;

  name_parts := regexp_split_to_array(btrim(invite_row.full_name), '\s+');

  insert into public.profiles (id, first_name, last_name, email, is_super_admin)
  values (
    profile_id_input,
    nullif(name_parts[1], ''),
    nullif(array_to_string(name_parts[2:array_length(name_parts, 1)], ' '), ''),
    invite_row.email,
    false
  )
  on conflict (id) do update
  set email = excluded.email,
      deleted_at = null,
      updated_at = now();

  insert into public.tenant_users (tenant_id, profile_id, role, is_active, invited_at, activated_at)
  values (invite_row.tenant_id, profile_id_input, invite_row.role, true, invite_row.created_at, now())
  on conflict (tenant_id, profile_id) do update
  set role = excluded.role,
      is_active = true,
      deleted_at = null,
      activated_at = now();

  update public.practice_staff_invites
  set accepted_at = now(),
      accepted_profile_id = profile_id_input
  where id = invite_row.id;

  return jsonb_build_object('ok', true);
end;
$$;

-- Claim filters stay additive: existing event and job types are unchanged.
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
        'practice_onboarding_invited', 'practice_staff_invited'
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
      and job_type in (
        'appointment_reminder', 'payment_due', 'invoice_available', 'statement_available',
        'practice_onboarding_reminder'
      )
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

-- Seed onboarding templates for practices that already exist.
do $$
declare
  tenant_row record;
begin
  for tenant_row in select id from public.tenants where deleted_at is null loop
    perform public.seed_practice_onboarding_email_templates(tenant_row.id);
  end loop;
exception
  when undefined_table then
    null;
end;
$$;

revoke all on function public.hash_onboarding_token(text) from public, anon, authenticated;
revoke all on function public.issue_practice_onboarding_token(uuid) from public, anon, authenticated;
revoke all on function public.start_practice_onboarding(uuid, text) from public, anon, authenticated;
revoke all on function public.queue_onboarding_email_event(uuid, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.schedule_practice_onboarding_reminders(uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.complete_practice_onboarding_details(text, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.rotate_practice_onboarding_reminder_token(uuid) from public, anon, authenticated;
revoke all on function public.complete_practice_staff_invite(text, uuid) from public, anon, authenticated;
revoke all on function public.seed_practice_onboarding_email_templates(uuid) from public, anon, authenticated;

grant execute on function public.super_admin_create_tenant_onboarding(text, text, text, text, text, text, text, text, text, text) to authenticated, service_role;
grant execute on function public.claim_notification_outbox_events(text, integer) to service_role;
grant execute on function public.claim_notification_scheduled_jobs(text, integer) to service_role;
grant execute on function public.super_admin_resend_practice_invite(uuid, text) to authenticated, service_role;
grant execute on function public.super_admin_list_practice_onboarding() to authenticated, service_role;
grant execute on function public.get_practice_onboarding_invite(text) to anon, authenticated, service_role;
grant execute on function public.get_practice_staff_invite(text) to anon, authenticated, service_role;
grant execute on function public.get_practice_setup_checklist() to authenticated, service_role;
grant execute on function public.mark_practice_setup_step(text) to authenticated, service_role;
grant execute on function public.save_practice_vat_setting(boolean, numeric) to authenticated, service_role;
grant execute on function public.create_practice_staff_invite(text, text, text) to authenticated, service_role;
grant execute on function public.tenant_has_active_price_list_items(uuid) to authenticated, service_role;
grant execute on function public.practice_bookings_locked(uuid) to authenticated, service_role;
grant execute on function public.complete_practice_onboarding_details(text, uuid, jsonb) to service_role;
grant execute on function public.rotate_practice_onboarding_reminder_token(uuid) to service_role;
grant execute on function public.complete_practice_staff_invite(text, uuid) to service_role;
grant execute on function public.practice_onboarding_status(uuid) to authenticated, service_role;

revoke all on function public.super_admin_create_tenant_onboarding(text, text, text, text, text, text, text, text, text, text) from public, anon;
revoke all on function public.claim_notification_outbox_events(text, integer) from public, anon, authenticated;
revoke all on function public.claim_notification_scheduled_jobs(text, integer) from public, anon, authenticated;
revoke all on function public.super_admin_resend_practice_invite(uuid, text) from public, anon;
revoke all on function public.get_practice_onboarding_invite(text) from public;
revoke all on function public.get_practice_staff_invite(text) from public;
