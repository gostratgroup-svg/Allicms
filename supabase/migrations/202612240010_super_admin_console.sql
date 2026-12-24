-- AlliDesk Super Admin console.
-- File only. Do not apply this migration to a live Supabase project until G approves.
--
-- Scope:
--   super_admin_audit_logs
--   Super Admin read/write RPCs for practice overview, setup, staff access, and support.
--
-- Safety:
--   - Every RPC checks profiles.is_super_admin = true for the authenticated caller.
--   - Tenant overview and support payloads return counts and practice setup only.
--     They do not return patient names, ID numbers, diagnoses, clinical notes, or other patient PII.
--   - Writes are audited in super_admin_audit_logs.
--   - PUBLIC and anon EXECUTE are revoked.

create table if not exists public.super_admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_profile_id uuid references public.profiles(id) on delete set null,
  tenant_id uuid references public.tenants(id) on delete set null,
  action text not null,
  target_profile_id uuid references public.profiles(id) on delete set null,
  target_tenant_user_id uuid references public.tenant_users(id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint super_admin_audit_logs_action_not_blank_check
    check (btrim(action) <> ''),
  constraint super_admin_audit_logs_metadata_object_check
    check (jsonb_typeof(metadata) = 'object')
);

create index if not exists super_admin_audit_logs_tenant_created_at_idx
  on public.super_admin_audit_logs (tenant_id, created_at desc);

create index if not exists super_admin_audit_logs_actor_created_at_idx
  on public.super_admin_audit_logs (actor_profile_id, created_at desc);

create index if not exists super_admin_audit_logs_action_created_at_idx
  on public.super_admin_audit_logs (action, created_at desc);

alter table public.super_admin_audit_logs enable row level security;

drop policy if exists "super admins can read super admin audit logs" on public.super_admin_audit_logs;
create policy "super admins can read super admin audit logs"
on public.super_admin_audit_logs
for select
to authenticated
using (
  exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.is_super_admin = true
      and p.deleted_at is null
  )
);

revoke all on public.super_admin_audit_logs from public, anon, authenticated;
grant select on public.super_admin_audit_logs to authenticated;
grant select, insert on public.super_admin_audit_logs to service_role;

comment on table public.super_admin_audit_logs is
  'Append-only Super Admin support and tenant-management audit trail. Super Admins can read; writes go through security-definer RPCs or service_role.';

create or replace function public.require_super_admin()
returns uuid
language plpgsql
security definer
stable
set search_path = public, pg_temp
as $$
declare
  actor_id uuid := auth.uid();
begin
  if actor_id is null then
    raise exception 'Super Admin access required';
  end if;

  if not exists (
    select 1
    from public.profiles p
    where p.id = actor_id
      and p.is_super_admin = true
      and p.deleted_at is null
  ) then
    raise exception 'Super Admin access required';
  end if;

  return actor_id;
end;
$$;

