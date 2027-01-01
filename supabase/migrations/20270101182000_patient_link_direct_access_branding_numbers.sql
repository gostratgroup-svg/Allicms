-- =============================================================================
-- MIGRATION (NOT APPLIED BY THIS PULL REQUEST)
-- File: 20270101182000_patient_link_direct_access_branding_numbers.sql
-- Apply this after 20270101181000. Do not run it from the pull request.
--
-- What it does:
-- 1. Patient Link emailed URLs carry a 32-byte token. Only the hash is stored.
-- 2. Opening a valid token creates the existing Patient Link session. Email
--    codes stay available behind practice_email_settings.patient_link_require_code
--    (default false).
-- 3. Tokens expire after 30 days. Staff can resend or switch a link off.
-- 4. Token lookups are rate-limited from request headers, not from a
--    client-supplied IP hash. Bad or expired tokens return not_found.
-- 5. Access is logged with time and a coarse user agent.
-- 6. Patients without a number receive a per-practice sequential number.
-- 7. Lookup-log rows older than 30 days are deleted by a daily cron when
--    pg_cron is available, and also during token lookups.
-- =============================================================================

alter table public.practice_email_settings
  add column if not exists patient_link_require_code boolean not null default false;

comment on column public.practice_email_settings.patient_link_require_code is
  'When true, Patient Link still asks for an emailed verification code after the link token is accepted. Default false.';

