-- AlliDesk platform billing: simplified plans and monthly AlliDesk invoices.
-- File only. Do not apply this migration to a live Supabase project until approved.
-- Apply after 20270102120000.
--
-- This is AlliDesk's own subscription billing to practices.
-- It does not change practice patient invoices, payments, or statements.
--
-- Pricing:
--   Paid: R499 per month for the first user, plus R199 for every extra user.
--   Free: Super Admin can assign this for pilots or friends. Free practices are not invoiced.
--   Prices live in platform_configurations.platform_billing so they are not hard-coded in the app.
--
-- Billable users:
--   Active tenant_users (is_active, not deleted).
--   Pending staff invites do not count. A tenant_users row is created only when the invite is accepted.
--
-- Mid-month users:
--   Each invoice uses the highest active user count recorded during the usage month.
--
-- Paystack:
--   Invoices store payment_provider and provider_reference so a later webhook can mark Paid.
--   paystack_enabled stays false. This migration adds no keys and makes no Paystack calls.

-- ---------------------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------------------

insert into public.platform_configurations (config_key, config_value, description)
values (
  'platform_billing',
  jsonb_build_object(
    'base_price_monthly', 499,
    'additional_user_price', 199,
    'currency_code', 'ZAR',
    'invoice_prefix', 'AD-',
    'next_invoice_number', 1,
    'payment_terms_days', 7,
    'vat_enabled', false,
    'vat_rate', 15,
    'company_name', '',
    'company_registration_number', '',
    'company_vat_number', '',
    'company_email', '',
    'company_phone', '',
    'company_address', '',
    'bank_account_holder', '',
    'bank_name', '',
    'bank_account_number', '',
    'bank_branch_code', '',
    'bank_account_type', '',
    'paystack_enabled', false
  ),
  'AlliDesk subscription prices, invoice numbering, company and banking details, VAT, and Paystack availability.'
)
on conflict (config_key) do nothing;

-- ---------------------------------------------------------------------------
-- Plans
-- ---------------------------------------------------------------------------

insert into public.subscription_plans (
  plan_code, plan_name, description, user_min, user_max, price_monthly, currency_code, is_active, is_public, metadata
)
values
  (
    'paid',
    'AlliDesk',
    'R499 for the first user, plus R199 for every extra user',
    1,
    null,
    499,
    'ZAR',
    true,
    true,
    jsonb_build_object('pricing_model', 'per_user', 'additional_user_price', 199)
  )
on conflict (plan_code) do update
set plan_name = excluded.plan_name,
    description = excluded.description,
    user_min = excluded.user_min,
    user_max = excluded.user_max,
    price_monthly = excluded.price_monthly,
    is_active = true,
    is_public = true,
    deleted_at = null,
    metadata = excluded.metadata;

update public.subscription_plans
set plan_name = 'Free',
    description = 'No monthly charge. Super Admin can assign this for pilots or friends.',
    price_monthly = 0,
    user_min = null,
    user_max = null,
    is_active = true,
    is_public = false,
    metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object('pricing_model', 'free')
where plan_code = 'free'
  and deleted_at is null;

update public.tenant_subscriptions ts
set subscription_plan_id = paid.id
from public.subscription_plans paid
where paid.plan_code = 'paid'
  and paid.deleted_at is null
  and ts.deleted_at is null
  and ts.subscription_plan_id in (
    select sp.id
    from public.subscription_plans sp
    where sp.plan_code in ('starter', 'professional', 'growth', 'business', 'enterprise')
  );

update public.subscription_plans
set is_active = false,
    is_public = false
where plan_code in ('starter', 'professional', 'growth', 'business', 'enterprise')
  and deleted_at is null;

