-- Super Admin setup completeness should reflect real practice progress.
-- File only. Do not apply this migration to a live Supabase project until approved.
--
-- Creating a practice seeds a draft profile email, default billing settings,
-- and a named main location with no address. Those rows are not setup.
-- Ready now means:
--   practice email: confirmed during onboarding (profile active)
--   price list: an active list with at least one active item
--   billing: a default bank account exists and VAT has been saved
--   main location: the main location has an address

create or replace function public.super_admin_practice_email_ready(target_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.practice_profiles pp
    left join public.practice_onboarding o on o.tenant_id = pp.tenant_id
    where pp.tenant_id = target_tenant_id
      and pp.deleted_at is null
      and nullif(btrim(pp.main_email), '') is not null
      and (
        pp.profile_status = 'active'
        or o.details_completed_at is not null
      )
  );
$$;

create or replace function public.super_admin_practice_billing_ready(target_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.billing_settings bs
    join public.bank_accounts ba on ba.id = bs.default_bank_account_id
    where bs.tenant_id = target_tenant_id
      and bs.deleted_at is null
      and bs.vat_configured_at is not null
      and ba.deleted_at is null
      and ba.is_active = true
  );
$$;

create or replace function public.super_admin_practice_main_location_ready(target_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.practice_locations loc
    where loc.tenant_id = target_tenant_id
      and loc.deleted_at is null
      and loc.is_main_location = true
      and nullif(btrim(loc.address_line_1), '') is not null
  );
$$;

create or replace function public.super_admin_list_tenants()
returns table (
  tenant_id uuid,
  practice_name text,
  trading_name text,
  tenant_code text,
  tenant_status text,
  plan_code text,
  plan_name text,
  subscription_status text,
  trial_ends_at timestamptz,
  created_at timestamptz,
  staff_active_count integer,
  staff_total_count integer,
  has_practice_email boolean,
  has_price_list boolean,
  has_billing_settings boolean,
  active_patients_count integer,
  bookings_count integer,
  pending_queue_count integer,
  failed_queue_count integer
)
language plpgsql
security definer
stable
set search_path = public, pg_temp
as $$
begin
  perform public.require_super_admin();

  return query
  select
    t.id as tenant_id,
    t.practice_name,
    t.trading_name,
    lower(regexp_replace(coalesce(nullif(btrim(t.practice_name), ''), t.id::text), '[^a-zA-Z0-9]+', '-', 'g')) as tenant_code,
    t.tenant_status,
    sp.plan_code,
    sp.plan_name,
    ts.subscription_status,
    ts.trial_ends_at,
    t.created_at,
    coalesce(staff.staff_active_count, 0)::integer as staff_active_count,
    coalesce(staff.staff_total_count, 0)::integer as staff_total_count,
    public.super_admin_practice_email_ready(t.id) as has_practice_email,
    public.tenant_has_active_price_list_items(t.id) as has_price_list,
    public.super_admin_practice_billing_ready(t.id) as has_billing_settings,
    coalesce((
      select count(*)::integer
      from public.patients p
      where p.tenant_id = t.id
        and p.deleted_at is null
        and p.patient_status = 'active'
    ), 0) as active_patients_count,
    coalesce((
      select count(*)::integer
      from public.bookings b
      where b.tenant_id = t.id
        and b.deleted_at is null
    ), 0) as bookings_count,
    public.super_admin_tenant_pending_queue_count(t.id) as pending_queue_count,
    public.super_admin_tenant_failed_queue_count(t.id) as failed_queue_count
  from public.tenants t
  left join public.tenant_subscriptions ts
    on ts.tenant_id = t.id
   and ts.deleted_at is null
  left join public.subscription_plans sp
    on sp.id = ts.subscription_plan_id
   and sp.deleted_at is null
  left join lateral (
    select
      count(*) filter (where tu.is_active = true)::integer as staff_active_count,
      count(*)::integer as staff_total_count
    from public.tenant_users tu
    where tu.tenant_id = t.id
      and tu.deleted_at is null
  ) staff on true
  where t.deleted_at is null
  order by t.practice_name, t.created_at;
end;
$$;

create or replace function public.super_admin_get_tenant_detail(p_tenant_id uuid)
returns jsonb
language plpgsql
security definer
stable
set search_path = public, pg_temp
as $$
declare
  tenant_row public.tenants%rowtype;
  result jsonb;
