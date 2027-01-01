-- Wrap-up invoice confirmation is the final thumbs-up.
-- Confirming in wrap-up issues the invoice and delivers it from practice settings.
-- Responsible-party gaps no longer park invoices for Finance review.
--
-- FILE ONLY. Do not apply this migration from the pull request.
-- Apply it only after review. Do not auto-issue repaired drafts.
-- Timestamp is after 20270101192000 as requested.

-- ---------------------------------------------------------------------------
-- 1. Monthly statement membership so issued invoices can attach automatically.
-- ---------------------------------------------------------------------------

create table if not exists public.patient_statements (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  patient_id uuid not null references public.patients(id) on delete restrict,
  responsible_party_id uuid references public.responsible_parties(id) on delete set null,
  period_year integer not null,
  period_month integer not null,
  statement_number text,
  statement_status text not null default 'open',
  metadata jsonb not null default '{}'::jsonb,
  created_by_profile_id uuid references public.profiles(id) on delete set null,
  updated_by_profile_id uuid references public.profiles(id) on delete set null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint patient_statements_period_month_check check (period_month between 1 and 12),
  constraint patient_statements_status_check check (statement_status in ('open', 'issued', 'cancelled'))
);

create unique index if not exists patient_statements_one_open_period_idx
  on public.patient_statements (tenant_id, patient_id, period_year, period_month)
  where deleted_at is null;