create or replace function public.platform_canonical_plan_code(p_plan_code text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when lower(btrim(coalesce(p_plan_code, ''))) = 'free' then 'free'
    else 'paid'
  end;
$$;

revoke all on function public.platform_canonical_plan_code(text) from public, anon;
grant execute on function public.platform_canonical_plan_code(text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Usage peaks
-- ---------------------------------------------------------------------------

create table if not exists public.platform_billing_user_peaks (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  usage_year integer not null,
  usage_month integer not null,
  peak_user_count integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, usage_year, usage_month),
  constraint platform_billing_user_peaks_month_check check (usage_month between 1 and 12),
  constraint platform_billing_user_peaks_year_check check (usage_year between 2020 and 2100),
  constraint platform_billing_user_peaks_count_check check (peak_user_count >= 0)
);

alter table public.platform_billing_user_peaks enable row level security;

drop policy if exists "super admins can read platform billing user peaks" on public.platform_billing_user_peaks;
create policy "super admins can read platform billing user peaks"
on public.platform_billing_user_peaks
for select
to authenticated
using (public.is_super_admin());

revoke all on public.platform_billing_user_peaks from public, anon, authenticated;
grant select on public.platform_billing_user_peaks to authenticated;
grant select, insert, update on public.platform_billing_user_peaks to service_role;

create or replace function public.platform_active_user_count(p_tenant_id uuid)
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select count(*)::integer
  from public.tenant_users tu
  where tu.tenant_id = p_tenant_id
    and tu.deleted_at is null
    and tu.is_active = true;
$$;

revoke all on function public.platform_active_user_count(uuid) from public, anon;
grant execute on function public.platform_active_user_count(uuid) to authenticated, service_role;

create or replace function public.platform_record_user_peak(p_tenant_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  local_now timestamp := timezone('Africa/Johannesburg', now());
  current_count integer := public.platform_active_user_count(p_tenant_id);
begin
  if p_tenant_id is null then
    return;
  end if;

  insert into public.platform_billing_user_peaks (tenant_id, usage_year, usage_month, peak_user_count, updated_at)
  values (p_tenant_id, extract(year from local_now)::integer, extract(month from local_now)::integer, current_count, now())
  on conflict (tenant_id, usage_year, usage_month) do update
  set peak_user_count = greatest(public.platform_billing_user_peaks.peak_user_count, excluded.peak_user_count),
      updated_at = now();
end;
$$;

revoke all on function public.platform_record_user_peak(uuid) from public, anon, authenticated;
grant execute on function public.platform_record_user_peak(uuid) to service_role;

create or replace function public.platform_touch_user_peak()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.platform_record_user_peak(coalesce(new.tenant_id, old.tenant_id));
  return coalesce(new, old);
end;
$$;

drop trigger if exists tenant_users_platform_user_peak on public.tenant_users;
create trigger tenant_users_platform_user_peak
after insert or update of is_active, deleted_at or delete
on public.tenant_users
for each row execute function public.platform_touch_user_peak();

insert into public.platform_billing_user_peaks (tenant_id, usage_year, usage_month, peak_user_count)
select
  t.id,
  extract(year from timezone('Africa/Johannesburg', now()))::integer,
  extract(month from timezone('Africa/Johannesburg', now()))::integer,
  public.platform_active_user_count(t.id)
from public.tenants t
where t.deleted_at is null
on conflict (tenant_id, usage_year, usage_month) do update
set peak_user_count = greatest(public.platform_billing_user_peaks.peak_user_count, excluded.peak_user_count),
    updated_at = now();

-- ---------------------------------------------------------------------------
-- Platform invoices
-- ---------------------------------------------------------------------------

create table if not exists public.platform_invoices (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  invoice_number text,
  invoice_status text not null default 'draft',
  usage_year integer not null,
  usage_month integer not null,
  usage_month_label text not null,
  invoice_date date not null,
  due_date date not null,
  billable_user_count integer not null,
  additional_user_count integer not null default 0,
  base_price numeric(12, 2) not null,
  additional_user_price numeric(12, 2) not null,
  subtotal_amount numeric(12, 2) not null,
  vat_enabled boolean not null default false,
  vat_rate numeric(5, 2) not null default 0,
  vat_amount numeric(12, 2) not null default 0,
  total_amount numeric(12, 2) not null,
  currency_code text not null default 'ZAR',
  payment_reference text not null,
  payment_provider text,
  provider_reference text,
  provider_status text,
  paid_at timestamptz,
  paid_method text,
  sent_at timestamptz,
  recipient_email text,
  recipient_name text,
  practice_name text not null,
  line_items jsonb not null default '[]'::jsonb,
  issuer_snapshot jsonb not null default '{}'::jsonb,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint platform_invoices_status_check
    check (invoice_status in ('draft', 'sent', 'paid', 'overdue')),
  constraint platform_invoices_month_check check (usage_month between 1 and 12),
  constraint platform_invoices_year_check check (usage_year between 2020 and 2100),
  constraint platform_invoices_user_count_check check (billable_user_count >= 1 and additional_user_count >= 0),
  constraint platform_invoices_amounts_check
    check (subtotal_amount >= 0 and vat_amount >= 0 and total_amount >= 0),
  constraint platform_invoices_provider_check
    check (payment_provider is null or payment_provider in ('eft', 'paystack')),
  constraint platform_invoices_paid_method_check
    check (paid_method is null or paid_method in ('eft', 'paystack', 'manual')),
  constraint platform_invoices_line_items_check check (jsonb_typeof(line_items) = 'array'),
  constraint platform_invoices_issuer_check check (jsonb_typeof(issuer_snapshot) = 'object')
);

create unique index if not exists platform_invoices_number_idx
  on public.platform_invoices (invoice_number)
  where invoice_number is not null and deleted_at is null;

create unique index if not exists platform_invoices_one_per_practice_month_idx
  on public.platform_invoices (tenant_id, usage_year, usage_month)
  where deleted_at is null;

create index if not exists platform_invoices_status_idx
  on public.platform_invoices (invoice_status, invoice_date desc)
  where deleted_at is null;

create trigger platform_invoices_set_updated_at
before update on public.platform_invoices
for each row execute function public.set_updated_at();

alter table public.platform_invoices enable row level security;

drop policy if exists "super admins can manage platform invoices" on public.platform_invoices;
create policy "super admins can manage platform invoices"
on public.platform_invoices
for all
to authenticated
using (public.is_super_admin())
with check (public.is_super_admin());

drop policy if exists "practice admins can read their sent platform invoices" on public.platform_invoices;
create policy "practice admins can read their sent platform invoices"
on public.platform_invoices
for select
to authenticated
using (
  deleted_at is null
  and invoice_status in ('sent', 'paid', 'overdue')
  and public.has_tenant_role(tenant_id, array['admin'])
);

revoke all on public.platform_invoices from public, anon, authenticated;
grant select on public.platform_invoices to authenticated;
grant select, insert, update on public.platform_invoices to service_role;

comment on table public.platform_invoices is
  'AlliDesk subscription invoices to practices. Separate from practice patient invoices.';

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function public.platform_billing_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  settings jsonb;
begin
  select pc.config_value
  into settings
  from public.platform_configurations pc
  where pc.config_key = 'platform_billing';

  return coalesce(settings, '{}'::jsonb);
end;
$$;

revoke all on function public.platform_billing_settings() from public, anon;
grant execute on function public.platform_billing_settings() to authenticated, service_role;

create or replace function public.platform_month_label(p_year integer, p_month integer)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select trim(to_char(make_date(p_year, p_month, 1), 'FMMonth YYYY'));
$$;

create or replace function public.platform_invoice_display_status(p_status text, p_due_date date)
returns text
language sql
stable
set search_path = public, pg_temp
as $$
  select case
    when p_status = 'paid' then 'paid'
    when p_status = 'draft' then 'draft'
    when p_due_date < (timezone('Africa/Johannesburg', now()))::date then 'overdue'
    else 'sent'
  end;
$$;

create or replace function public.platform_refresh_overdue_invoices()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.platform_invoices
  set invoice_status = 'overdue'
  where deleted_at is null
    and invoice_status = 'sent'
    and due_date < (timezone('Africa/Johannesburg', now()))::date;
end;
$$;

revoke all on function public.platform_refresh_overdue_invoices() from public, anon, authenticated;
grant execute on function public.platform_refresh_overdue_invoices() to service_role;

create or replace function public.platform_usage_peak(p_tenant_id uuid, p_year integer, p_month integer)
returns integer
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  peak integer;
  current_count integer := public.platform_active_user_count(p_tenant_id);
begin
  select p.peak_user_count
  into peak
  from public.platform_billing_user_peaks p
  where p.tenant_id = p_tenant_id
    and p.usage_year = p_year
    and p.usage_month = p_month;

  return greatest(coalesce(peak, 0), current_count, 1);
end;
$$;

revoke all on function public.platform_usage_peak(uuid, integer, integer) from public, anon;
grant execute on function public.platform_usage_peak(uuid, integer, integer) to authenticated, service_role;

create or replace function public.platform_allocate_invoice_number()
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  settings jsonb;
  prefix text;
  next_number integer;
  allocated text;
begin
  select pc.config_value
  into settings
  from public.platform_configurations pc
  where pc.config_key = 'platform_billing'
  for update;

  prefix := coalesce(nullif(btrim(settings->>'invoice_prefix'), ''), 'AD-');
  next_number := greatest(coalesce((settings->>'next_invoice_number')::integer, 1), 1);
  allocated := prefix || lpad(next_number::text, 4, '0');

  update public.platform_configurations
  set config_value = jsonb_set(settings, '{next_invoice_number}', to_jsonb(next_number + 1), true)
  where config_key = 'platform_billing';

  return allocated;
end;
$$;

revoke all on function public.platform_allocate_invoice_number() from public, anon, authenticated;
grant execute on function public.platform_allocate_invoice_number() to service_role;

-- ---------------------------------------------------------------------------
-- Super Admin RPCs
-- ---------------------------------------------------------------------------

create or replace function public.super_admin_get_platform_billing()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.require_super_admin();
  perform public.platform_refresh_overdue_invoices();
  return public.platform_billing_settings();
end;
$$;

create or replace function public.super_admin_save_platform_billing(p_settings jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_settings jsonb;
  next_settings jsonb;
begin
  perform public.require_super_admin();

  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'Billing settings are required';
  end if;

  select pc.config_value
  into current_settings
  from public.platform_configurations pc
  where pc.config_key = 'platform_billing'
  for update;

  current_settings := coalesce(current_settings, '{}'::jsonb);
  next_settings := current_settings || jsonb_build_object(
    'base_price_monthly', greatest(coalesce((p_settings->>'base_price_monthly')::numeric, (current_settings->>'base_price_monthly')::numeric, 499), 0),
    'additional_user_price', greatest(coalesce((p_settings->>'additional_user_price')::numeric, (current_settings->>'additional_user_price')::numeric, 199), 0),
    'currency_code', 'ZAR',
    'invoice_prefix', coalesce(nullif(btrim(p_settings->>'invoice_prefix'), ''), current_settings->>'invoice_prefix', 'AD-'),
    'payment_terms_days', greatest(coalesce((p_settings->>'payment_terms_days')::integer, (current_settings->>'payment_terms_days')::integer, 7), 1),
    'vat_enabled', coalesce((p_settings->>'vat_enabled')::boolean, (current_settings->>'vat_enabled')::boolean, false),
    'vat_rate', greatest(coalesce((p_settings->>'vat_rate')::numeric, (current_settings->>'vat_rate')::numeric, 15), 0),
    'company_name', coalesce(p_settings->>'company_name', current_settings->>'company_name', ''),
    'company_registration_number', coalesce(p_settings->>'company_registration_number', current_settings->>'company_registration_number', ''),
    'company_vat_number', coalesce(p_settings->>'company_vat_number', current_settings->>'company_vat_number', ''),
    'company_email', coalesce(p_settings->>'company_email', current_settings->>'company_email', ''),
    'company_phone', coalesce(p_settings->>'company_phone', current_settings->>'company_phone', ''),
    'company_address', coalesce(p_settings->>'company_address', current_settings->>'company_address', ''),
    'bank_account_holder', coalesce(p_settings->>'bank_account_holder', current_settings->>'bank_account_holder', ''),
    'bank_name', coalesce(p_settings->>'bank_name', current_settings->>'bank_name', ''),
    'bank_account_number', coalesce(p_settings->>'bank_account_number', current_settings->>'bank_account_number', ''),
    'bank_branch_code', coalesce(p_settings->>'bank_branch_code', current_settings->>'bank_branch_code', ''),
    'bank_account_type', coalesce(p_settings->>'bank_account_type', current_settings->>'bank_account_type', ''),
    'paystack_enabled', coalesce((p_settings->>'paystack_enabled')::boolean, (current_settings->>'paystack_enabled')::boolean, false),
    'next_invoice_number', coalesce((current_settings->>'next_invoice_number')::integer, 1)
  );

  insert into public.platform_configurations (config_key, config_value, description)
  values ('platform_billing', next_settings, 'AlliDesk subscription prices, invoice numbering, company and banking details, VAT, and Paystack availability.')
  on conflict (config_key) do update
  set config_value = excluded.config_value,
      description = excluded.description;

  update public.subscription_plans
  set price_monthly = (next_settings->>'base_price_monthly')::numeric,
      description = 'R' || trim(to_char((next_settings->>'base_price_monthly')::numeric, 'FM999999990'))
        || ' for the first user, plus R'
        || trim(to_char((next_settings->>'additional_user_price')::numeric, 'FM999999990'))
        || ' for every extra user',
      metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
        'pricing_model', 'per_user',
        'additional_user_price', (next_settings->>'additional_user_price')::numeric
      )
  where plan_code = 'paid'
    and deleted_at is null;

  perform public.super_admin_write_audit_log(
    'platform_billing_settings_updated',
    null,
    null,
    null,
    jsonb_build_object(
      'base_price_monthly', next_settings->>'base_price_monthly',
      'additional_user_price', next_settings->>'additional_user_price',
      'vat_enabled', next_settings->>'vat_enabled',
      'paystack_enabled', next_settings->>'paystack_enabled'
    )
  );

  return next_settings;
end;
$$;

create or replace function public.super_admin_practice_plan_cost(p_tenant_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  settings jsonb;
  plan_code text;
  plan_name text;
  active_users integer;
  pending_invites integer := 0;
  additional_users integer;
  monthly_cost numeric(12, 2);
begin
  perform public.require_super_admin();
  settings := public.platform_billing_settings();

  select sp.plan_code, sp.plan_name
  into plan_code, plan_name
  from public.tenant_subscriptions ts
  left join public.subscription_plans sp on sp.id = ts.subscription_plan_id
  where ts.tenant_id = p_tenant_id
    and ts.deleted_at is null
  limit 1;

  plan_code := public.platform_canonical_plan_code(plan_code);
  active_users := public.platform_active_user_count(p_tenant_id);

  if to_regclass('public.practice_staff_invites') is not null then
    execute $q$
      select count(*)::integer
      from public.practice_staff_invites psi
      where psi.tenant_id = $1
        and psi.accepted_at is null
    $q$
    into pending_invites
    using p_tenant_id;
  end if;

  if plan_code = 'free' then
    monthly_cost := 0;
    additional_users := greatest(active_users - 1, 0);
  else
    additional_users := greatest(active_users - 1, 0);
    monthly_cost := coalesce((settings->>'base_price_monthly')::numeric, 499)
      + (additional_users * coalesce((settings->>'additional_user_price')::numeric, 199));
  end if;

  return jsonb_build_object(
    'plan_code', plan_code,
    'plan_name', case when plan_code = 'free' then 'Free' else coalesce(plan_name, 'AlliDesk') end,
    'active_user_count', active_users,
    'pending_invite_count', pending_invites,
    'billable_user_count', case when plan_code = 'free' then 0 else greatest(active_users, 1) end,
    'additional_user_count', case when plan_code = 'free' then 0 else additional_users end,
    'base_price_monthly', coalesce((settings->>'base_price_monthly')::numeric, 499),
    'additional_user_price', coalesce((settings->>'additional_user_price')::numeric, 199),
    'monthly_cost', monthly_cost,
    'currency_code', 'ZAR'
  );
end;
$$;

create or replace function public.super_admin_generate_platform_invoices(p_usage_year integer, p_usage_month integer)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  settings jsonb;
  tenant_row record;
  plan_code text;
  peak_users integer;
  additional_users integer;
  base_price numeric(12, 2);
  extra_price numeric(12, 2);
  subtotal numeric(12, 2);
  vat_enabled boolean;
  vat_rate numeric(5, 2);
  vat_amount numeric(12, 2);
  total numeric(12, 2);
  invoice_date date;
  due_date date;
  month_label text;
  created_count integer := 0;
  skipped_free integer := 0;
  skipped_existing integer := 0;
  line_items jsonb;
begin
  perform public.require_super_admin();

  if p_usage_year is null or p_usage_month is null or p_usage_month < 1 or p_usage_month > 12 then
    raise exception 'Choose the month of use';
  end if;

  if make_date(p_usage_year, p_usage_month, 1) >= date_trunc('month', timezone('Africa/Johannesburg', now()))::date then
    raise exception 'AlliDesk invoices are dated after the month of use. Choose a finished month.';
  end if;

  settings := public.platform_billing_settings();
  base_price := coalesce((settings->>'base_price_monthly')::numeric, 499);
  extra_price := coalesce((settings->>'additional_user_price')::numeric, 199);
  vat_enabled := coalesce((settings->>'vat_enabled')::boolean, false);
  vat_rate := case when vat_enabled then coalesce((settings->>'vat_rate')::numeric, 15) else 0 end;
  invoice_date := (make_date(p_usage_year, p_usage_month, 1) + interval '1 month')::date;
  due_date := invoice_date + greatest(coalesce((settings->>'payment_terms_days')::integer, 7), 1);
  month_label := public.platform_month_label(p_usage_year, p_usage_month);

  for tenant_row in
    select t.id, t.practice_name, t.primary_contact_name, t.primary_contact_email, t.tenant_status
    from public.tenants t
    where t.deleted_at is null
      and t.tenant_status not in ('cancelled', 'archived')
  loop
    select public.platform_canonical_plan_code(sp.plan_code)
    into plan_code
    from public.tenant_subscriptions ts
    left join public.subscription_plans sp on sp.id = ts.subscription_plan_id
    where ts.tenant_id = tenant_row.id
      and ts.deleted_at is null
    limit 1;

    if coalesce(plan_code, 'paid') = 'free' then
      skipped_free := skipped_free + 1;
      continue;
    end if;

    if exists (
      select 1
      from public.platform_invoices pi
      where pi.tenant_id = tenant_row.id
        and pi.usage_year = p_usage_year
        and pi.usage_month = p_usage_month
        and pi.deleted_at is null
    ) then
      skipped_existing := skipped_existing + 1;
      continue;
    end if;

    peak_users := public.platform_usage_peak(tenant_row.id, p_usage_year, p_usage_month);
    additional_users := greatest(peak_users - 1, 0);
    subtotal := base_price + (additional_users * extra_price);
    vat_amount := case when vat_enabled then round(subtotal * vat_rate / 100.0, 2) else 0 end;
    total := subtotal + vat_amount;
    line_items := jsonb_build_array(
      jsonb_build_object(
        'description', 'AlliDesk subscription, ' || month_label,
        'detail', 'Platform fee for 1 user',
        'quantity', 1,
        'unit_price', base_price,
        'line_total', base_price
      )
    );
    if additional_users > 0 then
      line_items := line_items || jsonb_build_array(
        jsonb_build_object(
          'description', 'Additional users x ' || additional_users::text || ' at R' || trim(to_char(extra_price, 'FM999999990')),
          'detail', 'Highest active user count in ' || month_label,
          'quantity', additional_users,
          'unit_price', extra_price,
          'line_total', additional_users * extra_price
        )
      );
    end if;

    insert into public.platform_invoices (
      tenant_id, invoice_status, usage_year, usage_month, usage_month_label,
      invoice_date, due_date, billable_user_count, additional_user_count,
      base_price, additional_user_price, subtotal_amount, vat_enabled, vat_rate, vat_amount, total_amount,
      payment_reference, recipient_email, recipient_name, practice_name, line_items, issuer_snapshot
    )
    values (
      tenant_row.id, 'draft', p_usage_year, p_usage_month, month_label,
      invoice_date, due_date, peak_users, additional_users,
      base_price, extra_price, subtotal, vat_enabled, vat_rate, vat_amount, total,
      tenant_row.practice_name, tenant_row.primary_contact_email, tenant_row.primary_contact_name, tenant_row.practice_name,
      line_items, settings
    );
    created_count := created_count + 1;
  end loop;

  perform public.super_admin_write_audit_log(
    'platform_invoices_generated',
    null, null, null,
    jsonb_build_object(
      'usage_year', p_usage_year,
      'usage_month', p_usage_month,
      'created_count', created_count,
      'skipped_free', skipped_free,
      'skipped_existing', skipped_existing
    )
  );

  return jsonb_build_object(
    'created_count', created_count,
    'skipped_free', skipped_free,
    'skipped_existing', skipped_existing,
    'usage_month_label', month_label,
    'invoice_date', invoice_date
  );
end;
$$;

create or replace function public.super_admin_list_platform_invoices()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.require_super_admin();
  perform public.platform_refresh_overdue_invoices();

  return coalesce((
    select jsonb_agg(public.platform_invoice_payload(pi) order by pi.invoice_date desc, pi.created_at desc)
    from public.platform_invoices pi
    where pi.deleted_at is null
  ), '[]'::jsonb);
end;
$$;

create or replace function public.platform_invoice_payload(pi public.platform_invoices)
returns jsonb
language sql
stable
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'id', pi.id,
    'tenant_id', pi.tenant_id,
    'practice_name', pi.practice_name,
    'invoice_number', pi.invoice_number,
    'invoice_status', public.platform_invoice_display_status(pi.invoice_status, pi.due_date),
    'usage_year', pi.usage_year,
    'usage_month', pi.usage_month,
    'usage_month_label', pi.usage_month_label,
    'invoice_date', pi.invoice_date,
    'due_date', pi.due_date,
    'billable_user_count', pi.billable_user_count,
    'additional_user_count', pi.additional_user_count,
    'base_price', pi.base_price,
    'additional_user_price', pi.additional_user_price,
    'subtotal_amount', pi.subtotal_amount,
    'vat_enabled', pi.vat_enabled,
    'vat_rate', pi.vat_rate,
    'vat_amount', pi.vat_amount,
    'total_amount', pi.total_amount,
    'currency_code', pi.currency_code,
    'payment_reference', pi.payment_reference,
    'payment_provider', pi.payment_provider,
    'provider_reference', pi.provider_reference,
    'provider_status', pi.provider_status,
    'paid_at', pi.paid_at,
    'paid_method', pi.paid_method,
    'sent_at', pi.sent_at,
    'recipient_email', pi.recipient_email,
    'recipient_name', pi.recipient_name,
    'line_items', pi.line_items,
    'issuer_snapshot', pi.issuer_snapshot
  );
$$;

create or replace function public.super_admin_send_platform_invoices(p_invoice_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  invoice_row public.platform_invoices%rowtype;
  sent_count integer := 0;
  skipped_count integer := 0;
  allocated_number text;
begin
  perform public.require_super_admin();

  if p_invoice_ids is null or array_length(p_invoice_ids, 1) is null then
    raise exception 'Choose at least one invoice to send';
  end if;

  for invoice_row in
    select *
    from public.platform_invoices pi
    where pi.id = any(p_invoice_ids)
      and pi.deleted_at is null
    for update
  loop
    if invoice_row.invoice_status = 'paid' then
      skipped_count := skipped_count + 1;
      continue;
    end if;

    if invoice_row.recipient_email is null or invoice_row.recipient_email !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
      raise exception 'Add a primary contact email for % before sending the invoice', invoice_row.practice_name;
    end if;

    if invoice_row.invoice_number is null then
      allocated_number := public.platform_allocate_invoice_number();
    else
      allocated_number := invoice_row.invoice_number;
    end if;

    update public.platform_invoices
    set invoice_number = allocated_number,
        invoice_status = case
          when due_date < (timezone('Africa/Johannesburg', now()))::date then 'overdue'
          else 'sent'
        end,
        payment_reference = allocated_number,
        sent_at = now()
    where id = invoice_row.id;

    insert into public.workflow_event_outbox (
      tenant_id, event_type, source_domain, source_table, source_record_id,
      idempotency_key, payload, processing_status
    )
    values (
      invoice_row.tenant_id,
      'platform_invoice_sent',
      'system',
      'platform_invoices',
      invoice_row.id,
      'email-v1:platform_invoice_sent:' || invoice_row.id::text || ':' || allocated_number,
      jsonb_build_object(
        'platform_invoice_id', invoice_row.id,
        'invoice_number', allocated_number,
        'recipient_email', invoice_row.recipient_email,
        'recipient_name', invoice_row.recipient_name,
        'practice_name', invoice_row.practice_name
      ),
      'pending'
    )
    on conflict (tenant_id, idempotency_key) where deleted_at is null do nothing;

    sent_count := sent_count + 1;
  end loop;

  perform public.super_admin_write_audit_log(
    'platform_invoices_sent',
    null, null, null,
    jsonb_build_object('sent_count', sent_count, 'skipped_count', skipped_count)
  );

  return jsonb_build_object('sent_count', sent_count, 'skipped_count', skipped_count);
end;
$$;

create or replace function public.super_admin_mark_platform_invoice_paid(
  p_invoice_id uuid,
  p_paid_method text default 'eft'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  invoice_row public.platform_invoices%rowtype;
  method text := coalesce(nullif(btrim(p_paid_method), ''), 'eft');
begin
  perform public.require_super_admin();

  if method not in ('eft', 'manual') then
    raise exception 'Mark paid with EFT, or leave Paystack to the payment webhook';
  end if;

  select *
  into invoice_row
  from public.platform_invoices
  where id = p_invoice_id
    and deleted_at is null
  for update;

  if invoice_row.id is null then
    raise exception 'Invoice not found';
  end if;

  if invoice_row.invoice_status = 'draft' then
    raise exception 'Send the invoice before marking it paid';
  end if;

  update public.platform_invoices
  set invoice_status = 'paid',
      paid_at = now(),
      paid_method = method,
      payment_provider = 'eft',
      provider_status = 'paid'
  where id = invoice_row.id;

  perform public.super_admin_write_audit_log(
    'platform_invoice_marked_paid',
    invoice_row.tenant_id, null, null,
    jsonb_build_object('invoice_id', invoice_row.id, 'paid_method', method)
  );

  return public.platform_invoice_payload((select pi from public.platform_invoices pi where pi.id = invoice_row.id));
end;
$$;

-- Paystack webhook plug-in. service_role only. No live Paystack calls.
create or replace function public.platform_mark_invoice_paid_from_provider(
  p_invoice_id uuid,
  p_provider text,
  p_provider_reference text,
  p_provider_status text default 'paid'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  invoice_row public.platform_invoices%rowtype;
begin
  if p_provider is null or p_provider <> 'paystack' then
    raise exception 'Unsupported payment provider';
  end if;

  select *
  into invoice_row
  from public.platform_invoices
  where id = p_invoice_id
    and deleted_at is null
  for update;

  if invoice_row.id is null then
    raise exception 'Invoice not found';
  end if;

  if invoice_row.invoice_status = 'draft' then
    raise exception 'Draft invoices cannot be marked paid by a payment provider';
  end if;

  if invoice_row.invoice_status = 'paid' then
    return public.platform_invoice_payload(invoice_row);
  end if;

  update public.platform_invoices
  set invoice_status = 'paid',
      paid_at = now(),
      paid_method = 'paystack',
      payment_provider = 'paystack',
      provider_reference = nullif(btrim(coalesce(p_provider_reference, '')), ''),
      provider_status = coalesce(nullif(btrim(p_provider_status), ''), 'paid')
  where id = invoice_row.id
  returning * into invoice_row;

  return public.platform_invoice_payload(invoice_row);
end;
$$;

-- ---------------------------------------------------------------------------
-- Practice admin read
-- ---------------------------------------------------------------------------

create or replace function public.practice_admin_platform_billing(p_tenant_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  tenant_id uuid := p_tenant_id;
  settings jsonb;
  plan_code text;
  plan_name text;
  active_users integer;
  additional_users integer;
  monthly_cost numeric(12, 2);
begin
  if auth.uid() is null then
    raise exception 'Sign in to view AlliDesk billing';
  end if;

  if tenant_id is null or not public.has_tenant_role(tenant_id, array['admin']) then
    raise exception 'Practice admin access required';
  end if;

  perform public.platform_refresh_overdue_invoices();
  settings := public.platform_billing_settings();

  select sp.plan_code, sp.plan_name
  into plan_code, plan_name
  from public.tenant_subscriptions ts
  left join public.subscription_plans sp on sp.id = ts.subscription_plan_id
  where ts.tenant_id = tenant_id
    and ts.deleted_at is null
  limit 1;

  plan_code := public.platform_canonical_plan_code(plan_code);
  active_users := public.platform_active_user_count(tenant_id);
  additional_users := greatest(active_users - 1, 0);
  monthly_cost := case
    when plan_code = 'free' then 0
    else coalesce((settings->>'base_price_monthly')::numeric, 499)
      + (additional_users * coalesce((settings->>'additional_user_price')::numeric, 199))
  end;

  return jsonb_build_object(
    'plan_code', plan_code,
    'plan_name', case when plan_code = 'free' then 'Free' else coalesce(plan_name, 'AlliDesk') end,
    'active_user_count', active_users,
    'additional_user_count', case when plan_code = 'free' then 0 else additional_users end,
    'base_price_monthly', coalesce((settings->>'base_price_monthly')::numeric, 499),
    'additional_user_price', coalesce((settings->>'additional_user_price')::numeric, 199),
    'monthly_cost', monthly_cost,
    'currency_code', 'ZAR',
    'paystack_enabled', coalesce((settings->>'paystack_enabled')::boolean, false),
    'payment_terms_days', coalesce((settings->>'payment_terms_days')::integer, 7),
    'bank_account_holder', coalesce(settings->>'bank_account_holder', ''),
    'bank_name', coalesce(settings->>'bank_name', ''),
    'bank_account_number', coalesce(settings->>'bank_account_number', ''),
    'bank_branch_code', coalesce(settings->>'bank_branch_code', ''),
    'bank_account_type', coalesce(settings->>'bank_account_type', ''),
    'invoices', coalesce((
      select jsonb_agg(public.platform_invoice_payload(pi) order by pi.invoice_date desc)
      from public.platform_invoices pi
      where pi.tenant_id = tenant_id
        and pi.deleted_at is null
        and pi.invoice_status in ('sent', 'paid', 'overdue')
    ), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Keep existing Super Admin create/update working with free and paid
-- ---------------------------------------------------------------------------

create or replace function public.super_admin_create_tenant_onboarding(
  p_practice_name text,
  p_trading_name text default null,
  p_primary_contact_name text default null,
  p_primary_contact_email text default null,
  p_primary_contact_phone text default null,
  p_plan_code text default 'paid',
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
  resolved_plan_code text := public.platform_canonical_plan_code(coalesce(nullif(btrim(p_plan_code), ''), 'paid'));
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
  perform public.platform_record_user_peak(new_tenant_id);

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
    next_plan_code := public.platform_canonical_plan_code(p_plan_code);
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
      'plan_code', next_plan_code
    )
  );

  return jsonb_build_object(
    'tenant_id', tenant_row.id,
    'tenant_status', next_status,
    'plan_code', next_plan_code
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Notifications worker allowlists
-- ---------------------------------------------------------------------------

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
        'practice_onboarding_invited', 'practice_staff_invited', 'feedback_communication',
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

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on function public.platform_month_label(integer, integer) from public, anon;
revoke all on function public.platform_invoice_display_status(text, date) from public, anon;
revoke all on function public.platform_invoice_payload(public.platform_invoices) from public, anon;
revoke all on function public.super_admin_get_platform_billing() from public, anon;
revoke all on function public.super_admin_save_platform_billing(jsonb) from public, anon;
revoke all on function public.super_admin_practice_plan_cost(uuid) from public, anon;
revoke all on function public.super_admin_generate_platform_invoices(integer, integer) from public, anon;
revoke all on function public.super_admin_list_platform_invoices() from public, anon;
revoke all on function public.super_admin_send_platform_invoices(uuid[]) from public, anon;
revoke all on function public.super_admin_mark_platform_invoice_paid(uuid, text) from public, anon;
revoke all on function public.platform_mark_invoice_paid_from_provider(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.practice_admin_platform_billing(uuid) from public, anon;
revoke all on function public.claim_notification_outbox_events(text, integer) from public, anon, authenticated;

grant execute on function public.platform_month_label(integer, integer) to authenticated, service_role;
grant execute on function public.platform_invoice_display_status(text, date) to authenticated, service_role;
grant execute on function public.platform_invoice_payload(public.platform_invoices) to authenticated, service_role;
grant execute on function public.super_admin_get_platform_billing() to authenticated;
grant execute on function public.super_admin_save_platform_billing(jsonb) to authenticated;
grant execute on function public.super_admin_practice_plan_cost(uuid) to authenticated;
grant execute on function public.super_admin_generate_platform_invoices(integer, integer) to authenticated;
grant execute on function public.super_admin_list_platform_invoices() to authenticated;
grant execute on function public.super_admin_send_platform_invoices(uuid[]) to authenticated;
grant execute on function public.super_admin_mark_platform_invoice_paid(uuid, text) to authenticated;
grant execute on function public.platform_mark_invoice_paid_from_provider(uuid, text, text, text) to service_role;
grant execute on function public.practice_admin_platform_billing(uuid) to authenticated;
grant execute on function public.claim_notification_outbox_events(text, integer) to service_role;
grant execute on function public.super_admin_create_tenant_onboarding(text, text, text, text, text, text, text, text, text, text) to authenticated;
grant execute on function public.super_admin_update_tenant_status(uuid, text, text) to authenticated;

comment on function public.platform_mark_invoice_paid_from_provider(uuid, text, text, text) is
  'Marks an AlliDesk invoice Paid from a Paystack webhook. service_role only. No Paystack keys live in this function.';