create or replace function public.super_admin_write_audit_log(
  p_action text,
  p_tenant_id uuid default null,
  p_target_profile_id uuid default null,
  p_target_tenant_user_id uuid default null,
  p_metadata jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor_id uuid;
  audit_id uuid;
begin
  actor_id := public.require_super_admin();

  if p_action is null or btrim(p_action) = '' then
    raise exception 'Audit action is required';
  end if;

  insert into public.super_admin_audit_logs (
    actor_profile_id,
    tenant_id,
    action,
    target_profile_id,
    target_tenant_user_id,
    metadata
  )
  values (
    actor_id,
    p_tenant_id,
    btrim(p_action),
    p_target_profile_id,
    p_target_tenant_user_id,
    coalesce(p_metadata, '{}'::jsonb)
  )
  returning id into audit_id;

  return audit_id;
end;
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
    exists (
      select 1
      from public.practice_profiles pp
      where pp.tenant_id = t.id
        and pp.deleted_at is null
        and nullif(btrim(pp.main_email), '') is not null
    ) as has_practice_email,
    exists (
      select 1
      from public.price_lists pl
      where pl.tenant_id = t.id
        and pl.deleted_at is null
    ) as has_price_list,
    exists (
      select 1
      from public.billing_settings bs
      where bs.tenant_id = t.id
        and bs.deleted_at is null
    ) as has_billing_settings,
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
    (
      coalesce((
        select count(*)::integer
        from public.communication_requests cr
        where cr.tenant_id = t.id
          and cr.deleted_at is null
          and cr.status in ('draft', 'ready', 'scheduled', 'processing')
      ), 0)
      + coalesce((
        select count(*)::integer
        from public.workflow_event_outbox ox
        where ox.tenant_id = t.id
          and ox.deleted_at is null
          and ox.processing_status in ('pending', 'scheduled', 'processing')
      ), 0)
    )::integer as pending_queue_count,
    (
      coalesce((
        select count(*)::integer
        from public.communication_requests cr
        where cr.tenant_id = t.id
          and cr.deleted_at is null
          and cr.status = 'failed'
      ), 0)
      + coalesce((
        select count(*)::integer
        from public.workflow_event_outbox ox
        where ox.tenant_id = t.id
          and ox.deleted_at is null
          and ox.processing_status in ('failed', 'dead_lettered')
      ), 0)
    )::integer as failed_queue_count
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
        'has_default_bank_account', bs.default_bank_account_id is not null
      )
      from public.billing_settings bs
      where bs.tenant_id = tenant_row.id
        and bs.deleted_at is null
      limit 1
    ),
    'setup', jsonb_build_object(
      'has_practice_email', exists (
        select 1
        from public.practice_profiles pp
        where pp.tenant_id = tenant_row.id
          and pp.deleted_at is null
          and nullif(btrim(pp.main_email), '') is not null
      ),
      'has_price_list', exists (
        select 1
        from public.price_lists pl
        where pl.tenant_id = tenant_row.id
          and pl.deleted_at is null
      ),
      'has_billing_settings', exists (
        select 1
        from public.billing_settings bs
        where bs.tenant_id = tenant_row.id
          and bs.deleted_at is null
      ),
      'has_main_location', exists (
        select 1
        from public.practice_locations loc
        where loc.tenant_id = tenant_row.id
          and loc.deleted_at is null
          and loc.is_main_location = true
      )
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
      'pending_queue_count', (
        (
          select count(*)::integer
          from public.communication_requests cr
          where cr.tenant_id = tenant_row.id
            and cr.deleted_at is null
            and cr.status in ('draft', 'ready', 'scheduled', 'processing')
        )
        + (
          select count(*)::integer
          from public.workflow_event_outbox ox
          where ox.tenant_id = tenant_row.id
            and ox.deleted_at is null
            and ox.processing_status in ('pending', 'scheduled', 'processing')
        )
      ),
      'failed_queue_count', (
        (
          select count(*)::integer
          from public.communication_requests cr
          where cr.tenant_id = tenant_row.id
            and cr.deleted_at is null
            and cr.status = 'failed'
        )
        + (
          select count(*)::integer
          from public.workflow_event_outbox ox
          where ox.tenant_id = tenant_row.id
            and ox.deleted_at is null
            and ox.processing_status in ('failed', 'dead_lettered')
        )
      )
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

create or replace function public.super_admin_create_tenant(
  p_practice_name text,
  p_trading_name text default null,
  p_primary_contact_name text default null,
  p_primary_contact_email text default null,
  p_primary_contact_phone text default null,
  p_plan_code text default 'starter',
  p_tenant_status text default 'trial',
  p_time_zone text default 'Africa/Johannesburg',
  p_country text default 'South Africa'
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
    practice_name,
    trading_name,
    primary_contact_name,
    primary_contact_email,
    primary_contact_phone,
    country,
    time_zone,
    tenant_status
  )
  values (
    btrim(p_practice_name),
    nullif(btrim(coalesce(p_trading_name, '')), ''),
    nullif(btrim(coalesce(p_primary_contact_name, '')), ''),
    nullif(btrim(coalesce(p_primary_contact_email, '')), ''),
    nullif(btrim(coalesce(p_primary_contact_phone, '')), ''),
    resolved_country,
    resolved_time_zone,
    resolved_status
  )
  returning id into new_tenant_id;

  insert into public.tenant_subscriptions (
    tenant_id,
    subscription_plan_id,
    subscription_status,
    billing_cycle,
    trial_started_at,
    trial_ends_at,
    next_billing_date
  )
  values (
    new_tenant_id,
    plan_id,
    case when resolved_status = 'active' then 'active' else 'trial' end,
    'monthly',
    now(),
    trial_end,
    (trial_end::date)
  );

  insert into public.practice_profiles (
    tenant_id,
    legal_name,
    trading_name,
    main_email,
    main_phone,
    default_time_zone,
    default_country,
    default_currency,
    profile_status
  )
  values (
    new_tenant_id,
    btrim(p_practice_name),
    coalesce(nullif(btrim(coalesce(p_trading_name, '')), ''), btrim(p_practice_name)),
    nullif(btrim(coalesce(p_primary_contact_email, '')), ''),
    nullif(btrim(coalesce(p_primary_contact_phone, '')), ''),
    resolved_time_zone,
    resolved_country,
    'ZAR',
    'draft'
  )
  returning id into practice_profile_id;

  insert into public.billing_settings (
    tenant_id,
    practice_profile_id,
    invoice_prefix,
    statement_prefix,
    payment_terms_days,
    metadata
  )
  values (
    new_tenant_id,
    practice_profile_id,
    'INV',
    'ST',
    7,
    jsonb_build_object(
      'billing_cycle', 'per_invoice',
      'statement_schedule', 'monthly',
      'monthly_statement_day', 27
    )
  );

  insert into public.practice_locations (
    tenant_id,
    practice_profile_id,
    location_name,
    location_type,
    country,
    is_main_location,
    is_active
  )
  values (
    new_tenant_id,
    practice_profile_id,
    coalesce(nullif(btrim(coalesce(p_trading_name, '')), ''), btrim(p_practice_name)),
    'practice',
    resolved_country,
    true,
    true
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
      'time_zone', resolved_time_zone
    )
  );

  return new_tenant_id;