create table if not exists public.patient_statement_invoices (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  statement_id uuid not null references public.patient_statements(id) on delete restrict,
  invoice_id uuid not null references public.invoices(id) on delete restrict,
  created_by_profile_id uuid references public.profiles(id) on delete set null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists patient_statement_invoices_one_invoice_idx
  on public.patient_statement_invoices (invoice_id)
  where deleted_at is null;

alter table public.patient_statements enable row level security;
alter table public.patient_statement_invoices enable row level security;

drop policy if exists "wrap-up staff can read patient statements" on public.patient_statements;
create policy "wrap-up staff can read patient statements"
on public.patient_statements
for select
to authenticated
using (
  deleted_at is null
  and public.has_tenant_role(tenant_id, array['admin', 'finance', 'therapist', 'receptionist'])
);

drop policy if exists "wrap-up staff can read patient statement invoices" on public.patient_statement_invoices;
create policy "wrap-up staff can read patient statement invoices"
on public.patient_statement_invoices
for select
to authenticated
using (
  deleted_at is null
  and public.has_tenant_role(tenant_id, array['admin', 'finance', 'therapist', 'receptionist'])
);

revoke all on public.patient_statements from anon, authenticated;
revoke all on public.patient_statement_invoices from anon, authenticated;
grant select on public.patient_statements to authenticated;
grant select on public.patient_statement_invoices to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Wrap-up staff can read the invoice records the wizard needs.
-- Writes still go through approved RPCs.
-- ---------------------------------------------------------------------------

drop policy if exists "tenant finance users can read invoices" on public.invoices;
drop policy if exists "wrap-up staff can read invoices" on public.invoices;
create policy "wrap-up staff can read invoices"
on public.invoices
for select
to authenticated
using (
  deleted_at is null
  and public.has_tenant_role(tenant_id, array['admin', 'finance', 'therapist', 'receptionist'])
);

drop policy if exists "tenant finance users can read invoice lines" on public.invoice_lines;
drop policy if exists "wrap-up staff can read invoice lines" on public.invoice_lines;
create policy "wrap-up staff can read invoice lines"
on public.invoice_lines
for select
to authenticated
using (
  deleted_at is null
  and public.has_tenant_role(tenant_id, array['admin', 'finance', 'therapist', 'receptionist'])
);

drop policy if exists "tenant finance users can read invoice party snapshots" on public.invoice_party_snapshots;
drop policy if exists "wrap-up staff can read invoice party snapshots" on public.invoice_party_snapshots;
create policy "wrap-up staff can read invoice party snapshots"
on public.invoice_party_snapshots
for select
to authenticated
using (
  deleted_at is null
  and public.has_tenant_role(tenant_id, array['admin', 'finance', 'therapist', 'receptionist'])
);

drop policy if exists "tenant finance users can read invoice issuer snapshots" on public.invoice_issuer_snapshots;
drop policy if exists "wrap-up staff can read invoice issuer snapshots" on public.invoice_issuer_snapshots;
create policy "wrap-up staff can read invoice issuer snapshots"
on public.invoice_issuer_snapshots
for select
to authenticated
using (
  deleted_at is null
  and public.has_tenant_role(tenant_id, array['admin', 'finance', 'therapist', 'receptionist'])
);

drop policy if exists "tenant admins and finance users can read billing settings" on public.billing_settings;
drop policy if exists "wrap-up staff can read billing settings" on public.billing_settings;
create policy "wrap-up staff can read billing settings"
on public.billing_settings
for select
to authenticated
using (
  deleted_at is null
  and public.has_tenant_role(tenant_id, array['admin', 'finance', 'therapist', 'receptionist'])
);

-- ---------------------------------------------------------------------------
-- 3. Helpers
-- ---------------------------------------------------------------------------

create or replace function public.patient_has_self_billing_details(
  first_name_input text,
  last_name_input text,
  email_input text,
  phone_input text
)
returns boolean
language sql
immutable
as $$
  select
    nullif(btrim(concat_ws(' ', first_name_input, last_name_input)), '') is not null
    and (
      nullif(btrim(coalesce(email_input, '')), '') is not null
      or nullif(btrim(coalesce(phone_input, '')), '') is not null
    );
$$;

create or replace function public.responsible_party_has_billing_details(
  full_name_input text,
  email_input text,
  phone_input text
)
returns boolean
language sql
immutable
as $$
  select
    nullif(btrim(coalesce(full_name_input, '')), '') is not null
    and (
      nullif(btrim(coalesce(email_input, '')), '') is not null
      or nullif(btrim(coalesce(phone_input, '')), '') is not null
    );
$$;

create or replace function public.ensure_patient_self_responsible_party(
  target_tenant_id uuid,
  target_patient_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_variable
declare
  patient_record public.patients%rowtype;
  existing_id uuid;
  created_id uuid;
  v_patient_full_name text;
begin
  select p.*
  into patient_record
  from public.patients p
  where p.id = target_patient_id
    and p.tenant_id = target_tenant_id
    and p.deleted_at is null;

  if patient_record.id is null then
    raise exception 'Invoice patient not found';
  end if;

  if not public.patient_has_self_billing_details(patient_record.first_name, patient_record.last_name, patient_record.email, patient_record.phone) then
    return null;
  end if;

  v_patient_full_name := btrim(patient_record.first_name || ' ' || patient_record.last_name);

  select rp.id
  into existing_id
  from public.responsible_parties rp
  where rp.tenant_id = target_tenant_id
    and rp.patient_id = target_patient_id
    and rp.deleted_at is null
    and lower(coalesce(rp.relationship_to_patient, '')) in ('self', 'patient')
  order by rp.is_billing_contact desc, rp.created_at asc
  limit 1;

  update public.responsible_parties rp
  set
    is_billing_contact = false,
    is_primary = false,
    updated_by_profile_id = auth.uid()
  where rp.tenant_id = target_tenant_id
    and rp.patient_id = target_patient_id
    and rp.deleted_at is null
    and (existing_id is null or rp.id <> existing_id);

  if existing_id is not null then
    update public.responsible_parties rp
    set
      full_name = coalesce(nullif(btrim(rp.full_name), ''), v_patient_full_name),
      email = coalesce(nullif(btrim(rp.email), ''), patient_record.email),
      phone = coalesce(nullif(btrim(rp.phone), ''), patient_record.phone),
      is_billing_contact = true,
      is_primary = true,
      relationship_to_patient = 'self',
      party_type = 'person',
      account_responsibility_status = 'active',
      updated_by_profile_id = auth.uid()
    where rp.id = existing_id;
    return existing_id;
  end if;

  insert into public.responsible_parties (
    tenant_id, patient_id, full_name, email, phone, relationship_to_patient,
    party_type, is_billing_contact, is_primary, account_responsibility_status,
    created_by_profile_id, updated_by_profile_id
  )
  values (
    target_tenant_id, target_patient_id, v_patient_full_name, patient_record.email, patient_record.phone, 'self',
    'person', true, true, 'active',
    auth.uid(), auth.uid()
  )
  returning id into created_id;

  return created_id;
end;
$$;

create or replace function public.invoice_billing_cycle(target_tenant_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  cycle text;
begin
  select bs.metadata ->> 'billing_cycle'
  into cycle
  from public.billing_settings bs
  where bs.tenant_id = target_tenant_id
    and bs.deleted_at is null
  order by bs.created_at desc
  limit 1;
  return cycle;
end;
$$;

create or replace function public.invoice_should_email_immediately(target_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(public.invoice_billing_cycle(target_tenant_id), 'per_invoice') <> 'per_statement';
$$;

create or replace function public.invoice_should_attach_statement(target_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.invoice_billing_cycle(target_tenant_id) is null
      or public.invoice_billing_cycle(target_tenant_id) = 'per_statement';
$$;

create or replace function public.refresh_invoice_party_snapshot_from_billing(target_invoice_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_variable
declare
  invoice_record public.invoices%rowtype;
  patient_record public.patients%rowtype;
  responsible_party_record public.responsible_parties%rowtype;
  v_patient_full_name text;
  self_billing boolean := false;
begin
  select i.* into invoice_record
  from public.invoices i
  where i.id = target_invoice_id
    and i.deleted_at is null;

  if invoice_record.id is null then
    return;
  end if;

  select p.* into patient_record
  from public.patients p
  where p.id = invoice_record.patient_id
    and p.deleted_at is null;

  v_patient_full_name := btrim(patient_record.first_name || ' ' || patient_record.last_name);

  if invoice_record.responsible_party_id is not null then
    select rp.* into responsible_party_record
    from public.responsible_parties rp
    where rp.id = invoice_record.responsible_party_id
      and rp.deleted_at is null;
  end if;

  if responsible_party_record.id is null then
    select rp.* into responsible_party_record
    from public.responsible_parties rp
    where rp.tenant_id = invoice_record.tenant_id
      and rp.patient_id = invoice_record.patient_id
      and rp.deleted_at is null
    order by rp.is_billing_contact desc, rp.is_primary desc, rp.created_at asc
    limit 1;
  end if;

  self_billing := responsible_party_record.id is null
    or lower(coalesce(responsible_party_record.relationship_to_patient, '')) in ('self', 'patient');

  update public.invoice_party_snapshots ips
  set
    responsible_party_id = responsible_party_record.id,
    responsible_party_name = coalesce(responsible_party_record.full_name, v_patient_full_name),
    responsible_party_type = coalesce(responsible_party_record.party_type, 'person'),
    relationship_to_patient = case when self_billing then 'self' else responsible_party_record.relationship_to_patient end,
    responsible_party_id_number = coalesce(responsible_party_record.id_number, patient_record.id_number),
    billing_email = coalesce(nullif(btrim(responsible_party_record.email), ''), patient_record.email),
    billing_phone = coalesce(nullif(btrim(responsible_party_record.phone), ''), patient_record.phone),
    organisation_name = responsible_party_record.organisation_name,
    snapshot = coalesce(ips.snapshot, '{}'::jsonb) || jsonb_build_object('self_billing_patient', self_billing),
    updated_by_profile_id = auth.uid()
  where ips.invoice_id = invoice_record.id
    and ips.tenant_id = invoice_record.tenant_id
    and ips.deleted_at is null;

  if responsible_party_record.id is not null then
    update public.invoices i
    set
      responsible_party_id = responsible_party_record.id,
      metadata = coalesce(i.metadata, '{}'::jsonb) || jsonb_build_object('self_billing_patient', self_billing),
      updated_by_profile_id = auth.uid()
    where i.id = invoice_record.id;
  end if;
end;
$$;

create or replace function public.invoice_billing_details_complete(target_invoice_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  invoice_record public.invoices%rowtype;
  party public.invoice_party_snapshots%rowtype;
begin
  select i.* into invoice_record from public.invoices i where i.id = target_invoice_id and i.deleted_at is null;
  if invoice_record.id is null then
    return false;
  end if;
  select ips.* into party
  from public.invoice_party_snapshots ips
  where ips.invoice_id = invoice_record.id
    and ips.deleted_at is null
  limit 1;
  return public.responsible_party_has_billing_details(
    coalesce(party.responsible_party_name, party.patient_full_name),
    party.billing_email,
    party.billing_phone
  );
end;
$$;

create or replace function public.apply_invoice_delivery(target_invoice_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_variable
declare
  invoice_record public.invoices%rowtype;
  party public.invoice_party_snapshots%rowtype;
  practice_tz text;
  local_date date;
  v_period_year integer;
  v_period_month integer;
  month_label text;
  v_statement_id uuid;
  should_email boolean;
  should_statement boolean;
  recipient_email text;
  delivery jsonb;
begin
  select i.* into invoice_record
  from public.invoices i
  where i.id = target_invoice_id
    and i.deleted_at is null
  for update;

  if invoice_record.id is null or invoice_record.issued_at is null then
    return '{}'::jsonb;
  end if;

  select ips.* into party
  from public.invoice_party_snapshots ips
  where ips.invoice_id = invoice_record.id
    and ips.deleted_at is null
  limit 1;

  recipient_email := nullif(btrim(coalesce(party.billing_email, '')), '');
  should_email := public.invoice_should_email_immediately(invoice_record.tenant_id);
  should_statement := public.invoice_should_attach_statement(invoice_record.tenant_id);

  select coalesce(pp.default_time_zone, 'Africa/Johannesburg')
  into practice_tz
  from public.practice_profiles pp
  where pp.tenant_id = invoice_record.tenant_id
    and pp.deleted_at is null
  limit 1;
  practice_tz := coalesce(practice_tz, 'Africa/Johannesburg');
  local_date := (now() at time zone practice_tz)::date;
  v_period_year := extract(year from local_date)::integer;
  v_period_month := extract(month from local_date)::integer;
  month_label := trim(to_char(local_date, 'FMMonth'));

  if should_statement then
    select ps.id into v_statement_id
    from public.patient_statements ps
    where ps.tenant_id = invoice_record.tenant_id
      and ps.patient_id = invoice_record.patient_id
      and ps.period_year = v_period_year
      and ps.period_month = v_period_month
      and ps.deleted_at is null
    limit 1;

    if v_statement_id is null then
      insert into public.patient_statements (
        tenant_id, patient_id, responsible_party_id, period_year, period_month,
        statement_status, created_by_profile_id, updated_by_profile_id
      )
      values (
        invoice_record.tenant_id, invoice_record.patient_id, invoice_record.responsible_party_id,
        v_period_year, v_period_month, 'open', auth.uid(), auth.uid()
      )
      returning id into v_statement_id;
    end if;

    insert into public.patient_statement_invoices (
      tenant_id, statement_id, invoice_id, created_by_profile_id
    )
    select invoice_record.tenant_id, v_statement_id, invoice_record.id, auth.uid()
    where not exists (
      select 1
      from public.patient_statement_invoices psi
      where psi.invoice_id = invoice_record.id
        and psi.deleted_at is null
    );
  end if;

  delivery := jsonb_build_object(
    'emailed', should_email and recipient_email is not null,
    'email_queued', should_email,
    'recipient_email', recipient_email,
    'added_to_statement', should_statement,
    'statement_month', case when should_statement then month_label else null end,
    'statement_year', case when should_statement then v_period_year else null end,
    'invoice_number', invoice_record.invoice_number
  );

  update public.invoices i
  set
    metadata = coalesce(i.metadata, '{}'::jsonb) || jsonb_build_object('delivery', delivery),
    updated_by_profile_id = coalesce(auth.uid(), i.updated_by_profile_id)
  where i.id = invoice_record.id;

  return delivery;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Recreate invoice functions with wrap-up roles and billing rules.
-- ---------------------------------------------------------------------------

create or replace function public.create_draft_invoice_from_session(target_session_id uuid)
returns table (
  invoice_id uuid,
  created_invoice boolean,
  invoice_status text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  session_record public.sessions%rowtype;
  existing_invoice public.invoices%rowtype;
  patient_record public.patients%rowtype;
  responsible_party_record public.responsible_parties%rowtype;
  billing_record public.billing_settings%rowtype;
  practice_record public.practice_profiles%rowtype;
  branding_record public.practice_branding%rowtype;
  therapist_record public.therapist_profiles%rowtype;
  location_record public.practice_locations%rowtype;
  bank_record public.bank_accounts%rowtype;
  registration_record public.professional_registrations%rowtype;
  workflow_event public.session_workflow_events%rowtype;
  new_invoice_id uuid;
  draft_status text := 'draft';
  review_reason text;
  line_count integer;
  patient_is_self_billing boolean := false;
  v_patient_full_name text;
begin
  select s.*
  into session_record
  from public.sessions s
  where s.id = target_session_id
    and s.deleted_at is null
  for update;

  if session_record.id is null then
    raise exception 'Session not found';
  end if;

  if not public.has_tenant_role(session_record.tenant_id, array['admin', 'finance', 'therapist', 'receptionist']) then
    raise exception 'Not allowed to create draft invoices for this session';
  end if;

  if session_record.session_status <> 'completed' then
    raise exception 'Draft invoices can only be created from completed sessions';
  end if;

  select i.*
  into existing_invoice
  from public.invoices i
  where i.tenant_id = session_record.tenant_id
    and i.session_id = session_record.id
    and i.source_type = 'session'
    and i.invoice_status not in ('cancelled', 'voided')
    and i.deleted_at is null;

  if existing_invoice.id is not null then
    invoice_id := existing_invoice.id;
    created_invoice := false;
    invoice_status := existing_invoice.invoice_status;
    return next;
    return;
  end if;

  select swe.*
  into workflow_event
  from public.session_workflow_events swe
  where swe.tenant_id = session_record.tenant_id
    and swe.session_id = session_record.id
    and swe.event_type = 'draft_invoice_requested'
    and swe.deleted_at is null
  order by swe.created_at desc
  limit 1;

  if workflow_event.id is null then
    raise exception 'Session has no draft invoice request event';
  end if;

  select p.*
  into patient_record
  from public.patients p
  where p.id = session_record.patient_id
    and p.tenant_id = session_record.tenant_id
    and p.deleted_at is null;

  if patient_record.id is null then
    raise exception 'Invoice patient not found';
  end if;

  if patient_record.patient_status in ('archived', 'merged') then
    raise exception 'Cannot create draft invoice for archived or merged patient';
  end if;

  v_patient_full_name := btrim(patient_record.first_name || ' ' || patient_record.last_name);

  select rp.*
  into responsible_party_record
  from public.responsible_parties rp
  where rp.tenant_id = session_record.tenant_id
    and rp.patient_id = session_record.patient_id
    and rp.deleted_at is null
  order by rp.is_billing_contact desc, rp.is_primary desc, rp.created_at asc
  limit 1;

  select bs.*
  into billing_record
  from public.billing_settings bs
  where bs.tenant_id = session_record.tenant_id
    and bs.deleted_at is null
  order by bs.created_at desc
  limit 1;

  select pp.*
  into practice_record
  from public.practice_profiles pp
  where pp.tenant_id = session_record.tenant_id
    and pp.deleted_at is null
  order by pp.created_at desc
  limit 1;

  select pb.*
  into branding_record
  from public.practice_branding pb
  where pb.tenant_id = session_record.tenant_id
    and pb.deleted_at is null
  order by pb.created_at desc
  limit 1;

  if session_record.therapist_profile_id is not null then
    select tp.* into therapist_record
    from public.therapist_profiles tp
    where tp.id = session_record.therapist_profile_id
      and tp.deleted_at is null;

    select pr.* into registration_record
    from public.professional_registrations pr
    where pr.therapist_profile_id = session_record.therapist_profile_id
      and pr.deleted_at is null
      and pr.is_active = true
    order by pr.is_primary desc, pr.created_at asc
    limit 1;
  end if;

  if session_record.practice_location_id is not null then
    select loc.* into location_record
    from public.practice_locations loc
    where loc.id = session_record.practice_location_id
      and loc.deleted_at is null;
  end if;

  bank_record := public.lookup_invoice_bank_account(session_record.tenant_id);

  select count(*)
  into line_count
  from public.session_procedures sp
  where sp.session_id = session_record.id
    and sp.tenant_id = session_record.tenant_id
    and sp.deleted_at is null
    and sp.is_billable = true;

  if line_count = 0 then
    raise exception 'At least one billable session procedure is required';
  end if;

  -- Missing responsible-party details no longer park the invoice.
  -- If the patient has a name plus email or cell, bill the patient as their own responsible party.
  if responsible_party_record.id is null
     or not public.responsible_party_has_billing_details(
       responsible_party_record.full_name,
       responsible_party_record.email,
       responsible_party_record.phone
     ) then
    if public.patient_has_self_billing_details(patient_record.first_name, patient_record.last_name, patient_record.email, patient_record.phone) then
      responsible_party_record.id := public.ensure_patient_self_responsible_party(session_record.tenant_id, patient_record.id);
      select rp.*
      into responsible_party_record
      from public.responsible_parties rp
      where rp.id = responsible_party_record.id;
      patient_is_self_billing := true;
    end if;
  elsif lower(coalesce(responsible_party_record.relationship_to_patient, '')) in ('self', 'patient') then
    patient_is_self_billing := true;
  end if;

  if billing_record.id is null then
    review_reason := concat_ws('; ', review_reason, 'Billing settings require review');
  end if;

  if bank_record.id is null then
    review_reason := concat_ws('; ', review_reason, 'Banking details require review');
  end if;

  if review_reason is not null then
    draft_status := 'review_required';
  end if;

  insert into public.invoices (
    tenant_id,
    patient_id,
    responsible_party_id,
    booking_id,
    session_id,
    therapist_profile_id,
    practice_location_id,
    source_workflow_event_id,
    source_type,
    invoice_status,
    draft_reference,
    invoice_prefix,
    invoice_date,
    service_date,
    due_date,
    payment_terms_days,
    currency_code,
    review_required_at,
    review_required_reason,
    created_by_profile_id,
    updated_by_profile_id,
    metadata
  )
  values (
    session_record.tenant_id,
    session_record.patient_id,
    responsible_party_record.id,
    session_record.booking_id,
    session_record.id,
    session_record.therapist_profile_id,
    session_record.practice_location_id,
    workflow_event.id,
    'session',
    draft_status,
    'DRAFT-' || upper(substr(gen_random_uuid()::text, 1, 8)),
    coalesce(billing_record.invoice_prefix, 'INV'),
    current_date,
    coalesce(session_record.actual_start_at::date, session_record.scheduled_start_at::date, current_date),
    current_date + coalesce(billing_record.payment_terms_days, 7),
    coalesce(billing_record.payment_terms_days, 7),
    coalesce(practice_record.default_currency, 'ZAR'),
    case when draft_status = 'review_required' then now() else null end,
    review_reason,
    auth.uid(),
    auth.uid(),
    jsonb_build_object(
      'source_session_status', session_record.session_status,
      'self_billing_patient', patient_is_self_billing
    )
  )
  returning id into new_invoice_id;

  insert into public.invoice_lines (
    tenant_id,
    invoice_id,
    source_session_procedure_id,
    source_booking_procedure_id,
    source_price_list_item_id,
    therapist_profile_id,
    practice_location_id,
    line_type,
    line_order,
    service_date,
    procedure_name,
    procedure_code,
    description,
    icd10_code,
    quantity,
    unit_price,
    discount_amount,
    adjustment_amount,
    currency_code,
    created_by_profile_id,
    updated_by_profile_id
  )
  select
    sp.tenant_id,
    new_invoice_id,
    sp.id,
    sp.booking_procedure_id,
    sp.price_list_item_id,
    session_record.therapist_profile_id,
    session_record.practice_location_id,
    'session_procedure',
    row_number() over (order by sp.created_at, sp.id),
    coalesce(session_record.actual_start_at::date, session_record.scheduled_start_at::date, current_date),
    sp.procedure_name,
    sp.procedure_code,
    sp.description,
    patient_record.active_icd10_code,
    sp.quantity,
    sp.unit_price,
    sp.discount_amount,
    sp.adjustment_amount,
    sp.currency_code,
    auth.uid(),
    auth.uid()
  from public.session_procedures sp
  where sp.session_id = session_record.id
    and sp.tenant_id = session_record.tenant_id
    and sp.deleted_at is null
    and sp.is_billable = true;

  insert into public.invoice_party_snapshots (
    tenant_id,
    invoice_id,
    patient_id,
    responsible_party_id,
    patient_full_name,
    patient_number,
    patient_date_of_birth,
    patient_id_number,
    patient_icd10_code,
    responsible_party_name,
    responsible_party_type,
    relationship_to_patient,
    responsible_party_id_number,
    billing_email,
    billing_phone,
    organisation_name,
    medical_aid_context,
    snapshot,
    created_by_profile_id,
    updated_by_profile_id
  )
  values (
    session_record.tenant_id,
    new_invoice_id,
    patient_record.id,
    responsible_party_record.id,
    v_patient_full_name,
    patient_record.patient_number,
    patient_record.date_of_birth,
    patient_record.id_number,
    patient_record.active_icd10_code,
    coalesce(responsible_party_record.full_name, v_patient_full_name),
    coalesce(responsible_party_record.party_type, 'person'),
    case when patient_is_self_billing or responsible_party_record.id is null then 'self' else responsible_party_record.relationship_to_patient end,
    case when patient_is_self_billing then patient_record.id_number else responsible_party_record.id_number end,
    coalesce(responsible_party_record.email, patient_record.email),
    coalesce(responsible_party_record.phone, patient_record.phone),
    responsible_party_record.organisation_name,
    jsonb_build_object(
      'member_number', responsible_party_record.medical_aid_member_number,
      'dependant_code', responsible_party_record.medical_aid_dependant_code
    ),
    jsonb_build_object(
      'patient_status', patient_record.patient_status,
      'self_billing_patient', patient_is_self_billing
    ),
    auth.uid(),
    auth.uid()
  );

  insert into public.invoice_issuer_snapshots (
    tenant_id,
    invoice_id,
    practice_profile_id,
    therapist_profile_id,
    practice_location_id,
    bank_account_id,
    practice_legal_name,
    practice_trading_name,
    practice_registration_number,
    practice_tax_number,
    practice_vat_number,
    practice_email,
    practice_phone,
    practice_website,
    practice_address,
    therapist_name,
    therapist_profession,
    therapist_practice_number,
    therapist_registration,
    location_name,
    location_address,
    bank_account_holder,
    bank_name,
    bank_account_number,
    bank_branch_code,
    bank_account_type,
    branding,
    currency_code,
    payment_terms_days,
    snapshot,
    created_by_profile_id,
    updated_by_profile_id
  )
  values (
    session_record.tenant_id,
    new_invoice_id,
    practice_record.id,
    therapist_record.id,
    location_record.id,
    bank_record.id,
    practice_record.legal_name,
    practice_record.trading_name,
    practice_record.business_registration_number,
    practice_record.tax_number,
    practice_record.vat_number,
    practice_record.main_email,
    practice_record.main_phone,
    practice_record.website,
    jsonb_build_object('country', practice_record.default_country),
    therapist_record.display_name,
    therapist_record.profession,
    case
      when coalesce((billing_record.metadata ->> 'allow_therapist_practice_number_overrides')::boolean, false) then therapist_record.practice_number
      else null
    end,
    jsonb_build_object(
      'registration_body', registration_record.registration_body,
      'registration_number', registration_record.registration_number,
      'registration_type', registration_record.registration_type
    ),
    location_record.location_name,
    jsonb_build_object(
      'address_line_1', location_record.address_line_1,
      'address_line_2', location_record.address_line_2,
      'suburb', location_record.suburb,
      'city', location_record.city,
      'province', location_record.province,
      'postal_code', location_record.postal_code,
      'country', location_record.country
    ),
    bank_record.account_holder,
    bank_record.bank_name,
    bank_record.account_number,
    bank_record.branch_code,
    bank_record.account_type,
    jsonb_build_object(
      'logo_url', branding_record.logo_url,
      'primary_colour', branding_record.primary_colour,
      'invoice_logo_position', branding_record.invoice_logo_position,
      'patient_facing_display_name', branding_record.patient_facing_display_name
    ),
    coalesce(practice_record.default_currency, 'ZAR'),
    coalesce(billing_record.payment_terms_days, 7),
    jsonb_build_object('billing_settings_id', billing_record.id),
    auth.uid(),
    auth.uid()
  );

  perform public.recalculate_invoice_totals(new_invoice_id);

  insert into public.invoice_status_history (
    tenant_id,
    invoice_id,
    session_id,
    booking_id,
    patient_id,
    to_status,
    event_type,
    event_reason,
    created_by_profile_id
  )
  values (
    session_record.tenant_id,
    new_invoice_id,
    session_record.id,
    session_record.booking_id,
    session_record.patient_id,
    draft_status,
    case when draft_status = 'review_required' then 'draft_invoice_review_required' else 'draft_invoice_created' end,
    coalesce(review_reason, 'Draft invoice created from completed session'),
    auth.uid()
  );

  insert into public.invoice_workflow_events (
    tenant_id,
    invoice_id,
    session_id,
    booking_id,
    patient_id,
    event_type,
    idempotency_key,
    payload,
    created_by_profile_id
  )
  values (
    session_record.tenant_id,
    new_invoice_id,
    session_record.id,
    session_record.booking_id,
    session_record.patient_id,
    'draft_invoice_created',
    'invoice:' || new_invoice_id::text || ':draft_invoice_created:v1',
    jsonb_build_object('source_workflow_event_id', workflow_event.id),
    auth.uid()
  )
  on conflict (tenant_id, idempotency_key) where deleted_at is null do nothing;

  insert into public.patient_history_events (
    tenant_id,
    patient_id,
    event_type,
    event_title,
    event_body,
    source_table,
    source_id,
    is_patient_visible,
    occurred_at,
    created_by_profile_id,
    metadata
  )
  values (
    session_record.tenant_id,
    session_record.patient_id,
    'draft_invoice_created',
    'Draft invoice created',
    'A draft invoice was created from the completed session.',
    'invoices',
    new_invoice_id,
    false,
    now(),
    auth.uid(),
    jsonb_build_object('session_id', session_record.id, 'booking_id', session_record.booking_id)
  );

  invoice_id := new_invoice_id;
  created_invoice := true;
  invoice_status := draft_status;
  return next;
end;
$$;

revoke all on function public.create_draft_invoice_from_session(uuid) from public, anon;
grant execute on function public.create_draft_invoice_from_session(uuid) to authenticated;


create or replace function public.resolve_invoice_review(p_invoice_id uuid)
returns table (
  invoice_id uuid,
  invoice_status text,
  resolved_review boolean,
  review_required_reason text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  invoice_record public.invoices%rowtype;
  patient_record public.patients%rowtype;
  responsible_party_record public.responsible_parties%rowtype;
  billing_record public.billing_settings%rowtype;
  bank_record public.bank_accounts%rowtype;
  party_snapshot public.invoice_party_snapshots%rowtype;
  issuer_snapshot public.invoice_issuer_snapshots%rowtype;
  review_reason text;
  patient_is_self_billing boolean := false;
  v_patient_full_name text;
  previous_status text;
begin
  if auth.uid() is null then
    raise exception 'Not allowed to review this invoice';
  end if;

  select i.*
  into invoice_record
  from public.invoices i
  where i.id = p_invoice_id
    and i.deleted_at is null
  for update;

  if invoice_record.id is null then
    raise exception 'Invoice not found';
  end if;

  if not public.has_tenant_role(invoice_record.tenant_id, array['admin', 'finance', 'therapist', 'receptionist']) then
    raise exception 'Not allowed to review this invoice';
  end if;

  if invoice_record.invoice_status in ('draft', 'ready_to_confirm') then
    invoice_id := invoice_record.id;
    invoice_status := invoice_record.invoice_status;
    resolved_review := false;
    review_required_reason := invoice_record.review_required_reason;
    return next;
    return;
  end if;

  if invoice_record.invoice_status <> 'review_required' then
    raise exception 'Only invoices waiting for billing details can be prepared for confirmation';
  end if;

  select p.*
  into patient_record
  from public.patients p
  where p.id = invoice_record.patient_id
    and p.tenant_id = invoice_record.tenant_id
    and p.deleted_at is null;

  if patient_record.id is null then
    raise exception 'Invoice patient not found';
  end if;

  v_patient_full_name := btrim(patient_record.first_name || ' ' || patient_record.last_name);

  select rp.*
  into responsible_party_record
  from public.responsible_parties rp
  where rp.tenant_id = invoice_record.tenant_id
    and rp.patient_id = invoice_record.patient_id
    and rp.deleted_at is null
  order by rp.is_billing_contact desc, rp.is_primary desc, rp.created_at asc
  limit 1;

  select bs.*
  into billing_record
  from public.billing_settings bs
  where bs.tenant_id = invoice_record.tenant_id
    and bs.deleted_at is null
  order by bs.created_at desc
  limit 1;

  bank_record := public.lookup_invoice_bank_account(invoice_record.tenant_id);

  if responsible_party_record.id is null
     or not public.responsible_party_has_billing_details(
       responsible_party_record.full_name,
       responsible_party_record.email,
       responsible_party_record.phone
     ) then
    if public.patient_has_self_billing_details(patient_record.first_name, patient_record.last_name, patient_record.email, patient_record.phone) then
      responsible_party_record.id := public.ensure_patient_self_responsible_party(invoice_record.tenant_id, patient_record.id);
      select rp.*
      into responsible_party_record
      from public.responsible_parties rp
      where rp.id = responsible_party_record.id;
      patient_is_self_billing := true;
    else
      review_reason := concat_ws('; ', review_reason, 'Billing details incomplete');
    end if;
  elsif lower(coalesce(responsible_party_record.relationship_to_patient, '')) in ('self', 'patient') then
    patient_is_self_billing := true;
  end if;

  if billing_record.id is null then
    review_reason := concat_ws('; ', review_reason, 'Billing settings require review');
  end if;

  if bank_record.id is null then
    review_reason := concat_ws('; ', review_reason, 'Missing default bank account');
  end if;

  select ips.*
  into party_snapshot
  from public.invoice_party_snapshots ips
  where ips.invoice_id = invoice_record.id
    and ips.tenant_id = invoice_record.tenant_id
    and ips.deleted_at is null
  limit 1;

  select iis.*
  into issuer_snapshot
  from public.invoice_issuer_snapshots iis
  where iis.invoice_id = invoice_record.id
    and iis.tenant_id = invoice_record.tenant_id
    and iis.deleted_at is null
  limit 1;

  if party_snapshot.id is not null then
    update public.invoice_party_snapshots ips
    set
      responsible_party_id = responsible_party_record.id,
      responsible_party_name = case
        when responsible_party_record.id is not null then responsible_party_record.full_name
        when patient_is_self_billing then v_patient_full_name
        else ips.responsible_party_name
      end,
      responsible_party_type = case
        when responsible_party_record.id is not null then responsible_party_record.party_type
        when patient_is_self_billing then 'person'
        else ips.responsible_party_type
      end,
      relationship_to_patient = case
        when responsible_party_record.id is not null then responsible_party_record.relationship_to_patient
        when patient_is_self_billing then 'self'
        else ips.relationship_to_patient
      end,
      responsible_party_id_number = case
        when responsible_party_record.id is not null then responsible_party_record.id_number
        when patient_is_self_billing then patient_record.id_number
        else ips.responsible_party_id_number
      end,
      billing_email = coalesce(responsible_party_record.email, patient_record.email, ips.billing_email),
      billing_phone = coalesce(responsible_party_record.phone, patient_record.phone, ips.billing_phone),
      organisation_name = coalesce(responsible_party_record.organisation_name, ips.organisation_name),
      medical_aid_context = case
        when responsible_party_record.id is not null then jsonb_build_object(
          'member_number', responsible_party_record.medical_aid_member_number,
          'dependant_code', responsible_party_record.medical_aid_dependant_code
        )
        else ips.medical_aid_context
      end,
      snapshot = coalesce(ips.snapshot, '{}'::jsonb) || jsonb_build_object('self_billing_patient', patient_is_self_billing),
      updated_by_profile_id = auth.uid()
    where ips.id = party_snapshot.id;
  end if;

  if issuer_snapshot.id is not null and bank_record.id is not null then
    update public.invoice_issuer_snapshots iis
    set
      bank_account_id = bank_record.id,
      bank_account_holder = bank_record.account_holder,
      bank_name = bank_record.bank_name,
      bank_account_number = bank_record.account_number,
      bank_branch_code = bank_record.branch_code,
      bank_account_type = bank_record.account_type,
      payment_terms_days = coalesce(billing_record.payment_terms_days, iis.payment_terms_days),
      snapshot = coalesce(iis.snapshot, '{}'::jsonb) || jsonb_build_object('billing_settings_id', billing_record.id),
      updated_by_profile_id = auth.uid()
    where iis.id = issuer_snapshot.id;
  end if;

  if review_reason is not null then
    update public.invoices i
    set
      responsible_party_id = responsible_party_record.id,
      review_required_reason = review_reason,
      updated_by_profile_id = auth.uid()
    where i.id = invoice_record.id;

    raise exception 'Invoice still requires review: %', review_reason;
  end if;

  previous_status := invoice_record.invoice_status;

  update public.invoices i
  set
    invoice_status = 'ready_to_confirm',
    responsible_party_id = responsible_party_record.id,
    ready_to_confirm_at = now(),
    review_required_reason = null,
    payment_terms_days = coalesce(billing_record.payment_terms_days, i.payment_terms_days),
    due_date = coalesce(i.due_date, current_date + coalesce(billing_record.payment_terms_days, 7)),
    metadata = coalesce(i.metadata, '{}'::jsonb) || jsonb_build_object('self_billing_patient', patient_is_self_billing),
    updated_by_profile_id = auth.uid()
  where i.id = invoice_record.id;

  insert into public.invoice_status_history (
    tenant_id, invoice_id, session_id, booking_id, patient_id,
    from_status, to_status, event_type, event_reason, created_by_profile_id
  )
  values (
    invoice_record.tenant_id, invoice_record.id, invoice_record.session_id, invoice_record.booking_id, invoice_record.patient_id,
    previous_status, 'ready_to_confirm', 'invoice_ready_to_confirm',
    case
      when patient_is_self_billing then 'Invoice review resolved; adult patient billed as self-paying recipient'
      else 'Invoice review resolved and billing details linked'
    end,
    auth.uid()
  );

  insert into public.invoice_workflow_events (
    tenant_id, invoice_id, session_id, booking_id, patient_id,
    event_type, idempotency_key, payload, created_by_profile_id
  )
  values (
    invoice_record.tenant_id, invoice_record.id, invoice_record.session_id, invoice_record.booking_id, invoice_record.patient_id,
    'invoice_ready_to_confirm',
    'invoice:' || invoice_record.id::text || ':invoice_ready_to_confirm:v1',
    jsonb_build_object('self_billing_patient', patient_is_self_billing),
    auth.uid()
  )
  on conflict (tenant_id, idempotency_key) where deleted_at is null do nothing;

  invoice_id := invoice_record.id;
  invoice_status := 'ready_to_confirm';
  resolved_review := true;
  review_required_reason := null;
  return next;
end;
$$;

revoke all on function public.resolve_invoice_review(uuid) from public, anon;
grant execute on function public.resolve_invoice_review(uuid) to authenticated;


create or replace function public.confirm_invoice(target_invoice_id uuid)
returns table (
  invoice_id uuid,
  confirmed_invoice boolean,
  invoice_status text,
  invoice_number text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  invoice_record public.invoices%rowtype;
  sequence_record public.invoice_number_sequences%rowtype;
  billing_record public.billing_settings%rowtype;
  line_count integer;
  allocated_number text;
  previous_status text;
begin
  select *
  into invoice_record
  from public.invoices
  where id = target_invoice_id
    and deleted_at is null
  for update;

  if invoice_record.id is null then
    raise exception 'Invoice not found';
  end if;

  if not public.has_tenant_role(invoice_record.tenant_id, array['admin', 'finance', 'therapist', 'receptionist']) then
    raise exception 'Not allowed to confirm this invoice';
  end if;

  if invoice_record.invoice_status in ('confirmed', 'issued', 'awaiting_payment', 'partially_paid', 'paid', 'overdue') then
    invoice_id := invoice_record.id;
    confirmed_invoice := false;
    invoice_status := invoice_record.invoice_status;
    invoice_number := invoice_record.invoice_number;
    return next;
    return;
  end if;

  if invoice_record.invoice_status not in ('draft', 'ready_to_confirm') then
    raise exception 'Only draft or ready-to-confirm invoices can be confirmed';
  end if;

  if invoice_record.reconciliation_required then
    raise exception 'Invoice requires reconciliation before confirmation';
  end if;

  select count(*)
  into line_count
  from public.invoice_lines
  where public.invoice_lines.invoice_id = invoice_record.id
    and public.invoice_lines.tenant_id = invoice_record.tenant_id
    and public.invoice_lines.deleted_at is null;

  if line_count = 0 then
    raise exception 'Invoice requires at least one line before confirmation';
  end if;

  if invoice_record.due_date is null then
    raise exception 'Invoice requires a due date before confirmation';
  end if;

  perform public.recalculate_invoice_totals(invoice_record.id);

  select *
  into invoice_record
  from public.invoices
  where id = target_invoice_id
    and deleted_at is null
  for update;

  if invoice_record.total_amount < 0 then
    raise exception 'Invoice total cannot be negative';
  end if;

  select *
  into billing_record
  from public.billing_settings
  where tenant_id = invoice_record.tenant_id
    and deleted_at is null
  order by created_at desc
  limit 1;

  insert into public.invoice_number_sequences (
    tenant_id,
    sequence_key,
    prefix,
    next_number,
    padding_length,
    created_by_profile_id,
    updated_by_profile_id
  )
  values (
    invoice_record.tenant_id,
    'default',
    coalesce(billing_record.invoice_prefix, invoice_record.invoice_prefix, 'INV'),
    coalesce(billing_record.next_invoice_number, 1),
    4,
    auth.uid(),
    auth.uid()
  )
  on conflict (tenant_id, sequence_key) where deleted_at is null do nothing;

  select *
  into sequence_record
  from public.invoice_number_sequences
  where tenant_id = invoice_record.tenant_id
    and sequence_key = 'default'
    and deleted_at is null
  for update;

  allocated_number := sequence_record.prefix || '-' || lpad(sequence_record.next_number::text, sequence_record.padding_length, '0') || coalesce(sequence_record.suffix, '');
  previous_status := invoice_record.invoice_status;

  update public.invoice_number_sequences
  set
    next_number = next_number + 1,
    updated_by_profile_id = auth.uid()
  where id = sequence_record.id;

  update public.invoices
  set
    invoice_status = 'confirmed',
    invoice_number = allocated_number,
    invoice_prefix = sequence_record.prefix,
    invoice_sequence_number = sequence_record.next_number,
    invoice_sequence_key = sequence_record.sequence_key,
    confirmed_at = now(),
    confirmed_by_profile_id = auth.uid(),
    patient_link_update_ready = true,
    updated_by_profile_id = auth.uid()
  where id = invoice_record.id;

  insert into public.invoice_status_history (
    tenant_id,
    invoice_id,
    session_id,
    booking_id,
    patient_id,
    from_status,
    to_status,
    event_type,
    event_reason,
    is_patient_visible,
    created_by_profile_id
  )
  values (
    invoice_record.tenant_id,
    invoice_record.id,
    invoice_record.session_id,
    invoice_record.booking_id,
    invoice_record.patient_id,
    previous_status,
    'confirmed',
    'invoice_confirmed',
    'Invoice confirmed and final number allocated',
    true,
    auth.uid()
  );

  insert into public.invoice_workflow_events (
    tenant_id,
    invoice_id,
    session_id,
    booking_id,
    patient_id,
    event_type,
    idempotency_key,
    payload,
    created_by_profile_id
  )
  values
    (
      invoice_record.tenant_id,
      invoice_record.id,
      invoice_record.session_id,
      invoice_record.booking_id,
      invoice_record.patient_id,
      'invoice_number_allocated',
      'invoice:' || invoice_record.id::text || ':invoice_number_allocated:v1',
      jsonb_build_object('invoice_number', allocated_number),
      auth.uid()
    ),
    (
      invoice_record.tenant_id,
      invoice_record.id,
      invoice_record.session_id,
      invoice_record.booking_id,
      invoice_record.patient_id,
      'invoice_confirmed',
      'invoice:' || invoice_record.id::text || ':invoice_confirmed:v1',
      jsonb_build_object('invoice_number', allocated_number),
      auth.uid()
    ),
    (
      invoice_record.tenant_id,
      invoice_record.id,
      invoice_record.session_id,
      invoice_record.booking_id,
      invoice_record.patient_id,
      'patient_link_update_ready',
      'invoice:' || invoice_record.id::text || ':patient_link_update_ready:v1',
      jsonb_build_object('invoice_number', allocated_number),
      auth.uid()
    )
  on conflict (tenant_id, idempotency_key) where deleted_at is null do nothing;

  insert into public.patient_history_events (
    tenant_id,
    patient_id,
    event_type,
    event_title,
    event_body,
    source_table,
    source_id,
    is_patient_visible,
    patient_visible_title,
    patient_visible_body,
    occurred_at,
    created_by_profile_id,
    metadata
  )
  values (
    invoice_record.tenant_id,
    invoice_record.patient_id,
    'invoice_confirmed',
    'Invoice confirmed',
    'An invoice was confirmed and is ready for payment tracking.',
    'invoices',
    invoice_record.id,
    true,
    'Invoice available',
    'An invoice is available from the practice.',
    now(),
    auth.uid(),
    jsonb_build_object('invoice_number', allocated_number)
  );

  invoice_id := invoice_record.id;
  confirmed_invoice := true;
  invoice_status := 'confirmed';
  invoice_number := allocated_number;
  return next;
end;
$$;

create or replace function public.issue_invoice(target_invoice_id uuid)
returns table (
  invoice_id uuid,
  issued_invoice boolean,
  invoice_status text,
  issued_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  invoice_record public.invoices%rowtype;
  previous_status text;
begin
  select * into invoice_record
  from public.invoices
  where id = target_invoice_id
    and deleted_at is null
  for update;

  if invoice_record.id is null then
    raise exception 'Invoice not found';
  end if;

  if not public.has_tenant_role(invoice_record.tenant_id, array['admin', 'finance', 'therapist', 'receptionist']) then
    raise exception 'Not allowed to issue this invoice';
  end if;

  if invoice_record.invoice_status in ('issued', 'awaiting_payment', 'partially_paid', 'paid', 'overdue') then
    invoice_id := invoice_record.id;
    issued_invoice := false;
    invoice_status := invoice_record.invoice_status;
    issued_at := invoice_record.issued_at;
    return next;
    return;
  end if;

  if invoice_record.invoice_status <> 'confirmed' then
    raise exception 'Only confirmed invoices can be issued';
  end if;

  previous_status := invoice_record.invoice_status;

  update public.invoices
  set
    invoice_status = 'awaiting_payment',
    issued_at = now(),
    issued_by_profile_id = auth.uid(),
    patient_link_visible = true,
    patient_link_update_ready = true,
    updated_by_profile_id = auth.uid()
  where id = invoice_record.id
  returning * into invoice_record;

  insert into public.invoice_status_history (
    tenant_id, invoice_id, session_id, booking_id, patient_id, from_status, to_status,
    event_type, event_reason, is_patient_visible, created_by_profile_id
  )
  values (
    invoice_record.tenant_id, invoice_record.id, invoice_record.session_id, invoice_record.booking_id, invoice_record.patient_id,
    previous_status, 'awaiting_payment', 'invoice_issued', 'Invoice issued and awaiting payment', true, auth.uid()
  );

  insert into public.invoice_workflow_events (
    tenant_id, invoice_id, session_id, booking_id, patient_id, event_type, idempotency_key, payload, created_by_profile_id
  )
  values (
    invoice_record.tenant_id, invoice_record.id, invoice_record.session_id, invoice_record.booking_id, invoice_record.patient_id,
    'invoice_issued', 'invoice:' || invoice_record.id::text || ':invoice_issued:v1',
    jsonb_build_object('issued_at', invoice_record.issued_at), auth.uid()
  )
  on conflict (tenant_id, idempotency_key) where deleted_at is null do nothing;

  insert into public.patient_history_events (
    tenant_id, patient_id, event_type, event_title, event_body, source_table, source_id,
    is_patient_visible, patient_visible_title, patient_visible_body, occurred_at, created_by_profile_id, metadata
  )
  values (
    invoice_record.tenant_id, invoice_record.patient_id, 'invoice_issued', 'Invoice issued',
    'An invoice was issued and is awaiting payment.', 'invoices', invoice_record.id,
    true, 'Invoice issued', 'An invoice is available from the practice.', now(), auth.uid(),
    jsonb_build_object('invoice_number', invoice_record.invoice_number)
  );

  perform public.apply_invoice_delivery(invoice_record.id);

  invoice_id := invoice_record.id;
  issued_invoice := true;
  invoice_status := invoice_record.invoice_status;
  issued_at := invoice_record.issued_at;
  return next;
end;
$$;

create or replace function public.enqueue_invoice_email_notifications()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  practice_tz text;
  first_offset integer;
  payment_enabled boolean;
  anchor_date date;
  first_at timestamptz;
  payment_key text;
begin
  if NEW.deleted_at is not null
    or NEW.balance_due <= 0
    or NEW.invoice_status in ('paid', 'cancelled', 'voided', 'written_off') then
    update public.workflow_scheduled_jobs
    set status = 'cancelled',
        cancelled_at = now(),
        cancellation_reason = 'invoice_settled',
        locked_at = null,
        locked_by = null
    where tenant_id = NEW.tenant_id
      and target_entity_type = 'invoice'
      and target_entity_id = NEW.id
      and job_type = 'payment_due'
      and status in ('scheduled', 'failed')
      and deleted_at is null;
  end if;

  if TG_OP <> 'UPDATE' or OLD.issued_at is not null or NEW.issued_at is null or NEW.deleted_at is not null then
    if TG_OP = 'UPDATE'
      and NEW.issued_at is not null
      and NEW.due_date is distinct from OLD.due_date
      and NEW.deleted_at is null
      and NEW.balance_due > 0
      and NEW.invoice_status not in ('paid', 'cancelled', 'voided', 'written_off') then
      select coalesce(pp.default_time_zone, 'Africa/Johannesburg'), coalesce(s.late_payment_first_offset_days, 3)
      into practice_tz, first_offset
      from public.practice_profiles pp
      left join public.practice_email_settings s
        on s.tenant_id = NEW.tenant_id
       and s.deleted_at is null
      where pp.tenant_id = NEW.tenant_id
        and pp.deleted_at is null
      limit 1;
      practice_tz := coalesce(practice_tz, 'Africa/Johannesburg');
      first_offset := coalesce(first_offset, 3);
      anchor_date := coalesce(NEW.due_date, (NEW.issued_at at time zone practice_tz)::date + coalesce(NEW.payment_terms_days, 7));
      first_at := ((anchor_date + first_offset)::timestamp + time '08:00') at time zone practice_tz;
      if first_at < now() then
        first_at := now();
      end if;
      update public.workflow_scheduled_jobs
      set scheduled_for = first_at,
          timezone = practice_tz
      where tenant_id = NEW.tenant_id
        and idempotency_key = 'email-v1:payment_due:' || NEW.id::text || ':1'
        and status = 'scheduled'
        and deleted_at is null;
    end if;
    return NEW;
  end if;

  if public.invoice_should_email_immediately(NEW.tenant_id) then
    perform public.enqueue_workflow_event(
      NEW.tenant_id, 'invoice_issued', 'invoice', 'invoices', null, NEW.id,
      'email-v1:invoice_issued:' || NEW.id::text,
      jsonb_build_object('notification', 'email-v1', 'email_kind', 'invoice_available'),
      NEW.patient_id, NEW.responsible_party_id, NEW.booking_id, NEW.session_id, NEW.id
    );
  end if;

  select coalesce(pp.default_time_zone, 'Africa/Johannesburg')
  into practice_tz
  from public.practice_profiles pp
  where pp.tenant_id = NEW.tenant_id
    and pp.deleted_at is null
  limit 1;
  practice_tz := coalesce(practice_tz, 'Africa/Johannesburg');

  select s.late_payment_first_offset_days, s.payment_due_enabled
  into first_offset, payment_enabled
  from public.practice_email_settings s
  where s.tenant_id = NEW.tenant_id
    and s.deleted_at is null
  limit 1;
  first_offset := coalesce(first_offset, 3);
  payment_enabled := coalesce(payment_enabled, true);

  if payment_enabled and NEW.balance_due > 0 and NEW.invoice_status not in ('paid', 'cancelled', 'voided', 'written_off') then
    anchor_date := coalesce(NEW.due_date, (NEW.issued_at at time zone practice_tz)::date + coalesce(NEW.payment_terms_days, 7));
    first_at := ((anchor_date + first_offset)::timestamp + time '08:00') at time zone practice_tz;
    if first_at < now() then
      first_at := now();
    end if;
    payment_key := 'email-v1:payment_due:' || NEW.id::text || ':1';
    insert into public.workflow_scheduled_jobs (
      tenant_id, target_entity_type, target_entity_id, job_type, scheduled_for, timezone, status, idempotency_key
    )
    values (
      NEW.tenant_id, 'invoice', NEW.id, 'payment_due', first_at, practice_tz, 'scheduled', payment_key
    )
    on conflict (tenant_id, idempotency_key) where deleted_at is null and status not in ('cancelled', 'superseded')
    do nothing;
  end if;

  return NEW;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Wrap-up RPCs
-- ---------------------------------------------------------------------------

create or replace function public.prepare_wrap_up_invoice(target_session_id uuid)
returns table (
  invoice_id uuid,
  invoice_status text,
  billing_complete boolean,
  billing_notice text,
  patient_name text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  session_record public.sessions%rowtype;
  invoice_record public.invoices%rowtype;
  patient_record public.patients%rowtype;
  draft_row record;
  complete boolean;
  notice text;
  display_name text;
begin
  if auth.uid() is null then
    raise exception 'Not allowed to prepare this invoice';
  end if;

  select s.* into session_record
  from public.sessions s
  where s.id = target_session_id
    and s.deleted_at is null;

  if session_record.id is null then
    raise exception 'Session not found';
  end if;

  if not public.has_tenant_role(session_record.tenant_id, array['admin', 'finance', 'therapist', 'receptionist']) then
    raise exception 'Not allowed to prepare this invoice';
  end if;

  select p.* into patient_record
  from public.patients p
  where p.id = session_record.patient_id
    and p.deleted_at is null;

  display_name := btrim(concat_ws(' ', coalesce(nullif(btrim(patient_record.preferred_name), ''), patient_record.first_name), patient_record.last_name));

  select i.* into invoice_record
  from public.invoices i
  where i.tenant_id = session_record.tenant_id
    and i.session_id = session_record.id
    and i.invoice_status not in ('cancelled', 'voided')
    and i.deleted_at is null
  order by i.created_at desc
  limit 1;

  if invoice_record.id is null then
    select * into draft_row
    from public.create_draft_invoice_from_session(target_session_id);
    select i.* into invoice_record
    from public.invoices i
    where i.id = draft_row.invoice_id;
  end if;

  if invoice_record.invoice_status in ('draft', 'review_required', 'ready_to_confirm') then
    if public.patient_has_self_billing_details(patient_record.first_name, patient_record.last_name, patient_record.email, patient_record.phone)
       and not public.invoice_billing_details_complete(invoice_record.id) then
      perform public.ensure_patient_self_responsible_party(invoice_record.tenant_id, invoice_record.patient_id);
    end if;
    perform public.refresh_invoice_party_snapshot_from_billing(invoice_record.id);

    if invoice_record.invoice_status = 'review_required'
       and coalesce(invoice_record.review_required_reason, '') in ('Responsible party requires review', 'Billing details incomplete')
       and public.invoice_billing_details_complete(invoice_record.id) then
      update public.invoices i
      set
        invoice_status = 'draft',
        review_required_reason = null,
        review_required_at = null,
        updated_by_profile_id = auth.uid()
      where i.id = invoice_record.id;
      invoice_record.invoice_status := 'draft';
    end if;
  end if;

  complete := public.invoice_billing_details_complete(invoice_record.id);
  if not complete and invoice_record.invoice_status in ('draft', 'review_required', 'ready_to_confirm') then
    notice := display_name || '''s billing details are incomplete. Add them to confirm this invoice.';
  end if;

  invoice_id := invoice_record.id;
  invoice_status := invoice_record.invoice_status;
  billing_complete := complete;
  billing_notice := notice;
  patient_name := display_name;
  return next;
end;
$$;

create or replace function public.save_wrap_up_responsible_party(
  target_invoice_id uuid,
  responsible_party_id_input uuid default null,
  full_name_input text default null,
  email_input text default null,
  phone_input text default null,
  relationship_input text default 'self',
  use_patient_input boolean default false
)
returns table (
  invoice_id uuid,
  responsible_party_id uuid,
  billing_complete boolean,
  billing_notice text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  invoice_record public.invoices%rowtype;
  patient_record public.patients%rowtype;
  party_id uuid;
  display_name text;
  complete boolean;
  chosen_name text;
begin
  if auth.uid() is null then
    raise exception 'Not allowed to update billing details';
  end if;

  select i.* into invoice_record
  from public.invoices i
  where i.id = target_invoice_id
    and i.deleted_at is null
  for update;

  if invoice_record.id is null then
    raise exception 'Invoice not found';
  end if;

  if not public.has_tenant_role(invoice_record.tenant_id, array['admin', 'finance', 'therapist', 'receptionist']) then
    raise exception 'Not allowed to update billing details';
  end if;

  if invoice_record.invoice_status not in ('draft', 'review_required', 'ready_to_confirm') then
    raise exception 'Billing details can only be updated before the invoice is confirmed';
  end if;

  select p.* into patient_record
  from public.patients p
  where p.id = invoice_record.patient_id
    and p.deleted_at is null;

  display_name := btrim(concat_ws(' ', coalesce(nullif(btrim(patient_record.preferred_name), ''), patient_record.first_name), patient_record.last_name));
  chosen_name := coalesce(nullif(btrim(full_name_input), ''), btrim(patient_record.first_name || ' ' || patient_record.last_name));

  if use_patient_input then
    if not public.responsible_party_has_billing_details(
      chosen_name,
      coalesce(nullif(btrim(email_input), ''), patient_record.email),
      coalesce(nullif(btrim(phone_input), ''), patient_record.phone)
    ) then
      raise exception 'Add a name and an email or cell number for the responsible party';
    end if;

    update public.patients p
    set
      email = coalesce(nullif(btrim(email_input), ''), p.email),
      phone = coalesce(nullif(btrim(phone_input), ''), p.phone),
      updated_by_profile_id = auth.uid()
    where p.id = patient_record.id;

    party_id := public.ensure_patient_self_responsible_party(invoice_record.tenant_id, invoice_record.patient_id);
    if party_id is null then
      insert into public.responsible_parties (
        tenant_id, patient_id, full_name, email, phone, relationship_to_patient,
        party_type, is_billing_contact, is_primary, account_responsibility_status,
        created_by_profile_id, updated_by_profile_id
      )
      values (
        invoice_record.tenant_id, invoice_record.patient_id,
        chosen_name,
        nullif(btrim(email_input), ''), nullif(btrim(phone_input), ''), 'self',
        'person', true, true, 'active', auth.uid(), auth.uid()
      )
      returning id into party_id;
    else
      update public.responsible_parties rp
      set
        full_name = chosen_name,
        email = coalesce(nullif(btrim(email_input), ''), rp.email),
        phone = coalesce(nullif(btrim(phone_input), ''), rp.phone),
        is_billing_contact = true,
        is_primary = true,
        updated_by_profile_id = auth.uid()
      where rp.id = party_id;
    end if;
  elsif responsible_party_id_input is not null then
    select rp.id into party_id
    from public.responsible_parties rp
    where rp.id = responsible_party_id_input
      and rp.tenant_id = invoice_record.tenant_id
      and rp.patient_id = invoice_record.patient_id
      and rp.deleted_at is null;
    if party_id is null then
      raise exception 'Responsible party not found';
    end if;
    update public.responsible_parties rp
    set
      full_name = coalesce(nullif(btrim(full_name_input), ''), rp.full_name),
      email = coalesce(nullif(btrim(email_input), ''), rp.email),
      phone = coalesce(nullif(btrim(phone_input), ''), rp.phone),
      relationship_to_patient = coalesce(nullif(btrim(relationship_input), ''), rp.relationship_to_patient),
      is_billing_contact = true,
      updated_by_profile_id = auth.uid()
    where rp.id = party_id;
  else
    if not public.responsible_party_has_billing_details(full_name_input, email_input, phone_input) then
      raise exception 'Add a name and an email or cell number for the responsible party';
    end if;
    update public.responsible_parties rp
    set is_primary = false,
        updated_by_profile_id = auth.uid()
    where rp.tenant_id = invoice_record.tenant_id
      and rp.patient_id = invoice_record.patient_id
      and rp.deleted_at is null
      and rp.is_primary = true;
    insert into public.responsible_parties (
      tenant_id, patient_id, full_name, email, phone, relationship_to_patient,
      party_type, is_billing_contact, is_primary, account_responsibility_status,
      created_by_profile_id, updated_by_profile_id
    )
    values (
      invoice_record.tenant_id, invoice_record.patient_id,
      btrim(full_name_input), nullif(btrim(email_input), ''), nullif(btrim(phone_input), ''),
      coalesce(nullif(btrim(relationship_input), ''), 'guardian'),
      'person', true, true, 'active', auth.uid(), auth.uid()
    )
    returning id into party_id;
  end if;

  update public.responsible_parties rp
  set is_billing_contact = (rp.id = party_id),
      updated_by_profile_id = auth.uid()
  where rp.tenant_id = invoice_record.tenant_id
    and rp.patient_id = invoice_record.patient_id
    and rp.deleted_at is null;

  update public.invoices i
  set responsible_party_id = party_id,
      updated_by_profile_id = auth.uid()
  where i.id = invoice_record.id;

  perform public.refresh_invoice_party_snapshot_from_billing(invoice_record.id);

  complete := public.invoice_billing_details_complete(invoice_record.id);
  if complete and invoice_record.invoice_status = 'review_required'
     and coalesce(invoice_record.review_required_reason, '') in (
       'Responsible party requires review',
       'Billing details incomplete'
     ) then
    update public.invoices i
    set invoice_status = 'draft',
        review_required_reason = null,
        review_required_at = null,
        updated_by_profile_id = auth.uid()
    where i.id = invoice_record.id;
  end if;

  invoice_id := invoice_record.id;
  responsible_party_id := party_id;
  billing_complete := complete;
  billing_notice := case
    when complete then null
    else display_name || '''s billing details are incomplete. Add them to confirm this invoice.'
  end;
  return next;
end;
$$;

create or replace function public.confirm_and_issue_wrap_up_invoice(target_invoice_id uuid)
returns table (
  invoice_id uuid,
  invoice_status text,
  invoice_number text,
  issued_at timestamptz,
  confirmed_by_profile_id uuid,
  confirmed_at timestamptz,
  delivery jsonb
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  invoice_record public.invoices%rowtype;
  prepared record;
  confirm_row record;
  issue_row record;
begin
  if auth.uid() is null then
    raise exception 'Not allowed to confirm this invoice';
  end if;

  select i.* into invoice_record
  from public.invoices i
  where i.id = target_invoice_id
    and i.deleted_at is null
  for update;

  if invoice_record.id is null then
    raise exception 'Invoice not found';
  end if;

  if not public.has_tenant_role(invoice_record.tenant_id, array['admin', 'finance', 'therapist', 'receptionist']) then
    raise exception 'Not allowed to confirm this invoice';
  end if;

  if invoice_record.session_id is not null then
    select * into prepared
    from public.prepare_wrap_up_invoice(invoice_record.session_id);
  end if;

  select i.* into invoice_record
  from public.invoices i
  where i.id = target_invoice_id
    and i.deleted_at is null
  for update;

  if invoice_record.invoice_status in ('issued', 'awaiting_payment', 'partially_paid', 'paid', 'overdue') then
    invoice_id := invoice_record.id;
    invoice_status := invoice_record.invoice_status;
    invoice_number := invoice_record.invoice_number;
    issued_at := invoice_record.issued_at;
    confirmed_by_profile_id := invoice_record.confirmed_by_profile_id;
    confirmed_at := invoice_record.confirmed_at;
    delivery := coalesce(invoice_record.metadata -> 'delivery', '{}'::jsonb);
    return next;
    return;
  end if;

  if not public.invoice_billing_details_complete(invoice_record.id) then
    raise exception 'Billing details are incomplete. Add them to confirm this invoice.';
  end if;

  if invoice_record.invoice_status = 'review_required' then
    perform public.resolve_invoice_review(invoice_record.id);
    select i.* into invoice_record from public.invoices i where i.id = target_invoice_id;
  end if;

  if invoice_record.invoice_status in ('draft', 'ready_to_confirm', 'review_required') then
    select * into confirm_row from public.confirm_invoice(invoice_record.id);
  end if;

  select i.* into invoice_record from public.invoices i where i.id = target_invoice_id;

  if invoice_record.invoice_status = 'confirmed' then
    select * into issue_row from public.issue_invoice(invoice_record.id);
  end if;

  select i.* into invoice_record from public.invoices i where i.id = target_invoice_id;

  invoice_id := invoice_record.id;
  invoice_status := invoice_record.invoice_status;
  invoice_number := invoice_record.invoice_number;
  issued_at := invoice_record.issued_at;
  confirmed_by_profile_id := invoice_record.confirmed_by_profile_id;
  confirmed_at := invoice_record.confirmed_at;
  delivery := coalesce(invoice_record.metadata -> 'delivery', '{}'::jsonb);
  return next;
end;
$$;

create or replace function public.repair_responsible_party_review_invoices()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  invoice_record public.invoices%rowtype;
  patient_record public.patients%rowtype;
  repaired integer := 0;
begin
  for invoice_record in
    select i.*
    from public.invoices i
    where i.deleted_at is null
      and i.invoice_status = 'review_required'
      and i.review_required_reason = 'Responsible party requires review'
  loop
    select p.* into patient_record
    from public.patients p
    where p.id = invoice_record.patient_id
      and p.deleted_at is null;

    if patient_record.id is null then
      continue;
    end if;

    if public.patient_has_self_billing_details(patient_record.first_name, patient_record.last_name, patient_record.email, patient_record.phone) then
      perform public.ensure_patient_self_responsible_party(invoice_record.tenant_id, invoice_record.patient_id);
      perform public.refresh_invoice_party_snapshot_from_billing(invoice_record.id);

      update public.invoices i
      set
        invoice_status = 'draft',
        review_required_reason = null,
        review_required_at = null,
        updated_at = now()
      where i.id = invoice_record.id;

      insert into public.invoice_status_history (
        tenant_id, invoice_id, session_id, booking_id, patient_id,
        from_status, to_status, event_type, event_reason, created_by_profile_id
      )
      values (
        invoice_record.tenant_id, invoice_record.id, invoice_record.session_id, invoice_record.booking_id, invoice_record.patient_id,
        'review_required', 'draft', 'draft_invoice_updated',
        'Responsible party review cleared; patient can be billed as their own responsible party',
        null
      );

      repaired := repaired + 1;
    end if;
  end loop;

  return repaired;
end;
$$;

-- Repair existing stuck drafts. Moves qualifying invoices back to draft. Does not issue them.
select public.repair_responsible_party_review_invoices();

revoke all on function public.patient_has_self_billing_details(text, text, text, text) from public, anon;
revoke all on function public.responsible_party_has_billing_details(text, text, text) from public, anon;
revoke all on function public.ensure_patient_self_responsible_party(uuid, uuid) from public, anon;
revoke all on function public.invoice_billing_cycle(uuid) from public, anon, authenticated;
revoke all on function public.invoice_should_email_immediately(uuid) from public, anon, authenticated;
revoke all on function public.invoice_should_attach_statement(uuid) from public, anon, authenticated;
revoke all on function public.refresh_invoice_party_snapshot_from_billing(uuid) from public, anon, authenticated;
revoke all on function public.invoice_billing_details_complete(uuid) from public, anon;
revoke all on function public.apply_invoice_delivery(uuid) from public, anon, authenticated;
revoke all on function public.prepare_wrap_up_invoice(uuid) from public, anon;
revoke all on function public.save_wrap_up_responsible_party(uuid, uuid, text, text, text, text, boolean) from public, anon;
revoke all on function public.confirm_and_issue_wrap_up_invoice(uuid) from public, anon;
revoke all on function public.repair_responsible_party_review_invoices() from public, anon, authenticated;

grant execute on function public.patient_has_self_billing_details(text, text, text, text) to authenticated;
grant execute on function public.responsible_party_has_billing_details(text, text, text) to authenticated;
grant execute on function public.invoice_billing_details_complete(uuid) to authenticated;
grant execute on function public.prepare_wrap_up_invoice(uuid) to authenticated;
grant execute on function public.save_wrap_up_responsible_party(uuid, uuid, text, text, text, text, boolean) to authenticated;
grant execute on function public.confirm_and_issue_wrap_up_invoice(uuid) to authenticated;
grant execute on function public.repair_responsible_party_review_invoices() to service_role;

comment on function public.prepare_wrap_up_invoice(uuid) is
  'Creates or loads the wrap-up invoice, auto-uses the patient as responsible party when name plus email or cell is present, and reports whether billing details are complete.';
comment on function public.save_wrap_up_responsible_party(uuid, uuid, text, text, text, text, boolean) is
  'Saves wrap-up billing details for the patient, an existing guardian, or a new guardian, then refreshes the invoice party snapshot.';
comment on function public.confirm_and_issue_wrap_up_invoice(uuid) is
  'Wrap-up thumbs-up: confirms and issues the invoice, records who confirmed it, and applies automatic delivery.';
comment on function public.repair_responsible_party_review_invoices() is
  'Moves review_required invoices whose only reason is Responsible party requires review back to draft when the patient now qualifies. Does not issue them.';

-- ---------------------------------------------------------------------------
-- 7. Allow wrap-up lifecycle RPCs through the invoice guard.
-- ---------------------------------------------------------------------------

create or replace function public.prevent_direct_invoice_lifecycle_update()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  call_stack text := '';
  lifecycle_change boolean;
  approved_rpc_call boolean;
  approved_total_recalculation boolean;
begin
  get diagnostics call_stack = pg_context;

  lifecycle_change :=
    old.invoice_status is distinct from new.invoice_status
    or old.payment_status is distinct from new.payment_status
    or old.confirmed_at is distinct from new.confirmed_at
    or old.issued_at is distinct from new.issued_at
    or old.last_payment_at is distinct from new.last_payment_at
    or old.cancelled_at is distinct from new.cancelled_at
    or old.voided_at is distinct from new.voided_at
    or old.amount_paid is distinct from new.amount_paid
    or old.balance_due is distinct from new.balance_due;

  approved_rpc_call :=
    call_stack like '%PL/pgSQL function confirm_invoice(%'
    or call_stack like '%PL/pgSQL function issue_invoice(%'
    or call_stack like '%PL/pgSQL function recalculate_invoice_payment_balance(%'
    or call_stack like '%PL/pgSQL function apply_session_terminal_outcome(%'
    or call_stack like '%PL/pgSQL function resolve_invoice_review(%'
    or call_stack like '%PL/pgSQL function void_invoice(%'
    or call_stack like '%PL/pgSQL function reverse_payment(%'
    or call_stack like '%PL/pgSQL function maintain_overdue_invoice_collections(%'
    or call_stack like '%PL/pgSQL function prepare_wrap_up_invoice(%'
    or call_stack like '%PL/pgSQL function save_wrap_up_responsible_party(%'
    or call_stack like '%PL/pgSQL function confirm_and_issue_wrap_up_invoice(%'
    or call_stack like '%PL/pgSQL function repair_responsible_party_review_invoices(%';

  approved_total_recalculation :=
    old.invoice_status in ('draft', 'review_required', 'ready_to_confirm')
    and new.invoice_status = old.invoice_status
    and new.payment_status is not distinct from old.payment_status
    and new.confirmed_at is not distinct from old.confirmed_at
    and new.issued_at is not distinct from old.issued_at
    and new.last_payment_at is not distinct from old.last_payment_at
    and new.cancelled_at is not distinct from old.cancelled_at
    and new.voided_at is not distinct from old.voided_at
    and new.amount_paid is not distinct from old.amount_paid
    and new.balance_due = greatest(0, round((new.total_amount - new.amount_paid)::numeric, 2))
    and exists (
      select 1
      from public.invoice_internal_recalculation_context c
      where c.transaction_id = txid_current()
        and c.backend_pid = pg_backend_pid()
        and c.tenant_id = new.tenant_id
        and c.invoice_id = new.id
        and c.operation = 'recalculate_invoice_totals'
    );

  if lifecycle_change
    and auth.uid() is not null
    and not approved_rpc_call
    and not approved_total_recalculation
  then
    raise exception 'Invoice lifecycle changes must use approved RPCs';
  end if;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Receptionists can complete sessions from wrap-up.
-- ---------------------------------------------------------------------------

create or replace function public.complete_session(
  target_session_id uuid,
  actual_start_at_input timestamptz,
  actual_end_at_input timestamptz,
  attendance_outcome_input text,
  session_outcome_input text,
  operational_summary_input text default null
)
returns table (
  session_id uuid,
  completed_session boolean,
  draft_invoice_requested boolean,
  session_status text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  session_record public.sessions%rowtype;
  duration_minutes integer;
  has_billable_procedure boolean;
begin
  select *
  into session_record
  from public.sessions
  where id = target_session_id
    and deleted_at is null
  for update;

  if session_record.id is null then
    raise exception 'Session not found';
  end if;

  if not public.has_tenant_role(session_record.tenant_id, array['admin', 'therapist', 'receptionist']) then
    raise exception 'Not allowed to complete this session';
  end if;

  if session_record.session_status = 'completed' then
    session_id := session_record.id;
    completed_session := false;
    draft_invoice_requested := session_record.draft_invoice_request_status in ('requested', 'processed');
    session_status := session_record.session_status;
    return next;
    return;
  end if;

  if session_record.session_status in ('cancelled', 'no_show') then
    raise exception 'Cannot complete a cancelled or no-show session';
  end if;

  if actual_start_at_input is null or actual_end_at_input is null or actual_start_at_input >= actual_end_at_input then
    raise exception 'Actual start and end times are required and must be valid';
  end if;

  if attendance_outcome_input not in ('attended', 'partial_attendance') then
    raise exception 'Completed sessions require attended or partial attendance outcome';
  end if;

  if session_outcome_input not in ('completed_as_planned', 'completed_with_changes', 'follow_up_required', 'report_required', 'feedback_required', 'referred_on') then
    raise exception 'Invalid completion outcome';
  end if;

  select exists (
    select 1
    from public.session_procedures sp
    where sp.session_id = session_record.id
      and sp.deleted_at is null
      and sp.is_billable = true
  )
  into has_billable_procedure;

  if not has_billable_procedure then
    raise exception 'At least one active billable session procedure is required before completion';
  end if;

  duration_minutes := greatest(1, floor(extract(epoch from (actual_end_at_input - actual_start_at_input)) / 60)::integer);

  update public.sessions
  set
    session_status = 'completed',
    attendance_outcome = attendance_outcome_input,
    session_outcome = session_outcome_input,
    actual_start_at = actual_start_at_input,
    actual_end_at = actual_end_at_input,
    actual_duration_minutes = duration_minutes,
    operational_summary = operational_summary_input,
    completed_at = now(),
    completed_by_profile_id = auth.uid(),
    draft_invoice_requested_at = coalesce(draft_invoice_requested_at, now()),
    draft_invoice_request_status = case
      when draft_invoice_request_status = 'processed' then draft_invoice_request_status
      else 'requested'
    end,
    patient_history_ready = true,
    patient_link_update_ready = true,
    updated_by_profile_id = auth.uid()
  where id = session_record.id;

  insert into public.session_status_history (
    tenant_id,
    session_id,
    booking_id,
    patient_id,
    from_status,
    to_status,
    event_type,
    event_reason,
    actual_start_at,
    actual_end_at,
    is_patient_visible,
    created_by_profile_id
  )
  values (
    session_record.tenant_id,
    session_record.id,
    session_record.booking_id,
    session_record.patient_id,
    session_record.session_status,
    'completed',
    'session_completed',
    'Session completed',
    actual_start_at_input,
    actual_end_at_input,
    true,
    auth.uid()
  );

  insert into public.session_workflow_events (
    tenant_id,
    session_id,
    booking_id,
    patient_id,
    event_type,
    idempotency_key,
    payload,
    created_by_profile_id
  )
  values
    (
      session_record.tenant_id,
      session_record.id,
      session_record.booking_id,
      session_record.patient_id,
      'session_completed',
      'session:' || session_record.id::text || ':session_completed:v1',
      jsonb_build_object('actual_start_at', actual_start_at_input, 'actual_end_at', actual_end_at_input),
      auth.uid()
    ),
    (
      session_record.tenant_id,
      session_record.id,
      session_record.booking_id,
      session_record.patient_id,
      'draft_invoice_requested',
      'session:' || session_record.id::text || ':draft_invoice_requested:v1',
      jsonb_build_object('source', 'session_completion'),
      auth.uid()
    ),
    (
      session_record.tenant_id,
      session_record.id,
      session_record.booking_id,
      session_record.patient_id,
      'patient_history_ready',
      'session:' || session_record.id::text || ':patient_history_ready:v1',
      jsonb_build_object('source', 'session_completion'),
      auth.uid()
    )
  on conflict (tenant_id, idempotency_key) where deleted_at is null do nothing;

  insert into public.patient_history_events (
    tenant_id,
    patient_id,
    event_type,
    event_title,
    event_body,
    source_table,
    source_id,
    is_patient_visible,
    patient_visible_title,
    occurred_at,
    created_by_profile_id,
    metadata
  )
  values (
    session_record.tenant_id,
    session_record.patient_id,
    'session_completed',
    'Session completed',
    'A session was completed.',
    'sessions',
    session_record.id,
    true,
    'Session completed',
    now(),
    auth.uid(),
    jsonb_build_object('booking_id', session_record.booking_id)
  );

  update public.bookings
  set
    booking_status = 'completed',
    checked_in_at = coalesce(checked_in_at, actual_start_at_input),
    in_progress_at = coalesce(in_progress_at, actual_start_at_input),
    completed_at = coalesce(completed_at, now()),
    draft_invoice_ready = true,
    updated_by_profile_id = auth.uid()
  where id = session_record.booking_id
    and deleted_at is null
    and booking_status not in ('completed', 'cancelled', 'no_show');

  session_id := session_record.id;
  completed_session := true;
  draft_invoice_requested := true;
  session_status := 'completed';
  return next;
end;
$$;

create or replace function public.reopen_completed_session(
  target_session_id uuid,
  reopen_reason_input text
)
returns table (
  session_id uuid,
  reopened_session boolean,
  session_status text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  session_record public.sessions%rowtype;
begin
  select *
  into session_record
  from public.sessions
  where id = target_session_id
    and deleted_at is null
  for update;

  if session_record.id is null then
    raise exception 'Session not found';
  end if;

  if not public.has_tenant_role(session_record.tenant_id, array['admin', 'therapist', 'receptionist']) then
    raise exception 'Not allowed to reopen this session';
  end if;

  if reopen_reason_input is null or btrim(reopen_reason_input) = '' then
    raise exception 'Reopen reason is required';
  end if;

  if session_record.session_status = 'reopened' then
    session_id := session_record.id;
    reopened_session := false;
    session_status := session_record.session_status;
    return next;
    return;
  end if;

  if session_record.session_status <> 'completed' then
    raise exception 'Only completed sessions can be reopened';
  end if;

  update public.sessions
  set
    session_status = 'reopened',
    reopened_at = now(),
    reopened_by_profile_id = auth.uid(),
    reopen_reason = reopen_reason_input,
    draft_invoice_request_status = case
      when draft_invoice_request_status in ('requested', 'processed') then 'stale_after_reopen'
      else draft_invoice_request_status
    end,
    updated_by_profile_id = auth.uid()
  where id = session_record.id;

  insert into public.session_status_history (
    tenant_id,
    session_id,
    booking_id,
    patient_id,
    from_status,
    to_status,
    event_type,
    event_reason,
    is_patient_visible,
    created_by_profile_id
  )
  values (
    session_record.tenant_id,
    session_record.id,
    session_record.booking_id,
    session_record.patient_id,
    session_record.session_status,
    'reopened',
    'session_reopened',
    reopen_reason_input,
    false,
    auth.uid()
  );

  insert into public.session_workflow_events (
    tenant_id,
    session_id,
    booking_id,
    patient_id,
    event_type,
    idempotency_key,
    payload,
    created_by_profile_id
  )
  values (
    session_record.tenant_id,
    session_record.id,
    session_record.booking_id,
    session_record.patient_id,
    'session_reopened',
    'session:' || session_record.id::text || ':session_reopened:' || extract(epoch from now())::bigint::text,
    jsonb_build_object('reopen_reason', reopen_reason_input),
    auth.uid()
  );

  insert into public.patient_history_events (
    tenant_id,
    patient_id,
    event_type,
    event_title,
    event_body,
    source_table,
    source_id,
    is_patient_visible,
    occurred_at,
    created_by_profile_id,
    metadata
  )
  values (
    session_record.tenant_id,
    session_record.patient_id,
    'session_reopened',
    'Session reopened',
    'A completed session was reopened for correction.',
    'sessions',
    session_record.id,
    false,
    now(),
    auth.uid(),
    jsonb_build_object('booking_id', session_record.booking_id)
  );

  session_id := session_record.id;
  reopened_session := true;
  session_status := 'reopened';
  return next;
end;
$$;

revoke all on function public.validate_session_tenant_integrity() from public, anon, authenticated;
revoke all on function public.validate_session_procedure_tenant_integrity() from public, anon, authenticated;
revoke all on function public.create_session_from_booking(uuid) from public, anon;


revoke all on function public.confirm_invoice(uuid) from public, anon;
grant execute on function public.confirm_invoice(uuid) to authenticated;
revoke all on function public.issue_invoice(uuid) from public, anon;
grant execute on function public.issue_invoice(uuid) to authenticated;
revoke all on function public.create_draft_invoice_from_session(uuid) from public, anon;
grant execute on function public.create_draft_invoice_from_session(uuid) to authenticated;
revoke all on function public.resolve_invoice_review(uuid) from public, anon;
grant execute on function public.resolve_invoice_review(uuid) to authenticated;
revoke all on function public.complete_session(uuid, timestamptz, timestamptz, text, text, text) from public, anon;
grant execute on function public.complete_session(uuid, timestamptz, timestamptz, text, text, text) to authenticated;
revoke all on function public.enqueue_invoice_email_notifications() from public, anon, authenticated, service_role;

-- Issued invoices stay immutable, except the delivery record written when the invoice is issued.
create or replace function public.prevent_final_invoice_header_mutation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  call_stack text := '';
begin
  get diagnostics call_stack = pg_context;

  if old.invoice_status not in ('draft', 'review_required', 'ready_to_confirm')
    and row(
      old.tenant_id,
      old.patient_id,
      old.responsible_party_id,
      old.booking_id,
      old.session_id,
      old.therapist_profile_id,
      old.practice_location_id,
      old.source_workflow_event_id,
      old.source_type,
      old.draft_reference,
      old.invoice_number,
      old.invoice_prefix,
      old.invoice_sequence_number,
      old.invoice_sequence_key,
      old.invoice_date,
      old.service_date,
      old.due_date,
      old.payment_terms_days,
      old.currency_code,
      old.subtotal_amount,
      old.discount_total,
      old.adjustment_total,
      old.taxable_amount,
      old.tax_total,
      old.rounding_adjustment,
      old.total_amount,
      old.metadata,
      old.deleted_at,
      old.created_by_profile_id,
      old.created_at
    ) is distinct from row(
      new.tenant_id,
      new.patient_id,
      new.responsible_party_id,
      new.booking_id,
      new.session_id,
      new.therapist_profile_id,
      new.practice_location_id,
      new.source_workflow_event_id,
      new.source_type,
      new.draft_reference,
      new.invoice_number,
      new.invoice_prefix,
      new.invoice_sequence_number,
      new.invoice_sequence_key,
      new.invoice_date,
      new.service_date,
      new.due_date,
      new.payment_terms_days,
      new.currency_code,
      new.subtotal_amount,
      new.discount_total,
      new.adjustment_total,
      new.taxable_amount,
      new.tax_total,
      new.rounding_adjustment,
      new.total_amount,
      new.metadata,
      new.deleted_at,
      new.created_by_profile_id,
      new.created_at
    )
    and not (
      call_stack like '%PL/pgSQL function apply_invoice_delivery(%'
      and old.tenant_id is not distinct from new.tenant_id
      and old.patient_id is not distinct from new.patient_id
      and old.responsible_party_id is not distinct from new.responsible_party_id
      and old.booking_id is not distinct from new.booking_id
      and old.session_id is not distinct from new.session_id
      and old.invoice_number is not distinct from new.invoice_number
      and old.total_amount is not distinct from new.total_amount
      and old.due_date is not distinct from new.due_date
      and (new.metadata - 'delivery') is not distinct from (old.metadata - 'delivery')
    )
  then
    raise exception 'Confirmed invoice content is immutable; use an approved correction workflow';
  end if;

  return new;
end;
$$;

-- Practice actions are derived in the app from completed sessions and unissued
-- invoices. Close any stored "Review draft invoice" staff tasks so they do not
-- linger beside the wrap-up action. Wrap-up actions are not inserted here.
update public.staff_tasks
set
  status = 'cancelled',
  description = left(
    concat_ws(
      ' ',
      nullif(btrim(description), ''),
      'Closed because session wrap-up confirmation is the final invoice step.'
    ),
    2000
  ),
  updated_at = now()
where deleted_at is null
  and status in ('open', 'in_progress', 'blocked')
  and (
    title ilike '%review draft invoice%'
    or coalesce(task_type, '') in ('invoice_review', 'review_draft_invoice', 'draft_invoice_review')
  );
