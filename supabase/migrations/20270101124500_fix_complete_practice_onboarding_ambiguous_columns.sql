-- Fix "column reference is ambiguous" in complete_practice_onboarding_details:
-- local variables shared names with table columns (legal_name, website, city, ...).
-- Variables are renamed with a v_ prefix. Behaviour is otherwise unchanged,
-- except the website is normalised: a value without a scheme gets https:// added.
-- File only. Do not apply this migration to a live Supabase project until approved.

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
      vat_number = v_vat_number,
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
      vat_number = v_vat_number,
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
