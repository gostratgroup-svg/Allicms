-- Patient Link stays available while the patient is active.
-- File only. Do not apply this migration to a live Supabase project until approved.
-- Apply after 20270101220000.
--
-- What it does:
-- 1. New Patient Link access tokens and links have no calendar expiry.
-- 2. A null expires_at means the token or link does not expire.
-- 3. Staff can still switch a link off. Resend reuses the current working
--    token when that token can be recovered from a previous email.
-- 4. Access ends when the patient is inactive, archived, merged or deleted.
-- 5. Browser sessions still time out after idle use. Re-opening the emailed
--    link still works while the patient is active.
-- 6. Existing active, non-revoked tokens and links are backfilled to no expiry.

alter table public.patient_link_access_tokens
  alter column expires_at drop not null;

alter table public.patient_link_access_tokens
  drop constraint if exists patient_link_access_tokens_expiry_check;

alter table public.patient_link_access_tokens
  add constraint patient_link_access_tokens_expiry_check
  check (expires_at is null or expires_at > created_at);

comment on column public.patient_link_access_tokens.expires_at is
  'When null, the access token stays valid until it is revoked or the patient is no longer active.';

create or replace function public.patient_link_patient_is_open(target_patient_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.patients p
    where p.id = target_patient_id
      and p.deleted_at is null
      and p.patient_status not in ('inactive', 'archived', 'merged')
  );
$$;

revoke all on function public.patient_link_patient_is_open(uuid) from public, anon, authenticated;

create or replace function public.patient_link_token_is_current(
  token_expires_at timestamptz,
  token_revoked_at timestamptz
)
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select token_revoked_at is null
    and (token_expires_at is null or token_expires_at > now());
$$;

revoke all on function public.patient_link_token_is_current(timestamptz, timestamptz) from public, anon, authenticated;

create or replace function public.recover_patient_link_access_token(target_patient_link_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  request_row record;
  candidate text;
  hashed text;
begin
  if target_patient_link_id is null then
    return null;
  end if;

  for request_row in
    select cr.approved_merge_fields
    from public.communication_requests cr
    where cr.deleted_at is null
      and (
        cr.related_patient_link_id = target_patient_link_id
        or cr.related_patient_id = (
          select pl.patient_id from public.patient_links pl where pl.id = target_patient_link_id
        )
      )
    order by cr.created_at desc
    limit 50
  loop
    foreach candidate in array array[
      request_row.approved_merge_fields ->> 'patient_link_url',
      request_row.approved_merge_fields ->> 'patient_onboarding_url'
    ]
    loop
      candidate := substring(coalesce(candidate, '') from '/p/([A-Fa-f0-9]{48}(?:[A-Fa-f0-9]{16})?)');
      if candidate is null then
        continue;
      end if;
      hashed := public.hash_patient_link_secret(candidate);
      if exists (
        select 1
        from public.patient_link_access_tokens tok
        where tok.patient_link_id = target_patient_link_id
          and tok.token_hash = hashed
          and public.patient_link_token_is_current(tok.expires_at, tok.revoked_at)
      ) then
        return candidate;
      end if;
    end loop;
  end loop;

  return null;
end;
$$;

revoke all on function public.recover_patient_link_access_token(uuid) from public, anon, authenticated;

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
begin
  -- lifetime_days is kept so existing callers stay valid. New tokens do not expire.

  select * into link_record
  from public.patient_links
  where id = target_patient_link_id
    and deleted_at is null
    and link_status in ('pending', 'active');

  if link_record.id is null then
    raise exception 'Patient Link is not active';
  end if;

  if not public.patient_link_patient_is_open(link_record.patient_id) then
    raise exception 'Patient Link is not available for this patient';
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
    null,
    case when issued_reason_input in ('email', 'resend', 'copy', 'legacy') then issued_reason_input else 'email' end,
    auth.uid()
  );

  update public.patient_links
  set expires_at = null,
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

  if not public.patient_link_patient_is_open(patient_record.id) then
    raise exception 'Patient Link is not available for this patient';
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
      null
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
    set link_status = 'active', expires_at = null, updated_at = now()
    where id = link_record.id
    returning * into link_record;
  else
    update public.patient_links
    set expires_at = null, updated_at = now()
    where id = link_record.id
      and expires_at is not null;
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

  raw_token := public.recover_patient_link_access_token(link_record.id);
  if raw_token is null then
    raw_token := public.issue_patient_link_access_token(link_record.id, 'email', 30);
  end if;

  return jsonb_build_object(
    'patient_link_id', link_record.id,
    'public_identifier', link_record.public_identifier,
    'access_token', raw_token,
    'link_status', link_record.link_status,
    'requires_intake', link_record.requires_intake and link_record.intake_completed_at is null and patient_record.intake_completed_at is null,
    'intake_completed_at', coalesce(link_record.intake_completed_at, patient_record.intake_completed_at),
    'access_grant_id', grant_record.id,
    'expires_at', null
  );