begin
  perform public.require_super_admin();

  if p_tenant_id is null then
    raise exception 'Practice id is required';
  end if;

  select *
  into tenant_row
  from public.tenants t
  where t.id = p_tenant_id
    and t.deleted_at is null;

  if tenant_row.id is null then
    raise exception 'Practice not found';
  end if;

  select jsonb_build_object(
    'tenant', jsonb_build_object(
      'id', tenant_row.id,
      'practice_name', tenant_row.practice_name,
      'trading_name', tenant_row.trading_name,
      'tenant_code', lower(regexp_replace(coalesce(nullif(btrim(tenant_row.practice_name), ''), tenant_row.id::text), '[^a-zA-Z0-9]+', '-', 'g')),
      'primary_contact_name', tenant_row.primary_contact_name,
      'primary_contact_email', tenant_row.primary_contact_email,
      'primary_contact_phone', tenant_row.primary_contact_phone,
      'country', tenant_row.country,
      'time_zone', tenant_row.time_zone,
      'tenant_status', tenant_row.tenant_status,
      'created_at', tenant_row.created_at
    ),
    'subscription', (
      select jsonb_build_object(
        'subscription_status', ts.subscription_status,
        'billing_cycle', ts.billing_cycle,
        'trial_started_at', ts.trial_started_at,
        'trial_ends_at', ts.trial_ends_at,
        'next_billing_date', ts.next_billing_date,
        'plan_code', sp.plan_code,
        'plan_name', sp.plan_name
      )
      from public.tenant_subscriptions ts
      left join public.subscription_plans sp
        on sp.id = ts.subscription_plan_id
       and sp.deleted_at is null
      where ts.tenant_id = tenant_row.id
        and ts.deleted_at is null
      limit 1
    ),
    'practice_profile', (
      select jsonb_build_object(
        'id', pp.id,
        'legal_name', pp.legal_name,
        'trading_name', pp.trading_name,
        'main_email', pp.main_email,
        'main_phone', pp.main_phone,
        'website', pp.website,
        'default_time_zone', pp.default_time_zone,
        'default_country', pp.default_country,
        'default_currency', pp.default_currency,
        'profile_status', pp.profile_status
      )
      from public.practice_profiles pp
      where pp.tenant_id = tenant_row.id
        and pp.deleted_at is null
      limit 1
    ),
    'billing_settings', (
      select jsonb_build_object(
        'id', bs.id,
        'invoice_prefix', bs.invoice_prefix,
        'statement_prefix', bs.statement_prefix,
        'payment_terms_days', bs.payment_terms_days,
        'billing_cycle', coalesce(bs.metadata ->> 'billing_cycle', 'per_invoice'),
        'statement_schedule', coalesce(bs.metadata ->> 'statement_schedule', 'monthly'),
        'monthly_statement_day', bs.metadata -> 'monthly_statement_day',
        'has_default_bank_account', bs.default_bank_account_id is not null,
        'vat_configured_at', bs.vat_configured_at
      )
      from public.billing_settings bs
      where bs.tenant_id = tenant_row.id
        and bs.deleted_at is null
      limit 1
    ),
    'setup', jsonb_build_object(
      'has_practice_email', public.super_admin_practice_email_ready(tenant_row.id),
      'has_price_list', public.tenant_has_active_price_list_items(tenant_row.id),
      'has_billing_settings', public.super_admin_practice_billing_ready(tenant_row.id),
      'has_main_location', public.super_admin_practice_main_location_ready(tenant_row.id),
      'has_price_list_items', public.tenant_has_active_price_list_items(tenant_row.id),
      'main_location_has_address', public.super_admin_practice_main_location_ready(tenant_row.id)
    ),
    'onboarding', (
      select jsonb_build_object(
        'onboarding_status', public.practice_onboarding_status(tenant_row.id),
        'admin_email', o.admin_email,
        'invited_at', o.invited_at,
        'details_completed_at', o.details_completed_at,
        'banking_saved_at', o.banking_saved_at,
        'vat_saved_at', o.vat_saved_at,
        'prices_ready_at', o.prices_ready_at,
        'setup_completed_at', o.setup_completed_at
      )
      from public.practice_onboarding o
      where o.tenant_id = tenant_row.id
    ),
    'health', jsonb_build_object(
      'staff_active_count', (
        select count(*)::integer
        from public.tenant_users tu
        where tu.tenant_id = tenant_row.id
          and tu.deleted_at is null
          and tu.is_active = true
      ),
      'staff_total_count', (
        select count(*)::integer
        from public.tenant_users tu
        where tu.tenant_id = tenant_row.id
          and tu.deleted_at is null
      ),
      'active_patients_count', (
        select count(*)::integer
        from public.patients p
        where p.tenant_id = tenant_row.id
          and p.deleted_at is null
          and p.patient_status = 'active'
      ),
      'bookings_count', (
        select count(*)::integer
        from public.bookings b
        where b.tenant_id = tenant_row.id
          and b.deleted_at is null
      ),
      'pending_queue_count', public.super_admin_tenant_pending_queue_count(tenant_row.id),
      'failed_queue_count', public.super_admin_tenant_failed_queue_count(tenant_row.id)
    ),
    'staff', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'tenant_user_id', tu.id,
          'profile_id', p.id,
          'first_name', p.first_name,
          'last_name', p.last_name,
          'full_name', nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''),
          'email', coalesce(p.email, au.email),
          'role', tu.role,
          'is_active', tu.is_active,
          'invited_at', tu.invited_at,
          'activated_at', tu.activated_at,
          'deactivated_at', tu.deactivated_at,
          'last_sign_in_at', au.last_sign_in_at
        )
        order by tu.is_active desc, p.last_name, p.first_name, p.email
      )
      from public.tenant_users tu
      join public.profiles p
        on p.id = tu.profile_id
      left join auth.users au
        on au.id = p.id
      where tu.tenant_id = tenant_row.id
        and tu.deleted_at is null
        and p.deleted_at is null
    ), '[]'::jsonb),
    'audit_logs', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', recent.id,
          'action', recent.action,
          'actor_profile_id', recent.actor_profile_id,
          'actor_name', recent.actor_name,
          'actor_email', recent.actor_email,
          'target_profile_id', recent.target_profile_id,
          'target_name', recent.target_name,
          'target_email', recent.target_email,
          'metadata', recent.metadata,
          'created_at', recent.created_at
        )
        order by recent.created_at desc
      )
      from (
        select
          log.id,
          log.action,
          log.actor_profile_id,
          nullif(btrim(concat_ws(' ', actor.first_name, actor.last_name)), '') as actor_name,
          actor.email as actor_email,
          log.target_profile_id,
          nullif(btrim(concat_ws(' ', target_profile.first_name, target_profile.last_name)), '') as target_name,
          target_profile.email as target_email,
          log.metadata,
          log.created_at
        from public.super_admin_audit_logs log
        left join public.profiles actor
          on actor.id = log.actor_profile_id
        left join public.profiles target_profile
          on target_profile.id = log.target_profile_id
        where log.tenant_id = tenant_row.id
        order by log.created_at desc
        limit 50
      ) recent
    ), '[]'::jsonb)
  )
  into result;

  return result;