create table if not exists public.patient_link_access_tokens (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  patient_link_id uuid not null references public.patient_links(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  token_hash text not null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  last_used_at timestamptz,
  issued_reason text not null default 'email',
  created_by_profile_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint patient_link_access_tokens_hash_not_blank_check
    check (btrim(token_hash) <> ''),
  constraint patient_link_access_tokens_reason_check
    check (issued_reason in ('email', 'resend', 'copy', 'legacy')),
  constraint patient_link_access_tokens_expiry_check
    check (expires_at > created_at)
);

create unique index if not exists patient_link_access_tokens_hash_idx
  on public.patient_link_access_tokens (token_hash);

create index if not exists patient_link_access_tokens_link_idx
  on public.patient_link_access_tokens (tenant_id, patient_link_id, expires_at desc)
  where revoked_at is null;

alter table public.patient_link_access_tokens enable row level security;

revoke all on public.patient_link_access_tokens from public, anon, authenticated;

comment on table public.patient_link_access_tokens is
  'Hashed Patient Link access tokens. The raw token is returned only at issue time and is never stored.';
comment on column public.patient_link_access_tokens.token_hash is
  'SHA-256 hash of the emailed or copied access token. Plaintext tokens must never be stored.';

create table if not exists public.patient_link_token_lookup_log (
  id uuid primary key default gen_random_uuid(),
  token_hash text,
  ip_hash text not null,
  outcome text not null,
  created_at timestamptz not null default now(),
  constraint patient_link_token_lookup_log_outcome_check
    check (outcome in ('accepted', 'not_found', 'rate_limited')),
  constraint patient_link_token_lookup_log_ip_hash_check
    check (btrim(ip_hash) <> '')
);

create index if not exists patient_link_token_lookup_log_ip_idx
  on public.patient_link_token_lookup_log (ip_hash, created_at desc);

create index if not exists patient_link_token_lookup_log_token_idx
  on public.patient_link_token_lookup_log (token_hash, created_at desc)
  where token_hash is not null;

create index if not exists patient_link_token_lookup_log_created_idx
  on public.patient_link_token_lookup_log (created_at);

alter table public.patient_link_token_lookup_log enable row level security;
revoke all on public.patient_link_token_lookup_log from public, anon, authenticated;
grant select, insert, delete on public.patient_link_token_lookup_log to service_role;

comment on table public.patient_link_token_lookup_log is
  'Rate-limit log for Patient Link token lookups. Stores hashes only. Rows older than 30 days are deleted by cleanup_patient_link_token_lookup_log.';

create or replace function public.patient_link_request_ip_hash()
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  headers_text text;
  headers jsonb;
  forwarded text;
  first_ip text;
begin
  headers_text := nullif(btrim(coalesce(current_setting('request.headers', true), '')), '');
  if headers_text is null then
    return null;
  end if;

  begin
    headers := headers_text::jsonb;
  exception
    when others then
      return null;
  end;

  forwarded := coalesce(
    nullif(btrim(headers ->> 'x-forwarded-for'), ''),
    nullif(btrim(headers ->> 'cf-connecting-ip'), ''),
    nullif(btrim(headers ->> 'x-real-ip'), '')
  );
  first_ip := nullif(btrim(split_part(coalesce(forwarded, ''), ',', 1)), '');
  if first_ip is null then
    return null;
  end if;
  return public.hash_patient_link_secret(first_ip);
end;
$$;

revoke all on function public.patient_link_request_ip_hash() from public, anon, authenticated;

create or replace function public.cleanup_patient_link_token_lookup_log()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  deleted_count integer;
begin
  delete from public.patient_link_token_lookup_log
  where created_at < now() - interval '30 days';
  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

revoke all on function public.cleanup_patient_link_token_lookup_log() from public, anon, authenticated;
grant execute on function public.cleanup_patient_link_token_lookup_log() to service_role;

do $cleanup_cron$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin
      if exists (select 1 from cron.job where jobname = 'allidesk-patient-link-lookup-log-cleanup') then
        perform cron.unschedule('allidesk-patient-link-lookup-log-cleanup');
      end if;
      perform cron.schedule(
        'allidesk-patient-link-lookup-log-cleanup',
        '20 3 * * *',
        $job$select public.cleanup_patient_link_token_lookup_log();$job$
      );
    exception
      when others then
        raise notice 'Patient Link lookup log cleanup cron was not scheduled: %', sqlerrm;
    end;
  else
    raise notice 'pg_cron is unavailable. Patient Link lookup log rows older than 30 days are still deleted during token lookups.';
  end if;
end
$cleanup_cron$;

alter table public.patient_link_access_logs
  drop constraint if exists patient_link_access_logs_event_type_check;

alter table public.patient_link_access_logs
  add constraint patient_link_access_logs_event_type_check
  check (
    event_type in (
      'login',
      'logout',
      'verification_requested',
      'verification_succeeded',
      'verification_failed',
      'session_created',
      'session_expired',
      'access_revoked',
      'invoice_viewed',
      'appointment_viewed',
      'receipt_viewed',
      'document_viewed',
      'suspicious_activity',
      'link_opened',
      'link_copied',
      'link_resent',
      'link_switched_off'
    )
  );

create table if not exists public.patient_number_counters (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  prefix text not null,
  next_value integer not null default 1,
  updated_at timestamptz not null default now(),
  constraint patient_number_counters_prefix_check
    check (prefix ~ '^[A-Z]{2,4}$'),
  constraint patient_number_counters_next_value_check
    check (next_value >= 1)
);

alter table public.patient_number_counters enable row level security;
revoke all on public.patient_number_counters from public, anon, authenticated;

comment on table public.patient_number_counters is
  'Per-practice sequential patient number counter. Updated under row lock.';

create or replace function public.coarse_patient_link_user_agent(user_agent_input text)
returns text
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  ua text := lower(coalesce(user_agent_input, ''));
  browser text := 'Browser';
  device text := 'device';
begin
  if ua = '' then
    return 'Unknown device';
  end if;
  if ua like '%edg/%' then browser := 'Edge';
  elsif ua like '%chrome/%' and ua not like '%edg/%' then browser := 'Chrome';
  elsif ua like '%firefox/%' then browser := 'Firefox';
  elsif ua like '%safari/%' and ua not like '%chrome/%' then browser := 'Safari';
  end if;
  if ua like '%iphone%' or ua like '%ipad%' then device := 'iPhone or iPad';
  elsif ua like '%android%' then device := 'Android';
  elsif ua like '%mac os%' or ua like '%macintosh%' then device := 'Mac';
  elsif ua like '%windows%' then device := 'Windows';
  elsif ua like '%linux%' then device := 'Linux';
  end if;
  return browser || ' on ' || device;
end;
$$;

revoke all on function public.coarse_patient_link_user_agent(text) from public, anon, authenticated;

create or replace function public.practice_patient_number_prefix(target_tenant_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  practice_name text;
  initials text := '';
  word text;
begin
  select coalesce(nullif(btrim(pp.trading_name), ''), nullif(btrim(pp.legal_name), ''), nullif(btrim(t.practice_name), ''))
  into practice_name
  from public.tenants t
  left join public.practice_profiles pp
    on pp.tenant_id = t.id
   and pp.deleted_at is null
  where t.id = target_tenant_id
  order by pp.created_at desc nulls last
  limit 1;

  if practice_name is null then
    return 'PT';
  end if;

  for word in
    select part
    from regexp_split_to_table(practice_name, '[^A-Za-z]+') as part
    where part <> ''
  loop
    initials := initials || upper(substr(word, 1, 1));
    exit when char_length(initials) >= 4;
  end loop;

  if char_length(initials) < 2 then
    return 'PT';
  end if;
  return initials;
end;
$$;

revoke all on function public.practice_patient_number_prefix(uuid) from public, anon, authenticated;

create or replace function public.next_patient_number(target_tenant_id uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  counter_record public.patient_number_counters%rowtype;
  candidate text;
  assigned_prefix text;
begin
  if target_tenant_id is null then
    raise exception 'Patient number tenant is required';
  end if;

  insert into public.patient_number_counters (tenant_id, prefix, next_value)
  values (target_tenant_id, public.practice_patient_number_prefix(target_tenant_id), 1)
  on conflict (tenant_id) do nothing;

  select * into counter_record
  from public.patient_number_counters
  where tenant_id = target_tenant_id
  for update;

  assigned_prefix := counter_record.prefix;
  loop
    candidate := assigned_prefix || '-' || lpad(counter_record.next_value::text, 4, '0');
    counter_record.next_value := counter_record.next_value + 1;
    exit when not exists (
      select 1
      from public.patients p
      where p.tenant_id = target_tenant_id
        and p.deleted_at is null
        and lower(p.patient_number) = lower(candidate)
    );
  end loop;

  update public.patient_number_counters
  set next_value = counter_record.next_value,
      updated_at = now()
  where tenant_id = target_tenant_id;

  return candidate;
end;
$$;

revoke all on function public.next_patient_number(uuid) from public, anon, authenticated;

create or replace function public.assign_patient_number_on_insert()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if NEW.patient_number is null or btrim(NEW.patient_number) = '' then
    NEW.patient_number := public.next_patient_number(NEW.tenant_id);
  else
    NEW.patient_number := btrim(NEW.patient_number);
  end if;
  return NEW;
end;
$$;

drop trigger if exists patients_assign_patient_number on public.patients;
create trigger patients_assign_patient_number
before insert on public.patients
for each row
execute function public.assign_patient_number_on_insert();

do $$
declare
  tenant_row record;
  patient_row record;
begin
  for tenant_row in
    select distinct tenant_id
    from public.patients
    where deleted_at is null
  loop
    insert into public.patient_number_counters (tenant_id, prefix, next_value)
    values (tenant_row.tenant_id, public.practice_patient_number_prefix(tenant_row.tenant_id), 1)
    on conflict (tenant_id) do nothing;

    for patient_row in
      select id
      from public.patients
      where tenant_id = tenant_row.tenant_id
        and deleted_at is null
        and (patient_number is null or btrim(patient_number) = '')
      order by created_at asc, id asc
    loop
      update public.patients
      set patient_number = public.next_patient_number(tenant_row.tenant_id)
      where id = patient_row.id;
    end loop;
  end loop;
end;
$$;

create or replace function public.patient_link_require_code(target_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((
    select pes.patient_link_require_code
    from public.practice_email_settings pes
    where pes.tenant_id = target_tenant_id
      and pes.deleted_at is null
    limit 1
  ), false);
$$;

revoke all on function public.patient_link_require_code(uuid) from public, anon, authenticated;

create or replace function public.patient_link_branding_payload(target_tenant_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  practice_record public.practice_profiles%rowtype;
  branding_record public.practice_branding%rowtype;
  location_record public.practice_locations%rowtype;
begin
  select * into practice_record
  from public.practice_profiles
  where tenant_id = target_tenant_id
    and deleted_at is null
  order by created_at desc
  limit 1;

  select * into branding_record
  from public.practice_branding
  where tenant_id = target_tenant_id
    and deleted_at is null
  order by created_at desc
  limit 1;

  select * into location_record
  from public.practice_locations
  where tenant_id = target_tenant_id
    and deleted_at is null
    and is_active = true
  order by is_main_location desc, created_at asc
  limit 1;

  return jsonb_build_object(
    'practice', jsonb_build_object(
      'display_name', coalesce(branding_record.patient_facing_display_name, practice_record.trading_name, practice_record.legal_name, 'Practice'),
      'legal_name', practice_record.legal_name,
      'trading_name', practice_record.trading_name,
      'email', coalesce(practice_record.main_email, location_record.contact_email),
      'phone', coalesce(practice_record.main_phone, location_record.contact_phone),
      'website', practice_record.website,
      'country', practice_record.default_country,
      'location', jsonb_build_object(
        'name', location_record.location_name,
        'address_line_1', location_record.address_line_1,
        'address_line_2', location_record.address_line_2,
        'suburb', location_record.suburb,
        'city', location_record.city,
        'province', location_record.province,
        'postal_code', location_record.postal_code,
        'country', location_record.country,
        'phone', location_record.contact_phone,
        'email', location_record.contact_email
      )
    ),
    'branding', jsonb_build_object(
      'logo_url', branding_record.logo_url,
      'primary_colour', coalesce(branding_record.primary_colour, '#27156f'),
      'accent_colour', coalesce(branding_record.accent_colour, branding_record.secondary_colour, '#ff7a3d')
    ),
    'require_code', public.patient_link_require_code(target_tenant_id)
  );
end;
$$;

revoke all on function public.patient_link_branding_payload(uuid) from public, anon, authenticated;

create or replace function public.issue_patient_link_access_token(
  target_patient_link_id uuid,
  issued_reason_input text default 'email',
  lifetime_days integer default 30
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  link_record public.patient_links%rowtype;
  raw_token text;
  lifetime integer := least(greatest(coalesce(lifetime_days, 30), 1), 90);
begin
  select * into link_record
  from public.patient_links
  where id = target_patient_link_id
    and deleted_at is null
    and link_status in ('pending', 'active');

  if link_record.id is null then
    raise exception 'Patient Link is not active';
  end if;

  raw_token := encode(extensions.gen_random_bytes(32), 'hex');

  insert into public.patient_link_access_tokens (
    tenant_id, patient_link_id, patient_id, token_hash, expires_at, issued_reason, created_by_profile_id
  )
  values (
    link_record.tenant_id,
    link_record.id,
    link_record.patient_id,
    public.hash_patient_link_secret(raw_token),
    now() + make_interval(days => lifetime),
    case when issued_reason_input in ('email', 'resend', 'copy', 'legacy') then issued_reason_input else 'email' end,
    auth.uid()
  );

  update public.patient_links
  set expires_at = now() + make_interval(days => lifetime),
      updated_at = now()
  where id = link_record.id;

  return raw_token;
end;
$$;

revoke all on function public.issue_patient_link_access_token(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.issue_patient_link_access_token(uuid, text, integer) to service_role;

create or replace function public.ensure_patient_link_for_email(
  target_tenant_id uuid,
  target_patient_id uuid,
  responsible_party_id_input uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  patient_record public.patients%rowtype;
  link_record public.patient_links%rowtype;
  grant_record public.patient_link_access_grants%rowtype;
  party_record public.responsible_parties%rowtype;
  generated_identifier text;
  generated_credential text;
  grant_type text;
  destination_email text;
  raw_token text;
begin
  if target_tenant_id is null or target_patient_id is null then
    raise exception 'Patient Link tenant and patient are required';
  end if;

  select p.*
  into patient_record
  from public.patients p
  where p.id = target_patient_id
    and p.tenant_id = target_tenant_id
    and p.deleted_at is null;

  if patient_record.id is null then
    raise exception 'Patient not found';
  end if;

  select pl.*
  into link_record
  from public.patient_links pl
  where pl.patient_id = patient_record.id
    and pl.tenant_id = patient_record.tenant_id
    and pl.deleted_at is null
    and pl.link_status in ('pending', 'active')
  order by pl.created_at desc
  limit 1;

  if link_record.id is null then
    generated_identifier := encode(extensions.gen_random_bytes(24), 'hex');
    generated_credential := encode(extensions.gen_random_bytes(32), 'hex');

    insert into public.patient_links (
      tenant_id,
      patient_id,
      link_token,
      public_identifier,
      credential_hash,
      link_status,
      requires_intake,
      expires_at
    )
    values (
      patient_record.tenant_id,
      patient_record.id,
      generated_identifier,
      generated_identifier,
      public.hash_patient_link_secret(generated_credential),
      'active',
      patient_record.intake_completed_at is null,
      now() + interval '30 days'
    )
    returning * into link_record;

    insert into public.patient_link_workflow_events (
      tenant_id, patient_link_id, patient_id, event_type, event_status, idempotency_key, payload
    )
    values (
      link_record.tenant_id, link_record.id, link_record.patient_id, 'patient_link_created', 'ready',
      'patient_link:' || link_record.id::text || ':created:v1',
      jsonb_build_object('source', 'ensure_patient_link_for_email')
    )
    on conflict do nothing;
  elsif link_record.link_status = 'pending' then
    update public.patient_links
    set link_status = 'active', updated_at = now()
    where id = link_record.id
    returning * into link_record;
  end if;

  if responsible_party_id_input is not null then
    select rp.*
    into party_record
    from public.responsible_parties rp
    where rp.id = responsible_party_id_input
      and rp.tenant_id = patient_record.tenant_id
      and rp.patient_id = patient_record.id
      and rp.deleted_at is null;

    if party_record.id is null then
      raise exception 'Responsible party not found';
    end if;
  end if;

  if party_record.id is not null then
    grant_type := case
      when patient_record.patient_type in ('child', 'teen') then 'parent_guardian'
      else 'responsible_party'
    end;
    destination_email := lower(btrim(coalesce(party_record.email, '')));
  else
    grant_type := 'patient_self';
    destination_email := lower(btrim(coalesce(patient_record.email, '')));
  end if;

  select ag.*
  into grant_record
  from public.patient_link_access_grants ag
  where ag.tenant_id = link_record.tenant_id
    and ag.patient_link_id = link_record.id
    and ag.patient_id = link_record.patient_id
    and ag.access_status = 'active'
    and ag.deleted_at is null
    and (
      (party_record.id is null and ag.responsible_party_id is null and ag.access_type = 'patient_self')
      or (party_record.id is not null and ag.responsible_party_id = party_record.id)
    )
  order by ag.created_at asc
  limit 1;

  if grant_record.id is null then
    insert into public.patient_link_access_grants (
      tenant_id,
      patient_link_id,
      patient_id,
      responsible_party_id,
      access_type,
      access_status,
      finance_visible,
      appointments_visible,
      documents_visible,
      contact_destination_hash,
      authority_confirmed_at
    )
    values (
      link_record.tenant_id,
      link_record.id,
      link_record.patient_id,
      party_record.id,
      grant_type,
      'active',
      true,
      true,
      false,
      case when destination_email <> '' then encode(extensions.digest(destination_email, 'sha256'), 'hex') else null end,
      now()
    )
    returning * into grant_record;
  end if;

  raw_token := public.issue_patient_link_access_token(link_record.id, 'email', 30);

  return jsonb_build_object(
    'patient_link_id', link_record.id,
    'public_identifier', link_record.public_identifier,
    'access_token', raw_token,
    'link_status', link_record.link_status,
    'requires_intake', link_record.requires_intake and link_record.intake_completed_at is null and patient_record.intake_completed_at is null,
    'intake_completed_at', coalesce(link_record.intake_completed_at, patient_record.intake_completed_at),
    'access_grant_id', grant_record.id,
    'expires_at', now() + interval '30 days'
  );
end;
$$;

revoke all on function public.ensure_patient_link_for_email(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.ensure_patient_link_for_email(uuid, uuid, uuid) to service_role;

create or replace function public.record_patient_link_history(
  target_tenant_id uuid,
  target_patient_id uuid,
  event_type_input text,
  event_title_input text,
  event_body_input text,
  source_id_input uuid default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.patient_history_events (
    tenant_id, patient_id, event_type, event_title, event_body,
    source_table, source_id, is_patient_visible, metadata
  )
  values (
    target_tenant_id, target_patient_id, event_type_input, event_title_input, event_body_input,
    'patient_links', source_id_input, false, '{}'::jsonb
  );
end;
$$;

revoke all on function public.record_patient_link_history(uuid, uuid, text, text, text, uuid) from public, anon, authenticated;

create or replace function public.open_patient_link_with_token(
  access_token_input text,
  user_agent_input text default null,
  ip_hash_input text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  cleaned_token text := btrim(coalesce(access_token_input, ''));
  hashed_token text;
  lookup_ip text;
  recent_lookups integer;
  token_lookups integer;
  minute_lookups integer;
  token_record public.patient_link_access_tokens%rowtype;
  link_record public.patient_links%rowtype;
  grant_record public.patient_link_access_grants%rowtype;
  tenant_record public.tenants%rowtype;
  patient_record public.patients%rowtype;
  branding jsonb;
  session_token text;
  session_record public.patient_link_sessions%rowtype;
  coarse_ua text := public.coarse_patient_link_user_agent(user_agent_input);
  not_found jsonb := jsonb_build_object('access_state', 'not_found');
begin
  -- Client-supplied ip_hash_input is ignored. The rate-limit key comes from
  -- the request headers, or from token-hash and global caps when no IP is present.
  perform public.cleanup_patient_link_token_lookup_log();
  lookup_ip := coalesce(public.patient_link_request_ip_hash(), 'unknown');

  select count(*)::integer into minute_lookups
  from public.patient_link_token_lookup_log
  where created_at > now() - interval '1 minute';

  if minute_lookups >= 200 then
    insert into public.patient_link_token_lookup_log (ip_hash, outcome)
    values (lookup_ip, 'rate_limited');
    return not_found;
  end if;

  if cleaned_token !~ '^[A-Fa-f0-9]{48}([A-Fa-f0-9]{16})?$' then
    insert into public.patient_link_token_lookup_log (ip_hash, outcome)
    values (lookup_ip, 'not_found');
    return not_found;
  end if;

  if lookup_ip <> 'unknown' then
    select count(*)::integer into recent_lookups
    from public.patient_link_token_lookup_log
    where ip_hash = lookup_ip
      and created_at > now() - interval '10 minutes';

    if recent_lookups >= 40 then
      insert into public.patient_link_token_lookup_log (ip_hash, outcome)
      values (lookup_ip, 'rate_limited');
      return not_found;
    end if;
  end if;

  hashed_token := public.hash_patient_link_secret(cleaned_token);

  select count(*)::integer into token_lookups
  from public.patient_link_token_lookup_log
  where token_hash = hashed_token
    and created_at > now() - interval '10 minutes';

  if token_lookups >= 20 then
    insert into public.patient_link_token_lookup_log (token_hash, ip_hash, outcome)
    values (hashed_token, lookup_ip, 'rate_limited');
    return not_found;
  end if;

  select * into token_record
  from public.patient_link_access_tokens
  where patient_link_access_tokens.token_hash = hashed_token
  limit 1;

  if token_record.id is null then
    insert into public.patient_link_token_lookup_log (token_hash, ip_hash, outcome)
    values (hashed_token, lookup_ip, 'not_found');
    return not_found;
  end if;

  branding := public.patient_link_branding_payload(token_record.tenant_id);

  if token_record.revoked_at is not null or token_record.expires_at <= now() then
    insert into public.patient_link_token_lookup_log (token_hash, ip_hash, outcome)
    values (hashed_token, lookup_ip, 'not_found');
    return not_found || branding;
  end if;

  select * into link_record
  from public.patient_links
  where id = token_record.patient_link_id
    and tenant_id = token_record.tenant_id
    and deleted_at is null
  limit 1;

  if link_record.id is null or link_record.link_status <> 'active' then
    insert into public.patient_link_token_lookup_log (token_hash, ip_hash, outcome)
    values (hashed_token, lookup_ip, 'not_found');
    return not_found || coalesce(branding, '{}'::jsonb);
  end if;

  select * into tenant_record
  from public.tenants
  where id = link_record.tenant_id
    and deleted_at is null
  limit 1;

  if tenant_record.id is null or tenant_record.tenant_status not in ('trial', 'active') then
    insert into public.patient_link_token_lookup_log (token_hash, ip_hash, outcome)
    values (hashed_token, lookup_ip, 'not_found');
    return not_found;
  end if;

  select * into patient_record
  from public.patients
  where id = link_record.patient_id
    and tenant_id = link_record.tenant_id
    and deleted_at is null
  limit 1;

  if patient_record.id is null or patient_record.patient_status in ('archived', 'merged') then
    insert into public.patient_link_token_lookup_log (token_hash, ip_hash, outcome)
    values (hashed_token, lookup_ip, 'not_found');
    return not_found || branding;
  end if;

  select * into grant_record
  from public.patient_link_access_grants
  where tenant_id = link_record.tenant_id
    and patient_link_id = link_record.id
    and patient_id = link_record.patient_id
    and access_status = 'active'
    and deleted_at is null
  order by created_at asc
  limit 1;

  if grant_record.id is null then
    insert into public.patient_link_token_lookup_log (token_hash, ip_hash, outcome)
    values (hashed_token, lookup_ip, 'not_found');
    return not_found || branding;
  end if;

  insert into public.patient_link_token_lookup_log (token_hash, ip_hash, outcome)
  values (hashed_token, lookup_ip, 'accepted');

  update public.patient_link_access_tokens
  set last_used_at = now()
  where id = token_record.id;

  if public.patient_link_require_code(link_record.tenant_id) then
    return branding || jsonb_build_object(
      'access_state', 'verification_required',
      'public_identifier', link_record.public_identifier,
      'requires_intake', link_record.requires_intake and link_record.intake_completed_at is null and patient_record.intake_completed_at is null
    );
  end if;

  session_token := encode(extensions.gen_random_bytes(32), 'hex');

  insert into public.patient_link_sessions (
    tenant_id, patient_link_id, access_grant_id, patient_id, session_token_hash,
    user_agent, user_agent_hash, expires_at, last_activity_at
  )
  values (
    link_record.tenant_id, link_record.id, grant_record.id, link_record.patient_id,
    public.hash_patient_link_secret(session_token),
    coarse_ua,
    public.hash_patient_link_secret(coarse_ua),
    now() + interval '60 minutes',
    now()
  )
  returning * into session_record;

  update public.patient_links
  set last_accessed_at = now()
  where id = link_record.id;

  insert into public.patient_link_access_logs (
    tenant_id, patient_link_id, access_grant_id, session_id, patient_id,
    event_type, event_status, user_agent_hash, metadata
  )
  values (
    link_record.tenant_id, link_record.id, grant_record.id, session_record.id, link_record.patient_id,
    'link_opened', 'success', session_record.user_agent_hash,
    jsonb_build_object('user_agent', coarse_ua, 'opened_at', now())
  );

  perform public.record_patient_link_history(
    link_record.tenant_id,
    link_record.patient_id,
    'patient_link_opened',
    'Patient Link opened',
    'Opened ' || coarse_ua || '.',
    link_record.id
  );

  return branding || jsonb_build_object(
    'access_state', 'active',
    'public_identifier', link_record.public_identifier,
    'session_token', session_token,
    'session_expires_at', session_record.expires_at,
    'requires_intake', link_record.requires_intake and link_record.intake_completed_at is null and patient_record.intake_completed_at is null
  );
end;
$$;

revoke all on function public.open_patient_link_with_token(text, text, text) from public;
grant execute on function public.open_patient_link_with_token(text, text, text) to anon, authenticated;

comment on function public.open_patient_link_with_token(text, text, text) is
  'Opens a Patient Link from a hashed access token. Ignores client-supplied ip_hash_input and rate-limits from request headers, token hash, and a global per-minute cap.';

create or replace function public.get_patient_link_public_context(target_public_identifier text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- Public identifiers are no longer a Patient Link entry key. Access starts
  -- from the hashed email token through open_patient_link_with_token.
  if target_public_identifier is null or btrim(target_public_identifier) = '' then
    return jsonb_build_object('access_state', 'not_found');
  end if;
  return jsonb_build_object('access_state', 'not_found');
end;
$$;

create or replace function public.get_patient_link_staff_status(target_patient_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  patient_record public.patients%rowtype;
  link_record public.patient_links%rowtype;
  active_until timestamptz;
begin
  select * into patient_record
  from public.patients
  where id = target_patient_id
    and deleted_at is null;

  if patient_record.id is null then
    raise exception 'Patient not found';
  end if;

  if not public.has_tenant_role(patient_record.tenant_id, array['admin', 'receptionist', 'therapist']) then
    raise exception 'Not allowed to manage Patient Link for this patient';
  end if;

  select * into link_record
  from public.patient_links
  where patient_id = patient_record.id
    and tenant_id = patient_record.tenant_id
    and deleted_at is null
    and link_status in ('pending', 'active', 'suspended')
  order by created_at desc
  limit 1;

  if link_record.id is null or link_record.link_status <> 'active' then
    return jsonb_build_object(
      'active', false,
      'active_until', null,
      'link_status', coalesce(link_record.link_status, 'none')
    );
  end if;

  select max(expires_at) into active_until
  from public.patient_link_access_tokens
  where patient_link_id = link_record.id
    and revoked_at is null
    and expires_at > now();

  return jsonb_build_object(
    'active', active_until is not null,
    'active_until', active_until,
    'link_status', link_record.link_status,
    'patient_link_id', link_record.id
  );
end;
$$;

revoke all on function public.get_patient_link_staff_status(uuid) from public, anon;
grant execute on function public.get_patient_link_staff_status(uuid) to authenticated;

create or replace function public.staff_issue_patient_link_access(
  target_patient_id uuid,
  issued_reason_input text default 'copy'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  patient_record public.patients%rowtype;
  ensured jsonb;
  raw_token text;
  coarse_ua text := 'Practice workspace';
begin
  select * into patient_record
  from public.patients
  where id = target_patient_id
    and deleted_at is null;

  if patient_record.id is null then
    raise exception 'Patient not found';
  end if;

  if not public.has_tenant_role(patient_record.tenant_id, array['admin', 'receptionist', 'therapist']) then
    raise exception 'Not allowed to manage Patient Link for this patient';
  end if;

  -- Recreate the link if staff previously switched it off.
  update public.patient_links
  set link_status = 'replaced',
      updated_at = now()
  where patient_id = patient_record.id
    and tenant_id = patient_record.tenant_id
    and deleted_at is null
    and link_status in ('revoked', 'suspended', 'expired');

  ensured := public.ensure_patient_link_for_email(patient_record.tenant_id, patient_record.id, null);
  raw_token := ensured ->> 'access_token';

  if issued_reason_input = 'copy' then
    update public.patient_link_access_tokens
    set issued_reason = 'copy'
    where token_hash = public.hash_patient_link_secret(raw_token);
  end if;

  insert into public.patient_link_access_logs (
    tenant_id, patient_link_id, patient_id, event_type, event_status, metadata
  )
  values (
    patient_record.tenant_id,
    (ensured ->> 'patient_link_id')::uuid,
    patient_record.id,
    case when issued_reason_input = 'resend' then 'link_resent' else 'link_copied' end,
    'success',
    jsonb_build_object('user_agent', coarse_ua, 'issued_reason', issued_reason_input)
  );

  perform public.record_patient_link_history(
    patient_record.tenant_id,
    patient_record.id,
    case when issued_reason_input = 'resend' then 'patient_link_resent' else 'patient_link_copied' end,
    case when issued_reason_input = 'resend' then 'Patient Link resent' else 'Patient Link copied' end,
    case when issued_reason_input = 'resend' then 'A new Patient Link was issued for email.' else 'A new Patient Link was copied by staff.' end,
    (ensured ->> 'patient_link_id')::uuid
  );

  return jsonb_build_object(
    'ok', true,
    'access_token', raw_token,
    'patient_link_id', ensured ->> 'patient_link_id',
    'expires_at', ensured ->> 'expires_at',
    'public_identifier', ensured ->> 'public_identifier'
  );
end;
$$;

revoke all on function public.staff_issue_patient_link_access(uuid, text) from public, anon;
grant execute on function public.staff_issue_patient_link_access(uuid, text) to authenticated;

create or replace function public.staff_resend_patient_link(target_patient_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  issued jsonb;
  patient_record public.patients%rowtype;
  destination_email text;
  recipient_type text := 'patient';
  responsible_party_id uuid;
  practice_name text;
  preferred_name text;
  raw_token text;
  link_url text;
begin
  issued := public.staff_issue_patient_link_access(target_patient_id, 'resend');
  raw_token := issued ->> 'access_token';

  select * into patient_record
  from public.patients
  where id = target_patient_id
    and deleted_at is null;

  destination_email := nullif(btrim(coalesce(patient_record.email, '')), '');
  if destination_email is null then
    select rp.email, rp.id
    into destination_email, responsible_party_id
    from public.responsible_parties rp
    where rp.patient_id = patient_record.id
      and rp.tenant_id = patient_record.tenant_id
      and rp.deleted_at is null
      and nullif(btrim(coalesce(rp.email, '')), '') is not null
    order by rp.is_primary desc, rp.is_billing_contact desc, rp.created_at asc
    limit 1;
    if destination_email is not null then
      recipient_type := 'responsible_party';
    end if;
  end if;

  select coalesce(branding_record.patient_facing_display_name, practice_record.trading_name, practice_record.legal_name, 'Your practice')
  into practice_name
  from public.practice_profiles practice_record
  left join public.practice_branding branding_record
    on branding_record.tenant_id = practice_record.tenant_id
   and branding_record.deleted_at is null
  where practice_record.tenant_id = patient_record.tenant_id
    and practice_record.deleted_at is null
  order by practice_record.created_at desc
  limit 1;

  preferred_name := coalesce(nullif(btrim(patient_record.preferred_name), ''), patient_record.first_name, 'there');
  link_url := 'https://allidesk.co.za/p/' || raw_token;

  if destination_email is not null then
    insert into public.communication_requests (
      tenant_id,
      recipient_type,
      recipient_patient_id,
      recipient_responsible_party_id,
      recipient_email,
      channel,
      template_key,
      template_version,
      approved_merge_fields,
      related_patient_id,
      related_patient_link_id,
      subject,
      status,
      delivery_status,
      idempotency_key
    )
    values (
      patient_record.tenant_id,
      recipient_type,
      case when recipient_type = 'patient' then patient_record.id else null end,
      responsible_party_id,
      destination_email,
      'email',
      'patient_link_resent',
      'email-v1',
      jsonb_build_object(
        'email_kind', 'patient_link_resent',
        'patient_preferred_name', preferred_name,
        'practice_name', coalesce(practice_name, 'Your practice'),
        'patient_link_url', link_url
      ),
      patient_record.id,
      (issued ->> 'patient_link_id')::uuid,
      'Your Patient Link from ' || coalesce(practice_name, 'your practice'),
      'ready',
      'pending',
      'request:patient_link_resent:email-v1:' || gen_random_uuid()::text
    );
  end if;

  return issued || jsonb_build_object(
    'emailed', destination_email is not null,
    'missing_email', destination_email is null
  );
end;
$$;

revoke all on function public.staff_resend_patient_link(uuid) from public, anon;
grant execute on function public.staff_resend_patient_link(uuid) to authenticated;

create or replace function public.staff_revoke_patient_link(target_patient_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  patient_record public.patients%rowtype;
  link_record public.patient_links%rowtype;
begin
  select * into patient_record
  from public.patients
  where id = target_patient_id
    and deleted_at is null;

  if patient_record.id is null then
    raise exception 'Patient not found';
  end if;

  if not public.has_tenant_role(patient_record.tenant_id, array['admin', 'receptionist', 'therapist']) then
    raise exception 'Not allowed to manage Patient Link for this patient';
  end if;

  select * into link_record
  from public.patient_links
  where patient_id = patient_record.id
    and tenant_id = patient_record.tenant_id
    and deleted_at is null
    and link_status in ('pending', 'active', 'suspended')
  order by created_at desc
  limit 1;

  if link_record.id is null then
    return jsonb_build_object('ok', true, 'active', false);
  end if;

  update public.patient_link_access_tokens
  set revoked_at = now()
  where patient_link_id = link_record.id
    and revoked_at is null;

  update public.patient_link_sessions
  set session_status = 'revoked',
      revoked_at = now(),
      revocation_reason = 'staff_switched_off',
      updated_at = now()
  where patient_link_id = link_record.id
    and session_status = 'active'
    and deleted_at is null;

  update public.patient_link_access_grants
  set access_status = 'revoked',
      revoked_at = now(),
      revoked_by_profile_id = auth.uid(),
      revocation_reason = 'staff_switched_off',
      updated_at = now()
  where patient_link_id = link_record.id
    and access_status = 'active'
    and deleted_at is null;

  update public.patient_links
  set link_status = 'revoked',
      revoked_at = now(),
      updated_at = now(),
      updated_by_profile_id = auth.uid()
  where id = link_record.id;

  insert into public.patient_link_access_logs (
    tenant_id, patient_link_id, patient_id, event_type, event_status, metadata
  )
  values (
    link_record.tenant_id, link_record.id, link_record.patient_id,
    'link_switched_off', 'success',
    jsonb_build_object('user_agent', 'Practice workspace')
  );

  perform public.record_patient_link_history(
    link_record.tenant_id,
    link_record.patient_id,
    'patient_link_switched_off',
    'Patient Link switched off',
    'Staff switched off Patient Link access.',
    link_record.id
  );

  return jsonb_build_object('ok', true, 'active', false);
end;
$$;

revoke all on function public.staff_revoke_patient_link(uuid) from public, anon;
grant execute on function public.staff_revoke_patient_link(uuid) to authenticated;

-- Legacy Patient Link URLs used public_identifier =
-- encode(gen_random_bytes(24), 'hex'): 48 hex characters, 192 bits of randomness.
-- Those identifiers may open Patient Link without a code for at most 30 days
-- after this migration. Identifiers that are not 48 hex characters are not
-- granted legacy access. New emails receive a fresh 32-byte token.
insert into public.patient_link_access_tokens (
  tenant_id, patient_link_id, patient_id, token_hash, expires_at, issued_reason
)
select
  pl.tenant_id,
  pl.id,
  pl.patient_id,
  public.hash_patient_link_secret(pl.public_identifier),
  now() + interval '30 days',
  'legacy'
from public.patient_links pl
where pl.deleted_at is null
  and pl.link_status = 'active'
  and pl.public_identifier ~ '^[A-Fa-f0-9]{48}$'
  and not exists (
    select 1
    from public.patient_link_access_tokens tok
    where tok.token_hash = public.hash_patient_link_secret(pl.public_identifier)
  );

alter function public.begin_patient_link_email_challenge(text, text, text, integer)
  rename to begin_patient_link_email_challenge_with_code;

revoke all on function public.begin_patient_link_email_challenge_with_code(text, text, text, integer) from public, anon, authenticated;
grant execute on function public.begin_patient_link_email_challenge_with_code(text, text, text, integer) to service_role;

create or replace function public.begin_patient_link_email_challenge(
  target_public_identifier text,
  verification_code_input text,
  ip_hash_input text,
  expires_in_minutes integer default 10
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  link_record public.patient_links%rowtype;
begin
  select * into link_record
  from public.patient_links
  where public_identifier = target_public_identifier
    and deleted_at is null
  limit 1;

  if link_record.id is null or not public.patient_link_require_code(link_record.tenant_id) then
    return jsonb_build_object('ok', false, 'created', false);
  end if;

  return public.begin_patient_link_email_challenge_with_code(
    target_public_identifier,
    verification_code_input,
    ip_hash_input,
    expires_in_minutes
  );
end;
$$;

revoke all on function public.begin_patient_link_email_challenge(text, text, text, integer) from public, anon, authenticated;
grant execute on function public.begin_patient_link_email_challenge(text, text, text, integer) to service_role;
