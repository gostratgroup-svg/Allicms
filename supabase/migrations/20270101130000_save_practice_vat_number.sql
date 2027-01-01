-- Save the practice VAT number with the first-login VAT step, and keep
-- complete_practice_onboarding_details from wiping vat_number when the
-- details form no longer sends it.
-- File only. Do not apply this migration to a live Supabase project until approved.

drop function if exists public.save_practice_vat_setting(boolean, numeric);

create or replace function public.save_practice_vat_setting(
  vat_registered_input boolean,
  vat_percentage_input numeric,
  vat_number_input text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  membership public.tenant_users%rowtype;
  v_vat_number text := nullif(btrim(coalesce(vat_number_input, '')), '');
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

  if coalesce(vat_registered_input, false) and v_vat_number is null then
    select nullif(btrim(coalesce(p.vat_number, '')), '')
      into v_vat_number
    from public.practice_profiles p
    where p.tenant_id = membership.tenant_id
      and p.deleted_at is null
    limit 1;
  end if;

  update public.billing_settings
  set vat_registered = coalesce(vat_registered_input, false),
      vat_percentage = case when coalesce(vat_registered_input, false) then vat_percentage_input else 0 end,
      vat_configured_at = now()
  where tenant_id = membership.tenant_id
    and deleted_at is null;

  if coalesce(vat_registered_input, false) and v_vat_number is not null then
    update public.practice_profiles p
    set vat_number = v_vat_number
    where p.tenant_id = membership.tenant_id
      and p.deleted_at is null;

    update public.tenants t
    set vat_number = v_vat_number
    where t.id = membership.tenant_id;
  end if;

  return jsonb_build_object(
    'vat_registered', coalesce(vat_registered_input, false),
    'vat_percentage', case when coalesce(vat_registered_input, false) then vat_percentage_input else 0 end,
    'vat_number', v_vat_number
  );
end;
$$;

grant execute on function public.save_practice_vat_setting(boolean, numeric, text) to authenticated, service_role;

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

  return jsonb_build_object('ok', true, 'tenant_id', onboarding_row.tenant_id);
end;
$$;