end;
$$;

drop function if exists public.super_admin_list_practice_onboarding();

create function public.super_admin_list_practice_onboarding()
returns table (
  tenant_id uuid,
  onboarding_status text,
  admin_email text,
  invited_at timestamptz,
  details_completed_at timestamptz,
  banking_saved_at timestamptz,
  vat_saved_at timestamptz,
  prices_ready_at timestamptz,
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
    o.banking_saved_at,
    o.vat_saved_at,
    o.prices_ready_at,
    o.setup_completed_at
  from public.tenants t
  left join public.practice_onboarding o on o.tenant_id = t.id
  where t.deleted_at is null;
end;
$$;

revoke all on function public.super_admin_practice_email_ready(uuid) from public, anon, authenticated;
revoke all on function public.super_admin_practice_billing_ready(uuid) from public, anon, authenticated;
revoke all on function public.super_admin_practice_main_location_ready(uuid) from public, anon, authenticated;
revoke all on function public.super_admin_list_tenants() from public, anon;
revoke all on function public.super_admin_get_tenant_detail(uuid) from public, anon;
revoke all on function public.super_admin_list_practice_onboarding() from public, anon;

grant execute on function public.super_admin_practice_email_ready(uuid) to service_role;
grant execute on function public.super_admin_practice_billing_ready(uuid) to service_role;
grant execute on function public.super_admin_practice_main_location_ready(uuid) to service_role;
grant execute on function public.super_admin_list_tenants() to authenticated, service_role;
grant execute on function public.super_admin_get_tenant_detail(uuid) to authenticated, service_role;
grant execute on function public.super_admin_list_practice_onboarding() to authenticated, service_role;

comment on function public.super_admin_list_tenants() is
  'Super Admin practice overview. Setup flags mean the practice confirmed email, saved banking and VAT, and added priced services.';
comment on function public.super_admin_get_tenant_detail(uuid) is
  'Super Admin practice support view. Setup flags follow real onboarding progress, not seeded default rows.';
comment on function public.super_admin_list_practice_onboarding() is
  'Super Admin onboarding progress for each practice, including invite and setup timestamps.';
