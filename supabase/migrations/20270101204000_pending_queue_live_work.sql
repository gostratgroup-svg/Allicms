-- Count only real waiting work in Super Admin pending queues.
-- File only. Do not apply this migration to a live Supabase project until approved.
--
-- Domain workflow events are copied into workflow_event_outbox for audit, but
-- the notifications worker only claims email-v1 rows for a fixed event-type
-- allowlist. Consumer-less rows stayed pending forever and inflated
-- pending_queue_count / stuck-queue health signals.
--
-- This migration:
--   1. Marks consumer-less outbox rows processed at insert time (audit kept).
--   2. Backfills existing pending/scheduled consumer-less rows.
--   3. Counts only queued emails and consumed outbox rows as pending work.
--      Failed and dead-lettered rows stay problems.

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
      'feedback_communication'
    );
$$;

comment on function public.workflow_outbox_event_has_consumer(text, text) is
  'True when the notifications worker claims this outbox row. Domain audit copies and other event types have no consumer.';

create or replace function public.complete_unconsumed_workflow_outbox_event()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.deleted_at is null
     and new.processing_status in ('pending', 'scheduled')
     and not public.workflow_outbox_event_has_consumer(new.event_type, new.idempotency_key) then
    new.processing_status := 'processed';
    new.completed_at := coalesce(new.completed_at, now());
    new.locked_at := null;
    new.locked_by := null;
  end if;
  return new;
end;
$$;

drop trigger if exists workflow_event_outbox_complete_unconsumed on public.workflow_event_outbox;
create trigger workflow_event_outbox_complete_unconsumed
before insert on public.workflow_event_outbox
for each row execute function public.complete_unconsumed_workflow_outbox_event();

comment on function public.complete_unconsumed_workflow_outbox_event() is
  'Marks consumer-less outbox inserts processed so they remain an audit record without sitting in the pending queue.';

update public.workflow_event_outbox
set processing_status = 'processed',
    completed_at = coalesce(completed_at, now()),
    locked_at = null,
    locked_by = null
where deleted_at is null
  and processing_status in ('pending', 'scheduled')
  and not public.workflow_outbox_event_has_consumer(event_type, idempotency_key);

create or replace function public.super_admin_tenant_pending_queue_count(p_tenant_id uuid)
returns integer
language sql
stable
set search_path = public, pg_temp
as $$
  select (
    coalesce((
      select count(*)::integer
      from public.communication_requests cr
      where cr.tenant_id = p_tenant_id
        and cr.deleted_at is null
        and cr.status in ('ready', 'scheduled', 'processing')
    ), 0)
    + coalesce((
      select count(*)::integer
      from public.workflow_event_outbox ox
      where ox.tenant_id = p_tenant_id
        and ox.deleted_at is null
        and ox.processing_status in ('pending', 'scheduled', 'processing')
        and public.workflow_outbox_event_has_consumer(ox.event_type, ox.idempotency_key)
    ), 0)
  )::integer;
$$;

create or replace function public.super_admin_tenant_failed_queue_count(p_tenant_id uuid)
returns integer
language sql
stable
set search_path = public, pg_temp
as $$
  select (
    coalesce((
      select count(*)::integer
      from public.communication_requests cr
      where cr.tenant_id = p_tenant_id
        and cr.deleted_at is null
        and cr.status = 'failed'
    ), 0)
    + coalesce((
      select count(*)::integer
      from public.workflow_event_outbox ox
      where ox.tenant_id = p_tenant_id
        and ox.deleted_at is null
        and ox.processing_status in ('failed', 'dead_lettered')
    ), 0)
  )::integer;
$$;

comment on function public.super_admin_tenant_pending_queue_count(uuid) is
  'Queued emails and consumed outbox jobs still waiting to run. Draft communication rows and consumer-less audit events are excluded.';
comment on function public.super_admin_tenant_failed_queue_count(uuid) is
  'Failed communication sends plus failed or dead-lettered outbox jobs.';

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

revoke all on function public.workflow_outbox_event_has_consumer(text, text) from public, anon, authenticated;
revoke all on function public.complete_unconsumed_workflow_outbox_event() from public, anon, authenticated;
revoke all on function public.super_admin_tenant_pending_queue_count(uuid) from public, anon, authenticated;
revoke all on function public.super_admin_tenant_failed_queue_count(uuid) from public, anon, authenticated;
revoke all on function public.super_admin_list_tenants() from public, anon;
revoke all on function public.super_admin_get_tenant_detail(uuid) from public, anon;

grant execute on function public.workflow_outbox_event_has_consumer(text, text) to service_role;
grant execute on function public.super_admin_tenant_pending_queue_count(uuid) to service_role;
grant execute on function public.super_admin_tenant_failed_queue_count(uuid) to service_role;
grant execute on function public.super_admin_list_tenants() to authenticated, service_role;
grant execute on function public.super_admin_get_tenant_detail(uuid) to authenticated, service_role;

comment on function public.super_admin_list_tenants() is
  'Super Admin practice overview. Returns setup flags and non-PII operational counts only.';
comment on function public.super_admin_get_tenant_detail(uuid) is
  'Super Admin practice support view. Returns practice setup, staff access, and audit history. No patient clinical or identity records.';
