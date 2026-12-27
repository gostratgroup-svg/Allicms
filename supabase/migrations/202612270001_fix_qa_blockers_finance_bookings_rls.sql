-- AlliDesk QA blocker repairs: invoice review/void, receptionist price-list reads,
-- soft-delete RPCs, patient-link column qualification, and booking overlap protection.
-- File only. Do not apply this migration to a live Supabase project until G approves.

-- ---------------------------------------------------------------------------
-- 1. Receptionists can read tenant price lists for booking. Writes stay admin/finance.
-- Therapists remain unable to read pricing.
-- ---------------------------------------------------------------------------

drop policy if exists "tenant admins and finance users can read price lists" on public.price_lists;
drop policy if exists "tenant booking staff can read price lists" on public.price_lists;

create policy "tenant booking staff can read price lists"
on public.price_lists
for select
to authenticated
using (
  deleted_at is null
  and public.has_tenant_role(tenant_id, array['admin', 'finance', 'receptionist'])
);

drop policy if exists "tenant admins and finance users can read price list items" on public.price_list_items;
drop policy if exists "tenant booking staff can read price list items" on public.price_list_items;

create policy "tenant booking staff can read price list items"
on public.price_list_items
for select
to authenticated
using (
  deleted_at is null
  and public.has_tenant_role(tenant_id, array['admin', 'finance', 'receptionist'])
);

-- ---------------------------------------------------------------------------
-- 2. Soft-delete RPCs. SELECT policies hide deleted_at rows, so direct
-- UPDATE ... SET deleted_at fails PostgreSQL RLS. These RPCs keep deleted rows
-- hidden from normal reads while allowing authorised staff to archive them.
-- ---------------------------------------------------------------------------