end;
$$;

create or replace function public.super_admin_update_tenant_status(
  p_tenant_id uuid,
  p_tenant_status text default null,
  p_plan_code text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor_id uuid;
  tenant_row public.tenants%rowtype;
  plan_id uuid;
  next_status text;
  next_plan_code text;
begin
  actor_id := public.require_super_admin();

  if p_tenant_id is null then
    raise exception 'Practice id is required';
  end if;

  select *
  into tenant_row
  from public.tenants t
  where t.id = p_tenant_id
    and t.deleted_at is null
  for update;

  if tenant_row.id is null then
    raise exception 'Practice not found';
  end if;

  next_status := coalesce(nullif(btrim(coalesce(p_tenant_status, '')), ''), tenant_row.tenant_status);
  if next_status not in ('trial', 'active', 'suspended', 'cancelled', 'archived') then
    raise exception 'Unsupported practice status';
  end if;

  update public.tenants
  set tenant_status = next_status
  where id = tenant_row.id;

  if p_plan_code is not null and btrim(p_plan_code) <> '' then
    next_plan_code := btrim(p_plan_code);
    select sp.id
    into plan_id
    from public.subscription_plans sp
    where sp.plan_code = next_plan_code
      and sp.deleted_at is null
    limit 1;

    if plan_id is null then
      raise exception 'Subscription plan not found';
    end if;

    update public.tenant_subscriptions
    set subscription_plan_id = plan_id,
        subscription_status = case
          when next_status = 'suspended' then 'suspended'
          when next_status = 'cancelled' then 'cancelled'
          when next_status = 'active' then 'active'
          else subscription_status
        end
    where tenant_id = tenant_row.id
      and deleted_at is null;
  elsif next_status in ('suspended', 'cancelled', 'active', 'trial') then
    update public.tenant_subscriptions
    set subscription_status = case
      when next_status = 'suspended' then 'suspended'
      when next_status = 'cancelled' then 'cancelled'
      when next_status = 'active' then 'active'
      when next_status = 'trial' then 'trial'
      else subscription_status
    end
    where tenant_id = tenant_row.id
      and deleted_at is null;
  end if;

  perform public.super_admin_write_audit_log(
    'practice_status_updated',
    tenant_row.id,
    null,
    null,
    jsonb_build_object(
      'previous_status', tenant_row.tenant_status,
      'tenant_status', next_status,
      'plan_code', nullif(btrim(coalesce(p_plan_code, '')), '')
    )
  );

  return jsonb_build_object(
    'tenant_id', tenant_row.id,
    'tenant_status', next_status,
    'plan_code', nullif(btrim(coalesce(p_plan_code, '')), '')
  );
end;
$$;

create or replace function public.super_admin_update_user_membership(
  p_tenant_user_id uuid,
  p_role text default null,
  p_is_active boolean default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor_id uuid;
  membership public.tenant_users%rowtype;
  next_role text;
  next_active boolean;
  audit_action text;
begin
  actor_id := public.require_super_admin();

  if p_tenant_user_id is null then
    raise exception 'Staff membership id is required';
  end if;

  if p_role is null and p_is_active is null then
    raise exception 'A role or active status change is required';
  end if;

  select *
  into membership
  from public.tenant_users tu
  where tu.id = p_tenant_user_id
    and tu.deleted_at is null
  for update;

  if membership.id is null then
    raise exception 'Staff membership not found';
  end if;

  next_role := coalesce(nullif(btrim(coalesce(p_role, '')), ''), membership.role);
  if next_role not in ('admin', 'therapist', 'receptionist', 'finance') then
    raise exception 'Unsupported staff role';
  end if;

  next_active := coalesce(p_is_active, membership.is_active);

  update public.tenant_users
  set role = next_role,
      is_active = next_active,
      activated_at = case
        when next_active = true and membership.is_active = false then now()
        else activated_at
      end,
      deactivated_at = case
        when next_active = false and membership.is_active = true then now()
        when next_active = true then null
        else deactivated_at
      end
  where id = membership.id;

  if membership.role is distinct from next_role then
    perform public.super_admin_write_audit_log(
      'role_changed',
      membership.tenant_id,
      membership.profile_id,
      membership.id,
      jsonb_build_object(
        'previous_role', membership.role,
        'role', next_role
      )
    );
  end if;

  if membership.is_active is distinct from next_active then
    audit_action := case when next_active then 'user_reactivated' else 'user_deactivated' end;
    perform public.super_admin_write_audit_log(
      audit_action,
      membership.tenant_id,
      membership.profile_id,
      membership.id,
      jsonb_build_object(
        'previous_active', membership.is_active,
        'is_active', next_active,
        'role', next_role
      )
    );
  end if;

  return jsonb_build_object(
    'tenant_user_id', membership.id,
    'tenant_id', membership.tenant_id,
    'profile_id', membership.profile_id,
    'role', next_role,
    'is_active', next_active
  );
end;
$$;

create or replace function public.super_admin_attach_invited_user(
  p_tenant_id uuid,
  p_profile_id uuid,
  p_email text,
  p_full_name text,
  p_role text,
  p_invite_status text default 'invited'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor_id uuid;
  tenant_exists boolean;
  existing_membership public.tenant_users%rowtype;
  membership_id uuid;
  first_name text;
  last_name text;
  resolved_role text := coalesce(nullif(btrim(p_role), ''), 'admin');
  resolved_email text := lower(btrim(coalesce(p_email, '')));
  name_parts text[];
  audit_action text;
begin
  actor_id := public.require_super_admin();

  if p_tenant_id is null or p_profile_id is null then
    raise exception 'Practice and user ids are required';
  end if;

  if resolved_email = '' then
    raise exception 'Staff email is required';
  end if;

  if resolved_role not in ('admin', 'therapist', 'receptionist', 'finance') then
    raise exception 'Unsupported staff role';
  end if;

  select exists (
    select 1
    from public.tenants t
    where t.id = p_tenant_id
      and t.deleted_at is null
  )
  into tenant_exists;

  if not tenant_exists then
    raise exception 'Practice not found';
  end if;

  if not exists (select 1 from auth.users au where au.id = p_profile_id) then
    raise exception 'Auth user not found';
  end if;

  name_parts := regexp_split_to_array(btrim(coalesce(p_full_name, '')), '\s+');
  first_name := nullif(name_parts[1], '');
  last_name := nullif(array_to_string(name_parts[2:array_length(name_parts, 1)], ' '), '');

  insert into public.profiles (
    id,
    first_name,
    last_name,
    email,
    is_super_admin
  )
  values (
    p_profile_id,
    first_name,
    last_name,
    resolved_email,
    false
  )
  on conflict (id) do update
  set first_name = coalesce(excluded.first_name, public.profiles.first_name),
      last_name = coalesce(excluded.last_name, public.profiles.last_name),
      email = coalesce(excluded.email, public.profiles.email),
      deleted_at = null,
      updated_at = now();

  select *
  into existing_membership
  from public.tenant_users tu
  where tu.tenant_id = p_tenant_id
    and tu.profile_id = p_profile_id
  limit 1;

  if existing_membership.id is null then
    insert into public.tenant_users (
      tenant_id,
      profile_id,
      role,
      is_active,
      invited_at,
      activated_at
    )
    values (
      p_tenant_id,
      p_profile_id,
      resolved_role,
      true,
      now(),
      now()
    )
    returning id into membership_id;
    audit_action := case
      when coalesce(p_invite_status, '') in ('created_without_email', 'attached_existing') then 'user_added'
      else 'user_invited'
    end;
  else
    update public.tenant_users
    set role = resolved_role,
        is_active = true,
        deleted_at = null,
        invited_at = coalesce(existing_membership.invited_at, now()),
        activated_at = now(),
        deactivated_at = null
    where id = existing_membership.id
    returning id into membership_id;
    audit_action := 'user_added';
  end if;

  perform public.super_admin_write_audit_log(
    audit_action,
    p_tenant_id,
    p_profile_id,
    membership_id,
    jsonb_build_object(
      'email', resolved_email,
      'role', resolved_role,
      'invite_status', coalesce(nullif(btrim(p_invite_status), ''), 'invited')
    )
  );

  return jsonb_build_object(
    'tenant_id', p_tenant_id,
    'profile_id', p_profile_id,
    'tenant_user_id', membership_id,
    'role', resolved_role,
    'email', resolved_email,
    'invite_status', coalesce(nullif(btrim(p_invite_status), ''), 'invited')
  );
end;
$$;

revoke all on function public.require_super_admin() from public, anon;
revoke all on function public.super_admin_write_audit_log(text, uuid, uuid, uuid, jsonb) from public, anon;
revoke all on function public.super_admin_list_tenants() from public, anon;
revoke all on function public.super_admin_get_tenant_detail(uuid) from public, anon;
revoke all on function public.super_admin_create_tenant(text, text, text, text, text, text, text, text, text) from public, anon;
revoke all on function public.super_admin_update_tenant_status(uuid, text, text) from public, anon;
revoke all on function public.super_admin_update_user_membership(uuid, text, boolean) from public, anon;
revoke all on function public.super_admin_attach_invited_user(uuid, uuid, text, text, text, text) from public, anon;

grant execute on function public.require_super_admin() to authenticated, service_role;
grant execute on function public.super_admin_write_audit_log(text, uuid, uuid, uuid, jsonb) to authenticated, service_role;
grant execute on function public.super_admin_list_tenants() to authenticated, service_role;
grant execute on function public.super_admin_get_tenant_detail(uuid) to authenticated, service_role;
grant execute on function public.super_admin_create_tenant(text, text, text, text, text, text, text, text, text) to authenticated, service_role;
grant execute on function public.super_admin_update_tenant_status(uuid, text, text) to authenticated, service_role;
grant execute on function public.super_admin_update_user_membership(uuid, text, boolean) to authenticated, service_role;
grant execute on function public.super_admin_attach_invited_user(uuid, uuid, text, text, text, text) to authenticated, service_role;

comment on function public.super_admin_list_tenants() is
  'Super Admin practice overview. Returns setup flags and non-PII operational counts only.';
comment on function public.super_admin_get_tenant_detail(uuid) is
  'Super Admin practice support view. Returns practice setup, staff access, and audit history. No patient clinical or identity records.';
comment on function public.super_admin_create_tenant(text, text, text, text, text, text, text, text, text) is
  'Creates a practice with default profile, billing settings, main location, trial subscription, and an audit log.';
comment on function public.super_admin_attach_invited_user(uuid, uuid, text, text, text, text) is
  'Attaches an invited or existing auth user to a practice and writes a Super Admin audit entry.';