end;
$$;

revoke all on function public.ensure_patient_link_for_email(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.ensure_patient_link_for_email(uuid, uuid, uuid) to service_role;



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

  if not public.patient_link_token_is_current(token_record.expires_at, token_record.revoked_at) then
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

  if link_record.expires_at is not null and link_record.expires_at <= now() then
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

  if patient_record.id is null or not public.patient_link_patient_is_open(patient_record.id) then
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
  'Opens a Patient Link from a hashed access token. A null token expiry means the link stays valid while the patient is active. Ignores client-supplied ip_hash_input and rate-limits from request headers, token hash, and a global per-minute cap.';

create or replace function public.get_patient_link_staff_status(target_patient_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  patient_record public.patients%rowtype;
  link_record public.patient_links%rowtype;
  has_current_token boolean;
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

  if link_record.id is null
     or link_record.link_status <> 'active'
     or not public.patient_link_patient_is_open(patient_record.id) then
    return jsonb_build_object(
      'active', false,
      'active_until', null,
      'link_status', coalesce(link_record.link_status, 'none')
    );
  end if;

  select exists (
    select 1
    from public.patient_link_access_tokens
    where patient_link_id = link_record.id
      and public.patient_link_token_is_current(expires_at, revoked_at)
  ) into has_current_token;

  return jsonb_build_object(
    'active', has_current_token,
    'active_until', null,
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

  if not public.patient_link_patient_is_open(patient_record.id) then
    raise exception 'Patient Link is not available for this patient';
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
    case when issued_reason_input = 'resend' then 'The current Patient Link was sent again.' else 'The current Patient Link was copied by staff.' end,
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

create or replace function public.patient_link_session_grant(
  target_public_identifier text,
  session_token_input text
)
returns table (
  patient_link_id uuid,
  tenant_id uuid,
  patient_id uuid,
  access_grant_id uuid,
  session_id uuid
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  link_record public.patient_links%rowtype;
  session_record public.patient_link_sessions%rowtype;
  grant_record public.patient_link_access_grants%rowtype;
begin
  if session_token_input is null or btrim(session_token_input) = '' then
    return;
  end if;

  select pl.*
  into link_record
  from public.patient_links pl
  where pl.public_identifier = target_public_identifier
    and pl.deleted_at is null
    and pl.link_status = 'active'
  limit 1;

  if link_record.id is null then
    return;
  end if;

  if link_record.expires_at is not null and link_record.expires_at <= now() then
    return;
  end if;

  if not public.patient_link_patient_is_open(link_record.patient_id) then
    return;
  end if;

  select s.*
  into session_record
  from public.patient_link_sessions s
  where s.patient_link_id = link_record.id
    and s.session_token_hash = public.hash_patient_link_secret(session_token_input)
    and s.session_status = 'active'
    and s.deleted_at is null
    and s.expires_at > now()
  limit 1;

  if session_record.id is null or session_record.access_grant_id is null then
    return;
  end if;

  select ag.*
  into grant_record
  from public.patient_link_access_grants ag
  where ag.id = session_record.access_grant_id
    and ag.tenant_id = link_record.tenant_id
    and ag.patient_link_id = link_record.id
    and ag.patient_id = link_record.patient_id
    and ag.access_status = 'active'
    and ag.deleted_at is null
  limit 1;

  if grant_record.id is null then
    return;
  end if;

  patient_link_id := link_record.id;
  tenant_id := link_record.tenant_id;
  patient_id := link_record.patient_id;
  access_grant_id := grant_record.id;
  session_id := session_record.id;
  return next;
end;
$$;

revoke all on function public.patient_link_session_grant(text, text) from public, anon, authenticated;

create or replace function public.get_patient_link_shared_documents(
  target_public_identifier text,
  session_token_input text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  link_record public.patient_links%rowtype;
  session_record public.patient_link_sessions%rowtype;
begin
  select *
  into link_record
  from public.patient_links
  where public_identifier = target_public_identifier
    and deleted_at is null
    and link_status = 'active'
  limit 1;

  if link_record.id is null then
    return jsonb_build_object('access_state', 'unavailable', 'documents', '[]'::jsonb);
  end if;

  if link_record.expires_at is not null and link_record.expires_at <= now() then
    return jsonb_build_object('access_state', 'unavailable', 'documents', '[]'::jsonb);
  end if;

  if not public.patient_link_patient_is_open(link_record.patient_id) then
    return jsonb_build_object('access_state', 'unavailable', 'documents', '[]'::jsonb);
  end if;

  select *
  into session_record
  from public.patient_link_sessions
  where patient_link_id = link_record.id
    and patient_id = link_record.patient_id
    and session_token_hash = public.hash_patient_link_secret(session_token_input)
    and session_status = 'active'
    and expires_at > now()
    and deleted_at is null
  limit 1;

  if session_record.id is null then
    return jsonb_build_object('access_state', 'expired_session', 'documents', '[]'::jsonb);
  end if;

  update public.patient_link_sessions
  set last_activity_at = now()
  where id = session_record.id;

  insert into public.patient_link_access_logs (
    tenant_id, patient_link_id, access_grant_id, session_id, patient_id, event_type, event_status, resource_type
  )
  values (
    session_record.tenant_id, session_record.patient_link_id, session_record.access_grant_id,
    session_record.id, session_record.patient_id, 'document_viewed', 'recorded', 'document_files'
  );

  return jsonb_build_object(
    'access_state', 'active',
    'documents', coalesce((
      select jsonb_agg(jsonb_build_object(
        'document_id', df.id,
        'filename', df.original_filename,
        'content_type', df.content_type,
        'file_size_bytes', df.file_size_bytes,
        'document_category', df.document_category,
        'created_at', df.created_at
      ) order by df.created_at desc)
      from public.document_files df
      where df.tenant_id = link_record.tenant_id
        and df.patient_id = link_record.patient_id
        and df.deleted_at is null
        and df.document_status = 'uploaded'
        and df.patient_link_visible = true
        and df.sharing_scope = 'patient_link'
        and df.document_category <> 'clinical_attachment'
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_patient_link_shared_documents(text, text) from public;
grant execute on function public.get_patient_link_shared_documents(text, text) to anon, authenticated;

comment on function public.get_patient_link_shared_documents(text, text) is
  'Returns Patient Link shared document metadata for a valid external Patient Link session. Does not return signed URLs.';


create or replace function public.get_patient_link_portal_data(
  target_public_identifier text,
  session_token_input text,
  selected_public_identifier text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  source_link public.patient_links%rowtype;
  selected_link public.patient_links%rowtype;
  tenant_record public.tenants%rowtype;
  session_record public.patient_link_sessions%rowtype;
  grant_record public.patient_link_access_grants%rowtype;
  selected_grant public.patient_link_access_grants%rowtype;
  patient_record public.patients%rowtype;
  practice_record public.practice_profiles%rowtype;
  branding_record public.practice_branding%rowtype;
  location_record public.practice_locations%rowtype;
  details_submitted boolean;
  onboarding_outstanding boolean;
begin
  if session_token_input is null or btrim(session_token_input) = '' then
    return jsonb_build_object('access_state', 'expired_session');
  end if;

  select * into source_link
  from public.patient_links
  where public_identifier = target_public_identifier
    and deleted_at is null
  limit 1;

  if source_link.id is null then
    return jsonb_build_object('access_state', 'invalid');
  end if;

  if not public.patient_link_patient_is_open(source_link.patient_id) then
    return jsonb_build_object('access_state', 'unavailable');
  end if;

  select * into tenant_record
  from public.tenants
  where id = source_link.tenant_id
    and deleted_at is null
  limit 1;

  if tenant_record.id is null or tenant_record.tenant_status not in ('trial', 'active') then
    return jsonb_build_object('access_state', 'tenant_unavailable');
  end if;

  if source_link.link_status <> 'active' then
    return jsonb_build_object('access_state', source_link.link_status);
  end if;

  select * into session_record
  from public.patient_link_sessions
  where patient_link_id = source_link.id
    and session_token_hash = public.hash_patient_link_secret(session_token_input)
    and session_status = 'active'
    and deleted_at is null
  limit 1;

  if session_record.id is null or session_record.expires_at <= now() then
    return jsonb_build_object('access_state', 'expired_session');
  end if;

  if source_link.credential_reset_at is not null and session_record.created_at < source_link.credential_reset_at then
    update public.patient_link_sessions
    set session_status = 'revoked',
        revoked_at = now(),
        revocation_reason = 'credentials_reset'
    where id = session_record.id;

    return jsonb_build_object('access_state', 'expired_session');
  end if;

  if session_record.access_grant_id is null then
    return jsonb_build_object('access_state', 'no_active_grant');
  end if;

  select * into grant_record
  from public.patient_link_access_grants
  where id = session_record.access_grant_id
    and tenant_id = source_link.tenant_id
    and patient_link_id = source_link.id
    and patient_id = source_link.patient_id
    and access_status = 'active'
    and deleted_at is null
  limit 1;

  if grant_record.id is null then
    return jsonb_build_object('access_state', 'no_active_grant');
  end if;

  if selected_public_identifier is not null and btrim(selected_public_identifier) <> '' then
    select pl.* into selected_link
    from public.patient_links pl
    join public.patient_link_access_grants ag on ag.patient_link_id = pl.id
    join public.patients p on p.id = pl.patient_id
    where pl.public_identifier = selected_public_identifier
      and pl.tenant_id = source_link.tenant_id
      and pl.link_status = 'active'
      and pl.deleted_at is null
      and ag.deleted_at is null
      and ag.access_status = 'active'
      and p.deleted_at is null
      and p.patient_status not in ('archived', 'merged', 'inactive')
      and (
        ag.id = grant_record.id
        or (
          grant_record.responsible_party_id is not null
          and ag.responsible_party_id = grant_record.responsible_party_id
        )
      )
    limit 1;

    if selected_link.id is not null then
      select ag.* into selected_grant
      from public.patient_link_access_grants ag
      where ag.patient_link_id = selected_link.id
        and ag.tenant_id = source_link.tenant_id
        and ag.deleted_at is null
        and ag.access_status = 'active'
        and (
          ag.id = grant_record.id
          or (
            grant_record.responsible_party_id is not null
            and ag.responsible_party_id = grant_record.responsible_party_id
          )
        )
      order by ag.last_used_at desc nulls last, ag.created_at asc
      limit 1;
    end if;
  end if;

  if selected_link.id is null then
    selected_link := source_link;
    selected_grant := grant_record;
  end if;

  select * into patient_record
  from public.patients
  where id = selected_link.patient_id
    and tenant_id = selected_link.tenant_id
    and deleted_at is null
  limit 1;

  if patient_record.id is null or patient_record.patient_status in ('archived', 'merged', 'inactive') then
    return jsonb_build_object('access_state', 'unavailable');
  end if;

  select * into practice_record
  from public.practice_profiles
  where tenant_id = selected_link.tenant_id
    and deleted_at is null
  order by created_at desc
  limit 1;

  select * into branding_record
  from public.practice_branding
  where tenant_id = selected_link.tenant_id
    and deleted_at is null
  order by created_at desc
  limit 1;

  select * into location_record
  from public.practice_locations
  where tenant_id = selected_link.tenant_id
    and deleted_at is null
    and is_active = true
  order by is_main_location desc, created_at asc
  limit 1;


  details_submitted := coalesce(selected_link.intake_started_at, patient_record.intake_started_at) is not null;
  onboarding_outstanding :=
    (
      selected_link.requires_intake
      and selected_link.intake_completed_at is null
      and patient_record.intake_completed_at is null
    )
    or (
      details_submitted
      and not public.patient_onboarding_forms_complete(patient_record.id)
      and patient_record.intake_completed_at is null
    );

  update public.patient_link_sessions
  set last_activity_at = now()
  where id = session_record.id;

  update public.patient_link_access_grants
  set last_used_at = now()
  where id = selected_grant.id;

  return jsonb_build_object(
    'access_state', 'active',
    'session', jsonb_build_object(
      'expires_at', session_record.expires_at,
      'last_activity_at', now()
    ),
    'selected_patient', jsonb_build_object(
      'public_identifier', selected_link.public_identifier,
      'display_name', trim(concat(patient_record.first_name, ' ', patient_record.last_name)),
      'patient_number', patient_record.patient_number,
      'patient_type', patient_record.patient_type
    ),
    'accessible_patients', coalesce((
      select jsonb_agg(jsonb_build_object(
        'public_identifier', linked.public_identifier,
        'display_name', trim(concat(p.first_name, ' ', p.last_name)),
        'patient_type', p.patient_type
      ) order by p.first_name, p.last_name)
      from public.patient_link_access_grants ag
      join public.patient_links linked on linked.id = ag.patient_link_id and linked.deleted_at is null and linked.link_status = 'active'
      join public.patients p on p.id = linked.patient_id and p.deleted_at is null and p.patient_status not in ('archived', 'merged', 'inactive')
      where ag.tenant_id = selected_link.tenant_id
        and ag.deleted_at is null
        and ag.access_status = 'active'
        and (
          ag.id = grant_record.id
          or (
            grant_record.responsible_party_id is not null
            and ag.responsible_party_id = grant_record.responsible_party_id
          )
        )
    ), jsonb_build_array(jsonb_build_object(
      'public_identifier', selected_link.public_identifier,
      'display_name', trim(concat(patient_record.first_name, ' ', patient_record.last_name)),
      'patient_type', patient_record.patient_type
    ))),
    'practice', jsonb_build_object(
      'display_name', coalesce(branding_record.patient_facing_display_name, practice_record.trading_name, practice_record.legal_name, 'AlliDesk practice'),
      'email', practice_record.main_email,
      'phone', practice_record.main_phone,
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
      'secondary_colour', branding_record.secondary_colour,
      'accent_colour', coalesce(branding_record.accent_colour, '#ff7a3d'),
      'patient_link_branding_enabled', coalesce(branding_record.patient_link_branding_enabled, false)
    ),
    'onboarding_complete', not onboarding_outstanding,
    'overview', case when onboarding_outstanding then null else jsonb_build_object(
      'next_appointment', case when selected_grant.appointments_visible then (
        select to_jsonb(next_booking)
        from (
          select
            b.start_at,
            b.end_at,
            b.duration_minutes,
            b.booking_status,
            b.appointment_mode,
            b.booking_type,
            b.patient_facing_title,
            b.patient_facing_notes,
            tp.display_name as therapist_name,
            pl.location_name,
            b.room_label
          from public.bookings b
          left join public.therapist_profiles tp on tp.id = b.therapist_profile_id
          left join public.practice_locations pl on pl.id = b.practice_location_id
          where b.tenant_id = selected_link.tenant_id
            and b.patient_id = selected_link.patient_id
            and b.deleted_at is null
            and b.patient_link_visible = true
            and b.start_at >= now()
            and b.booking_status in ('scheduled', 'confirmed', 'checked_in', 'in_progress')
          order by b.start_at asc
          limit 1
        ) next_booking
      ) else null end,
      'outstanding_balance', case when selected_grant.finance_visible then coalesce((
        select sum(i.balance_due)
        from public.invoices i
        where i.tenant_id = selected_link.tenant_id
          and i.patient_id = selected_link.patient_id
          and i.deleted_at is null
          and i.patient_link_visible = true
          and i.reconciliation_required = false
          and i.invoice_status in ('issued', 'awaiting_payment', 'partially_paid', 'overdue')
          and (
            selected_grant.responsible_party_id is null
            or i.responsible_party_id = selected_grant.responsible_party_id
          )
      ), 0) else 0 end
    ) end,
    'appointments', case when onboarding_outstanding then null when selected_grant.appointments_visible then coalesce((
      select jsonb_agg(jsonb_build_object(
        'date', appointment_rows.start_at,
        'start_at', appointment_rows.start_at,
        'end_at', appointment_rows.end_at,
        'duration_minutes', appointment_rows.duration_minutes,
        'status', appointment_rows.booking_status,
        'appointment_type', appointment_rows.booking_type,
        'mode', appointment_rows.appointment_mode,
        'title', appointment_rows.patient_facing_title,
        'notes', appointment_rows.patient_facing_notes,
        'therapist_name', appointment_rows.therapist_name,
        'location_name', appointment_rows.location_name,
        'room_label', appointment_rows.room_label
      ) order by appointment_rows.start_at desc)
      from (
        select
          b.start_at,
          b.end_at,
          b.duration_minutes,
          b.booking_status,
          b.appointment_mode,
          b.booking_type,
          b.patient_facing_title,
          b.patient_facing_notes,
          tp.display_name as therapist_name,
          pl.location_name,
          b.room_label
        from public.bookings b
        left join public.therapist_profiles tp on tp.id = b.therapist_profile_id
        left join public.practice_locations pl on pl.id = b.practice_location_id
        where b.tenant_id = selected_link.tenant_id
          and b.patient_id = selected_link.patient_id
          and b.deleted_at is null
          and b.patient_link_visible = true
          and b.booking_status in ('scheduled', 'confirmed', 'checked_in', 'in_progress', 'completed', 'cancelled', 'no_show', 'rescheduled')
        order by b.start_at desc
        limit 100
      ) appointment_rows
    ), '[]'::jsonb) else '[]'::jsonb end,
    'invoices', case when onboarding_outstanding then null when selected_grant.finance_visible then coalesce((
      select jsonb_agg(jsonb_build_object(
        'invoice_number', invoice_rows.invoice_number,
        'invoice_status', invoice_rows.invoice_status,
        'payment_status', invoice_rows.payment_status,
        'service_date', invoice_rows.service_date,
        'invoice_date', invoice_rows.invoice_date,
        'issued_at', invoice_rows.issued_at,
        'due_date', invoice_rows.due_date,
        'currency_code', invoice_rows.currency_code,
        'total_amount', invoice_rows.total_amount,
        'amount_paid', invoice_rows.amount_paid,
        'balance_due', invoice_rows.balance_due,
        'lines', coalesce((
          select jsonb_agg(jsonb_build_object(
            'procedure_name', il.procedure_name,
            'procedure_code', il.procedure_code,
            'description', il.description,
            'service_date', il.service_date,
            'quantity', il.quantity,
            'unit_price', il.unit_price,
            'line_total', il.line_total,
            'currency_code', il.currency_code
          ) order by il.line_order)
          from public.invoice_lines il
          where il.invoice_id = invoice_rows.id
            and il.tenant_id = invoice_rows.tenant_id
            and il.deleted_at is null
            and il.line_type <> 'informational'
        ), '[]'::jsonb)
      ) order by coalesce(invoice_rows.issued_at, invoice_rows.confirmed_at, invoice_rows.created_at) desc)
      from (
        select
          i.id,
          i.tenant_id,
          i.invoice_number,
          i.invoice_status,
          i.payment_status,
          i.service_date,
          i.invoice_date,
          i.issued_at,
          i.confirmed_at,
          i.created_at,
          i.due_date,
          i.currency_code,
          i.total_amount,
          i.amount_paid,
          i.balance_due
        from public.invoices i
        where i.tenant_id = selected_link.tenant_id
          and i.patient_id = selected_link.patient_id
          and i.deleted_at is null
          and i.patient_link_visible = true
          and i.reconciliation_required = false
          and i.invoice_status in ('issued', 'awaiting_payment', 'partially_paid', 'paid', 'overdue')
          and (
            selected_grant.responsible_party_id is null
            or i.responsible_party_id = selected_grant.responsible_party_id
          )
        order by coalesce(i.issued_at, i.confirmed_at, i.created_at) desc
        limit 100
      ) invoice_rows
    ), '[]'::jsonb) else '[]'::jsonb end,
    'receipts', case when onboarding_outstanding then null when selected_grant.finance_visible then coalesce((
      select jsonb_agg(jsonb_build_object(
        'receipt_number', receipt_rows.receipt_number,
        'receipt_status', receipt_rows.receipt_status,
        'receipt_date', receipt_rows.receipt_date,
        'issued_at', receipt_rows.issued_at,
        'payment_amount', receipt_rows.payment_amount,
        'currency_code', receipt_rows.currency_code,
        'payment_method', receipt_rows.payment_method,
        'payment_reference', receipt_rows.payment_reference,
        'allocation_snapshot', receipt_rows.allocation_snapshot
      ) order by receipt_rows.issued_at desc)
      from (
        select
          r.receipt_number,
          r.receipt_status,
          r.receipt_date,
          r.issued_at,
          r.payment_amount,
          r.currency_code,
          r.payment_method,
          r.payment_reference,
          r.allocation_snapshot
        from public.receipts r
        where r.tenant_id = selected_link.tenant_id
          and r.patient_id = selected_link.patient_id
          and r.deleted_at is null
          and r.patient_link_ready = true
          and r.receipt_status in ('issued', 'reversed')
          and (
            selected_grant.responsible_party_id is null
            or r.responsible_party_id = selected_grant.responsible_party_id
          )
        order by r.issued_at desc
        limit 100
      ) receipt_rows
    ), '[]'::jsonb) else '[]'::jsonb end,
    'consents', case when onboarding_outstanding then null else coalesce((
      select jsonb_agg(jsonb_build_object(
        'consent_type', consent_rows.consent_type,
        'consent_status', consent_rows.consent_status,
        'consent_version', consent_rows.consent_version,
        'signed_by_name', consent_rows.signed_by_name,
        'signed_by_relationship', consent_rows.signed_by_relationship,
        'accepted_at', consent_rows.accepted_at,
        'source', consent_rows.source
      ) order by consent_rows.created_at desc)
      from (
        select
          pc.consent_type,
          pc.consent_status,
          pc.consent_version,
          pc.signed_by_name,
          pc.signed_by_relationship,
          pc.accepted_at,
          pc.source,
          pc.created_at
        from public.patient_consents pc
        where pc.tenant_id = selected_link.tenant_id
          and pc.patient_id = selected_link.patient_id
          and pc.deleted_at is null
          and pc.source in ('patient_link', 'internal')
        order by pc.created_at desc
        limit 30
      ) consent_rows
    ), '[]'::jsonb) end
  );
end;
$$;

revoke all on function public.get_patient_link_portal_data(text, text, text) from public;
grant execute on function public.get_patient_link_portal_data(text, text, text) to anon, authenticated;


-- Backfill: keep switched-off tokens revoked. Give every other current token
-- and active link no calendar expiry while the patient is still open.
update public.patient_link_access_tokens tok
set expires_at = null
from public.patient_links pl
join public.patients p on p.id = pl.patient_id
where tok.patient_link_id = pl.id
  and tok.revoked_at is null
  and pl.deleted_at is null
  and pl.link_status in ('pending', 'active')
  and p.deleted_at is null
  and p.patient_status not in ('inactive', 'archived', 'merged');

update public.patient_links pl
set expires_at = null,
    updated_at = now()
from public.patients p
where p.id = pl.patient_id
  and pl.deleted_at is null
  and pl.link_status in ('pending', 'active')
  and p.deleted_at is null
  and p.patient_status not in ('inactive', 'archived', 'merged')
  and pl.expires_at is not null;

update public.patient_link_access_grants ag
set access_status = 'active',
    updated_at = now()
from public.patient_links pl
join public.patients p on p.id = pl.patient_id
where ag.patient_link_id = pl.id
  and ag.deleted_at is null
  and ag.revoked_at is null
  and ag.access_status = 'expired'
  and pl.deleted_at is null
  and pl.link_status in ('pending', 'active')
  and p.deleted_at is null
  and p.patient_status not in ('inactive', 'archived', 'merged');

update public.communication_templates
set message_body = replace(
      message_body,
      'This link stays available for 30 days. If it stops working, ask the practice to resend it.',
      'This link stays available while you are a patient of the practice. If it stops working, ask the practice to resend it.'
    ),
    updated_at = now()
where deleted_at is null
  and message_body like '%This link stays available for 30 days.%';