create or replace function public.soft_delete_booking_procedure(p_booking_procedure_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  procedure_record public.booking_procedures%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Not allowed to update booking procedures';
  end if;

  select bp.*
  into procedure_record
  from public.booking_procedures bp
  where bp.id = p_booking_procedure_id
  for update;

  if procedure_record.id is null then
    raise exception 'Booking procedure not found';
  end if;

  if not public.has_tenant_role(procedure_record.tenant_id, array['admin', 'receptionist', 'therapist']) then
    raise exception 'Not allowed to update booking procedures';
  end if;

  if procedure_record.deleted_at is not null then
    return procedure_record.id;
  end if;

  update public.booking_procedures bp
  set
    deleted_at = now(),
    updated_by_profile_id = auth.uid()
  where bp.id = procedure_record.id
    and bp.tenant_id = procedure_record.tenant_id
    and bp.deleted_at is null;

  return procedure_record.id;
end;
$$;

create or replace function public.soft_delete_booking_procedures(p_booking_procedure_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  procedure_id uuid;
  deleted_count integer := 0;
begin
  if p_booking_procedure_ids is null or array_length(p_booking_procedure_ids, 1) is null then
    return 0;
  end if;

  foreach procedure_id in array p_booking_procedure_ids
  loop
    perform public.soft_delete_booking_procedure(procedure_id);
    deleted_count := deleted_count + 1;
  end loop;

  return deleted_count;
end;
$$;

create or replace function public.soft_delete_booking_note(p_booking_note_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  note_record public.booking_notes%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Not allowed to update booking notes';
  end if;

  select bn.*
  into note_record
  from public.booking_notes bn
  where bn.id = p_booking_note_id
  for update;

  if note_record.id is null then
    raise exception 'Booking note not found';
  end if;

  if not public.has_tenant_role(note_record.tenant_id, array['admin', 'receptionist', 'therapist']) then
    raise exception 'Not allowed to update booking notes';
  end if;

  if note_record.deleted_at is not null then
    return note_record.id;
  end if;

  update public.booking_notes bn
  set
    deleted_at = now(),
    updated_by_profile_id = auth.uid()
  where bn.id = note_record.id
    and bn.tenant_id = note_record.tenant_id
    and bn.deleted_at is null;

  return note_record.id;
end;
$$;

create or replace function public.soft_delete_session_procedure(p_session_procedure_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  procedure_record public.session_procedures%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Not allowed to update session procedures';
  end if;

  select sp.*
  into procedure_record
  from public.session_procedures sp
  where sp.id = p_session_procedure_id
  for update;

  if procedure_record.id is null then
    raise exception 'Session procedure not found';
  end if;

  if not public.has_tenant_role(procedure_record.tenant_id, array['admin', 'receptionist', 'therapist']) then
    raise exception 'Not allowed to update session procedures';
  end if;

  if procedure_record.deleted_at is not null then
    return procedure_record.id;
  end if;

  update public.session_procedures sp
  set
    deleted_at = now(),
    updated_by_profile_id = auth.uid()
  where sp.id = procedure_record.id
    and sp.tenant_id = procedure_record.tenant_id
    and sp.deleted_at is null;

  return procedure_record.id;
end;
$$;

create or replace function public.soft_delete_invoice_line(
  p_invoice_line_id uuid,
  p_change_reason text default 'Draft invoice line removed'
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  line_record public.invoice_lines%rowtype;
  invoice_record public.invoices%rowtype;
  resolved_reason text;
begin
  if auth.uid() is null then
    raise exception 'Not allowed to update invoice lines';
  end if;

  select il.*
  into line_record
  from public.invoice_lines il
  where il.id = p_invoice_line_id
  for update;

  if line_record.id is null then
    raise exception 'Invoice line not found';
  end if;

  if not public.has_tenant_role(line_record.tenant_id, array['admin', 'finance']) then
    raise exception 'Not allowed to update invoice lines';
  end if;

  select i.*
  into invoice_record
  from public.invoices i
  where i.id = line_record.invoice_id
    and i.tenant_id = line_record.tenant_id
    and i.deleted_at is null
  for update;

  if invoice_record.id is null then
    raise exception 'Invoice not found';
  end if;

  if invoice_record.invoice_status not in ('draft', 'review_required', 'ready_to_confirm') then
    raise exception 'Confirmed, issued, cancelled or voided invoices cannot be edited';
  end if;

  if line_record.deleted_at is not null then
    return line_record.id;
  end if;

  resolved_reason := nullif(btrim(coalesce(p_change_reason, '')), '');
  if resolved_reason is null then
    resolved_reason := 'Draft invoice line removed';
  end if;

  update public.invoice_lines il
  set
    deleted_at = now(),
    differs_from_source = true,
    change_reason = resolved_reason,
    updated_by_profile_id = auth.uid()
  where il.id = line_record.id
    and il.tenant_id = line_record.tenant_id
    and il.deleted_at is null;

  return line_record.id;
end;
$$;

revoke all on function public.soft_delete_booking_procedure(uuid) from public, anon;
revoke all on function public.soft_delete_booking_procedures(uuid[]) from public, anon;
revoke all on function public.soft_delete_booking_note(uuid) from public, anon;
revoke all on function public.soft_delete_session_procedure(uuid) from public, anon;
revoke all on function public.soft_delete_invoice_line(uuid, text) from public, anon;

grant execute on function public.soft_delete_booking_procedure(uuid) to authenticated;
grant execute on function public.soft_delete_booking_procedures(uuid[]) to authenticated;
grant execute on function public.soft_delete_booking_note(uuid) to authenticated;
grant execute on function public.soft_delete_session_procedure(uuid) to authenticated;
grant execute on function public.soft_delete_invoice_line(uuid, text) to authenticated;

comment on function public.soft_delete_booking_procedure(uuid) is
  'Soft-deletes a booking procedure for tenant admin, receptionist, or therapist members. Direct table updates cannot archive rows hidden by SELECT RLS.';
comment on function public.soft_delete_booking_procedures(uuid[]) is
  'Soft-deletes multiple booking procedures for tenant booking staff.';
comment on function public.soft_delete_booking_note(uuid) is
  'Soft-deletes a booking note for tenant admin, receptionist, or therapist members.';
comment on function public.soft_delete_session_procedure(uuid) is
  'Soft-deletes a session procedure for tenant admin, receptionist, or therapist members.';
comment on function public.soft_delete_invoice_line(uuid, text) is
  'Soft-deletes a draft invoice line for tenant admin or finance members.';

-- ---------------------------------------------------------------------------
-- 3. Qualify create_or_get_patient_link column references so RETURNS TABLE
-- output variables cannot clash with patient_links.link_status.
-- ---------------------------------------------------------------------------

create or replace function public.create_or_get_patient_link(target_patient_id uuid)
returns table (
  patient_link_id uuid,
  public_identifier text,
  link_status text,
  created_link boolean
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  patient_record public.patients%rowtype;
  link_record public.patient_links%rowtype;
  generated_identifier text;
  generated_credential text;
begin
  select p.*
  into patient_record
  from public.patients p
  where p.id = target_patient_id
    and p.deleted_at is null;

  if patient_record.id is null then
    raise exception 'Patient not found';
  end if;

  if not public.has_tenant_role(patient_record.tenant_id, array['admin', 'receptionist', 'therapist']) then
    raise exception 'Not allowed to manage Patient Link for this patient';
  end if;

  select pl.*
  into link_record
  from public.patient_links pl
  where pl.patient_id = patient_record.id
    and pl.tenant_id = patient_record.tenant_id
    and pl.deleted_at is null
    and pl.link_status in ('pending', 'active', 'suspended')
  order by pl.created_at desc
  limit 1;

  if link_record.id is not null then
    patient_link_id := link_record.id;
    public_identifier := link_record.public_identifier;
    link_status := link_record.link_status;
    created_link := false;
    return next;
    return;
  end if;

  generated_identifier := encode(extensions.gen_random_bytes(24), 'hex');
  generated_credential := encode(extensions.gen_random_bytes(32), 'hex');

  insert into public.patient_links (
    tenant_id,
    patient_id,
    link_token,
    public_identifier,
    credential_hash,
    link_status,
    created_by_profile_id,
    updated_by_profile_id
  )
  values (
    patient_record.tenant_id,
    patient_record.id,
    generated_identifier,
    generated_identifier,
    public.hash_patient_link_secret(generated_credential),
    'active',
    auth.uid(),
    auth.uid()
  )
  returning * into link_record;

  insert into public.patient_link_workflow_events (
    tenant_id, patient_link_id, patient_id, event_type, event_status, idempotency_key, payload, created_by_profile_id
  )
  values (
    link_record.tenant_id, link_record.id, link_record.patient_id, 'patient_link_created', 'ready',
    'patient_link:' || link_record.id::text || ':created:v1',
    jsonb_build_object('source', 'create_or_get_patient_link'), auth.uid()
  )
  on conflict (tenant_id, idempotency_key) where deleted_at is null do nothing;

  patient_link_id := link_record.id;
  public_identifier := link_record.public_identifier;
  link_status := link_record.link_status;
  created_link := true;
  return next;
end;
$$;

revoke all on function public.create_or_get_patient_link(uuid) from public, anon;
grant execute on function public.create_or_get_patient_link(uuid) to authenticated;

comment on function public.create_or_get_patient_link(uuid) is
  'Creates or returns the active Patient Link for a tenant care user. Column references are qualified to avoid PL/pgSQL output-variable ambiguity.';

-- ---------------------------------------------------------------------------
-- 4. Invoice bank lookup, draft creation, review resolution, and voiding.
-- ---------------------------------------------------------------------------

create or replace function public.lookup_invoice_bank_account(p_tenant_id uuid)
returns public.bank_accounts
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  billing_record public.billing_settings%rowtype;
  bank_record public.bank_accounts%rowtype;
begin
  select bs.*
  into billing_record
  from public.billing_settings bs
  where bs.tenant_id = p_tenant_id
    and bs.deleted_at is null
  order by bs.created_at desc
  limit 1;

  if billing_record.default_bank_account_id is not null then
    select ba.*
    into bank_record
    from public.bank_accounts ba
    where ba.id = billing_record.default_bank_account_id
      and ba.tenant_id = p_tenant_id
      and ba.deleted_at is null
      and ba.is_active = true;
  end if;

  if bank_record.id is null then
    select ba.*
    into bank_record
    from public.bank_accounts ba
    where ba.tenant_id = p_tenant_id
      and ba.owner_type = 'tenant'
      and ba.owner_id is null
      and ba.is_default = true
      and ba.is_active = true
      and ba.deleted_at is null
    order by ba.created_at asc, ba.id asc
    limit 1;
  end if;

  return bank_record;
end;
$$;

revoke all on function public.lookup_invoice_bank_account(uuid) from public, anon, authenticated;

comment on function public.lookup_invoice_bank_account(uuid) is
  'Internal helper that resolves the billing-settings bank account, then the active tenant default bank account.';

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
  patient_full_name text;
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

  if not public.has_tenant_role(session_record.tenant_id, array['admin', 'finance']) then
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

  patient_full_name := btrim(patient_record.first_name || ' ' || patient_record.last_name);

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

  if responsible_party_record.id is null then
    if patient_record.patient_type = 'adult' then
      patient_is_self_billing := true;
    else
      review_reason := concat_ws('; ', review_reason, 'Responsible party requires review');
    end if;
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
    patient_full_name,
    patient_record.patient_number,
    patient_record.date_of_birth,
    patient_record.id_number,
    patient_record.active_icd10_code,
    case when patient_is_self_billing then patient_full_name else responsible_party_record.full_name end,
    case when patient_is_self_billing then 'person' else responsible_party_record.party_type end,
    case when patient_is_self_billing then 'self' else responsible_party_record.relationship_to_patient end,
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

comment on function public.create_draft_invoice_from_session(uuid) is
  'Creates or returns the active draft invoice for a completed session. Adult self-paying patients and tenant default bank accounts no longer force review_required when those details are sufficient.';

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
  patient_full_name text;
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

  if not public.has_tenant_role(invoice_record.tenant_id, array['admin', 'finance']) then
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
    raise exception 'Only review-required invoices can be marked ready to confirm';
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

  patient_full_name := btrim(patient_record.first_name || ' ' || patient_record.last_name);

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

  if responsible_party_record.id is null then
    if patient_record.patient_type = 'adult' then
      patient_is_self_billing := true;
    else
      review_reason := concat_ws('; ', review_reason, 'Responsible party requires review');
    end if;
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
        when patient_is_self_billing then patient_full_name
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

comment on function public.resolve_invoice_review(uuid) is
  'Revalidates billing details for a review-required invoice and moves it to ready_to_confirm when tenant admin or finance users have resolved the blockers.';

alter table public.invoice_workflow_events
  drop constraint if exists invoice_workflow_events_type_check;

alter table public.invoice_workflow_events
  add constraint invoice_workflow_events_type_check
  check (event_type in (
    'draft_invoice_requested',
    'draft_invoice_created',
    'draft_invoice_updated',
    'draft_invoice_review_required',
    'invoice_ready_to_confirm',
    'invoice_number_allocated',
    'invoice_confirmed',
    'draft_invoice_cancelled',
    'invoice_reconciliation_required',
    'patient_link_update_ready',
    'communication_ready',
    'pdf_generation_ready',
    'invoice_issued',
    'invoice_awaiting_payment',
    'invoice_partially_paid',
    'invoice_paid',
    'invoice_overdue',
    'payment_allocated',
    'receipt_ready',
    'invoice_voided'
  ));

create or replace function public.void_invoice(p_invoice_id uuid, p_reason text default null)
returns table (
  invoice_id uuid,
  invoice_status text,
  voided_invoice boolean
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  invoice_record public.invoices%rowtype;
  resolved_reason text;
  active_allocation_count integer;
  previous_status text;
begin
  if auth.uid() is null then
    raise exception 'Not allowed to void this invoice';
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

  if not public.has_tenant_role(invoice_record.tenant_id, array['admin', 'finance']) then
    raise exception 'Not allowed to void this invoice';
  end if;

  if invoice_record.invoice_status = 'voided' then
    invoice_id := invoice_record.id;
    invoice_status := invoice_record.invoice_status;
    voided_invoice := false;
    return next;
    return;
  end if;

  if invoice_record.invoice_status in ('cancelled', 'written_off', 'paid', 'partially_paid') then
    raise exception 'This invoice cannot be voided in its current status';
  end if;

  if invoice_record.invoice_status not in (
    'draft', 'review_required', 'ready_to_confirm', 'confirmed', 'issued', 'awaiting_payment', 'overdue'
  ) then
    raise exception 'This invoice cannot be voided in its current status';
  end if;

  select count(*)
  into active_allocation_count
  from public.payment_allocations pa
  join public.payments p
    on p.id = pa.payment_id
   and p.tenant_id = pa.tenant_id
  where pa.invoice_id = invoice_record.id
    and pa.tenant_id = invoice_record.tenant_id
    and pa.deleted_at is null
    and pa.allocation_status = 'active'
    and p.deleted_at is null
    and p.payment_status <> 'reversed';

  if invoice_record.amount_paid > 0 or active_allocation_count > 0 then
    raise exception 'Reverse payments before voiding this invoice';
  end if;

  resolved_reason := nullif(btrim(coalesce(p_reason, '')), '');
  if resolved_reason is null then
    resolved_reason := 'Invoice voided';
  end if;

  previous_status := invoice_record.invoice_status;

  update public.invoices i
  set
    invoice_status = 'voided',
    voided_at = now(),
    voided_by_profile_id = auth.uid(),
    void_reason = resolved_reason,
    patient_link_visible = false,
    patient_link_update_ready = true,
    updated_by_profile_id = auth.uid()
  where i.id = invoice_record.id;

  insert into public.invoice_status_history (
    tenant_id, invoice_id, session_id, booking_id, patient_id,
    from_status, to_status, event_type, event_reason, created_by_profile_id
  )
  values (
    invoice_record.tenant_id, invoice_record.id, invoice_record.session_id, invoice_record.booking_id, invoice_record.patient_id,
    previous_status, 'voided', 'invoice_voided', resolved_reason, auth.uid()
  );

  insert into public.invoice_workflow_events (
    tenant_id, invoice_id, session_id, booking_id, patient_id,
    event_type, idempotency_key, payload, created_by_profile_id
  )
  values (
    invoice_record.tenant_id, invoice_record.id, invoice_record.session_id, invoice_record.booking_id, invoice_record.patient_id,
    'invoice_voided',
    'invoice:' || invoice_record.id::text || ':invoice_voided:v1',
    jsonb_build_object('reason', resolved_reason),
    auth.uid()
  )
  on conflict (tenant_id, idempotency_key) where deleted_at is null do nothing;

  insert into public.patient_history_events (
    tenant_id, patient_id, event_type, event_title, event_body,
    source_table, source_id, is_patient_visible, occurred_at, created_by_profile_id, metadata
  )
  values (
    invoice_record.tenant_id,
    invoice_record.patient_id,
    'invoice_voided',
    'Invoice voided',
    'An invoice was voided by the practice.',
    'invoices',
    invoice_record.id,
    false,
    now(),
    auth.uid(),
    jsonb_build_object('reason', resolved_reason)
  );

  invoice_id := invoice_record.id;
  invoice_status := 'voided';
  voided_invoice := true;
  return next;
end;
$$;

revoke all on function public.void_invoice(uuid, text) from public, anon;
grant execute on function public.void_invoice(uuid, text) to authenticated;

comment on function public.void_invoice(uuid, text) is
  'Voids an unpaid invoice for tenant admin or finance users. Active unreversed payments must be reversed first.';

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
    or call_stack like '%PL/pgSQL function void_invoice(%';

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

revoke all on function public.prevent_direct_invoice_lifecycle_update() from public, anon, authenticated;

drop trigger if exists invoices_prevent_direct_lifecycle_update on public.invoices;

create trigger invoices_prevent_direct_lifecycle_update
before update of invoice_status, payment_status, confirmed_at, issued_at, last_payment_at, cancelled_at, voided_at, amount_paid, balance_due
on public.invoices
for each row
execute function public.prevent_direct_invoice_lifecycle_update();

comment on function public.prevent_direct_invoice_lifecycle_update() is
  'Blocks direct authenticated invoice lifecycle mutations. Approved lifecycle RPCs, including review resolution and voiding, remain allowed.';

-- ---------------------------------------------------------------------------
-- 5. Database-level therapist double-booking protection using half-open intervals.
-- ---------------------------------------------------------------------------

create index if not exists bookings_therapist_active_time_idx
  on public.bookings (tenant_id, therapist_profile_id, start_at, end_at)
  where deleted_at is null
    and booking_status not in ('cancelled', 'no_show')
    and therapist_profile_id is not null
    and start_at is not null
    and end_at is not null;

create or replace function public.prevent_therapist_booking_overlap()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.deleted_at is not null
    or new.booking_status in ('cancelled', 'no_show')
    or new.therapist_profile_id is null
    or new.start_at is null
    or new.end_at is null
  then
    return new;
  end if;

  perform pg_advisory_xact_lock(
    hashtext(new.tenant_id::text),
    hashtext(new.therapist_profile_id::text)
  );

  if exists (
    select 1
    from public.bookings b
    where b.tenant_id = new.tenant_id
      and b.therapist_profile_id = new.therapist_profile_id
      and b.id is distinct from new.id
      and b.deleted_at is null
      and b.booking_status not in ('cancelled', 'no_show')
      and b.start_at is not null
      and b.end_at is not null
      and b.start_at < new.end_at
      and b.end_at > new.start_at
  ) then
    raise exception 'BOOKING_CONFLICT: This therapist already has another booking during that time slot.';
  end if;

  return new;
end;
$$;

revoke all on function public.prevent_therapist_booking_overlap() from public, anon, authenticated;

drop trigger if exists bookings_prevent_therapist_overlap on public.bookings;

create trigger bookings_prevent_therapist_overlap
before insert or update of tenant_id, therapist_profile_id, start_at, end_at, booking_status, deleted_at
on public.bookings
for each row
execute function public.prevent_therapist_booking_overlap();

comment on function public.prevent_therapist_booking_overlap() is
  'Rejects overlapping active bookings for the same tenant therapist using half-open [start_at, end_at) intervals so back-to-back appointments remain allowed.';
