-- Compact invoice fields: practice number, therapist banking, ICD-10, medical aid, disclaimer.
-- FILE ONLY. Do not apply this migration to any live Supabase project from this pull request.
-- Apply after 20270102071000.

alter table public.practice_profiles
  add column if not exists practice_number text;

alter table public.billing_settings
  add column if not exists invoice_disclaimer text,
  add column if not exists payment_reference_instruction text default 'Use your SURNAME as reference';

alter table public.invoice_issuer_snapshots
  add column if not exists practice_number text,
  add column if not exists payment_reference_instruction text;

comment on column public.practice_profiles.practice_number is
  'Default practice number shown on invoices when the therapist has no own practice number.';
comment on column public.invoice_issuer_snapshots.practice_number is
  'Practice number snapshotted at issue time: therapist override, otherwise the practice default.';

create or replace function public.normalize_icd10_codes(input_codes text)
returns text
language plpgsql
immutable
as $$
declare
  part text;
  cleaned text;
  result text[] := '{}';
begin
  if input_codes is null or btrim(input_codes) = '' then
    return null;
  end if;
  foreach part in array regexp_split_to_array(input_codes, '[,;/|]+')
  loop
    cleaned := upper(regexp_replace(btrim(part), '\s+', '', 'g'));
    if cleaned = '' then
      continue;
    end if;
    if cleaned !~ '^[A-Z][0-9]{2}(\.[0-9A-Z]{1,4})?$' then
      raise exception 'ICD-10 code % is not valid', cleaned;
    end if;
    if not cleaned = any(result) then
      result := array_append(result, cleaned);
    end if;
  end loop;
  if array_length(result, 1) is null then
    return null;
  end if;
  return array_to_string(result, ', ');
end;
$$;

create or replace function public.try_normalize_icd10_codes(input_codes text)
returns text
language plpgsql
immutable
as $$
begin
  return public.normalize_icd10_codes(input_codes);
exception
  when others then
    return nullif(btrim(input_codes), '');
end;
$$;

create or replace function public.resolve_invoice_practice_number(practice_number_input text, therapist_number_input text)
returns text
language sql
immutable
as $$
  select coalesce(nullif(btrim(therapist_number_input), ''), nullif(btrim(practice_number_input), ''));
$$;

create or replace function public.invoice_medical_aid_context(target_patient_id uuid, target_responsible_party_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  medical_record public.patient_medical_information%rowtype;
  party_record public.responsible_parties%rowtype;
begin
  select * into medical_record
  from public.patient_medical_information
  where patient_id = target_patient_id
    and deleted_at is null
  order by updated_at desc
  limit 1;

  if target_responsible_party_id is not null then
    select * into party_record
    from public.responsible_parties
    where id = target_responsible_party_id
      and deleted_at is null;
  end if;

  if coalesce(medical_record.has_medical_aid, false) then
    return jsonb_build_object(
      'has_medical_aid', true,
      'scheme', medical_record.medical_aid_name,
      'plan', medical_record.medical_aid_plan,
      'membership_number', coalesce(medical_record.medical_aid_number, party_record.medical_aid_member_number),
      'dependant_code', coalesce(medical_record.medical_aid_dependant_code, party_record.medical_aid_dependant_code),
      'main_member_name', medical_record.main_member_name,
      'main_member_id_number', medical_record.main_member_id_number
    );
  end if;

  return jsonb_build_object(
    'has_medical_aid', false,
    'member_number', party_record.medical_aid_member_number,
    'dependant_code', party_record.medical_aid_dependant_code
  );
end;
$$;

create or replace function public.lookup_invoice_bank_account_for_therapist(p_tenant_id uuid, p_therapist_profile_id uuid)
returns public.bank_accounts
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  bank_record public.bank_accounts%rowtype;
begin
  if p_therapist_profile_id is not null then
    select ba.*
    into bank_record
    from public.bank_accounts ba
    where ba.tenant_id = p_tenant_id
      and ba.owner_type = 'therapist'
      and ba.owner_id = p_therapist_profile_id
      and ba.is_active = true
      and ba.deleted_at is null
    order by ba.is_default desc, ba.created_at asc
    limit 1;
  end if;

  if bank_record.id is null then
    bank_record := public.lookup_invoice_bank_account(p_tenant_id);
  end if;

  return bank_record;
end;
$$;

create or replace function public.refresh_invoice_snapshots_for_issue(target_invoice_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  invoice_record public.invoices%rowtype;
  practice_record public.practice_profiles%rowtype;
  therapist_record public.therapist_profiles%rowtype;
  billing_record public.billing_settings%rowtype;
  bank_record public.bank_accounts%rowtype;
  resolved_number text;
begin
  select * into invoice_record
  from public.invoices
  where id = target_invoice_id
    and deleted_at is null;

  if invoice_record.id is null then
    raise exception 'Invoice not found';
  end if;

  if invoice_record.invoice_status not in ('draft', 'review_required', 'ready_to_confirm') then
    return;
  end if;

  select * into practice_record
  from public.practice_profiles
  where tenant_id = invoice_record.tenant_id
    and deleted_at is null
  order by created_at desc
  limit 1;

  if invoice_record.therapist_profile_id is not null then
    select * into therapist_record
    from public.therapist_profiles
    where id = invoice_record.therapist_profile_id
      and deleted_at is null;
  end if;

  select * into billing_record
  from public.billing_settings
  where tenant_id = invoice_record.tenant_id
    and deleted_at is null
  order by created_at desc
  limit 1;

  bank_record := public.lookup_invoice_bank_account_for_therapist(invoice_record.tenant_id, invoice_record.therapist_profile_id);
  resolved_number := public.resolve_invoice_practice_number(practice_record.practice_number, therapist_record.practice_number);

  update public.invoice_party_snapshots
  set
    patient_date_of_birth = (select date_of_birth from public.patients where id = invoice_record.patient_id),
    medical_aid_context = public.invoice_medical_aid_context(invoice_record.patient_id, invoice_record.responsible_party_id),
    updated_by_profile_id = auth.uid()
  where invoice_id = invoice_record.id
    and deleted_at is null;

  update public.invoice_issuer_snapshots
  set
    practice_number = resolved_number,
    therapist_practice_number = resolved_number,
    therapist_name = coalesce(therapist_record.display_name, therapist_name),
    therapist_profession = coalesce(therapist_record.profession, therapist_profession),
    bank_account_id = bank_record.id,
    bank_account_holder = bank_record.account_holder,
    bank_name = bank_record.bank_name,
    bank_account_number = bank_record.account_number,
    bank_branch_code = bank_record.branch_code,
    bank_account_type = bank_record.account_type,
    payment_reference_instruction = coalesce(nullif(btrim(billing_record.payment_reference_instruction), ''), 'Use your SURNAME as reference'),
    payment_instructions = coalesce(nullif(btrim(billing_record.payment_reference_instruction), ''), payment_instructions, 'Use your SURNAME as reference'),
    invoice_footer = coalesce(nullif(btrim(billing_record.invoice_disclaimer), ''), invoice_footer),
    updated_by_profile_id = auth.uid()
  where invoice_id = invoice_record.id
    and deleted_at is null;
end;
$$;

create or replace function public.save_wrap_up_line_icd10(target_line_id uuid, icd10_codes_input text)
returns table (line_id uuid, icd10_code text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  line_record public.invoice_lines%rowtype;
  invoice_record public.invoices%rowtype;
  normalized text;
begin
  select * into line_record
  from public.invoice_lines
  where id = target_line_id
    and deleted_at is null;

  if line_record.id is null then
    raise exception 'Invoice line not found';
  end if;

  select * into invoice_record
  from public.invoices
  where id = line_record.invoice_id
    and deleted_at is null;

  if not public.has_tenant_role(invoice_record.tenant_id, array['admin', 'finance', 'therapist', 'receptionist']) then
    raise exception 'Not allowed to update ICD-10 codes';
  end if;

  if invoice_record.invoice_status not in ('draft', 'review_required', 'ready_to_confirm') then
    raise exception 'ICD-10 codes can only be changed before the invoice is confirmed';
  end if;

  normalized := public.normalize_icd10_codes(icd10_codes_input);

  update public.invoice_lines
  set
    icd10_code = normalized,
    updated_by_profile_id = auth.uid()
  where id = line_record.id;

  if line_record.source_session_procedure_id is not null then
    update public.session_procedures
    set
      metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object('icd10_code', normalized),
      updated_by_profile_id = auth.uid()
    where id = line_record.source_session_procedure_id;
  end if;

  line_id := line_record.id;
  icd10_code := normalized;
  return next;
end;
$$;

create or replace function public.patient_recent_icd10_codes(target_patient_id uuid)
returns text[]
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  tenant uuid;
  codes text[] := '{}';
begin
  select tenant_id into tenant
  from public.patients
  where id = target_patient_id
    and deleted_at is null;

  if tenant is null then
    raise exception 'Patient not found';
  end if;

  if not public.has_tenant_role(tenant, array['admin', 'finance', 'therapist', 'receptionist']) then
    raise exception 'Not allowed to read ICD-10 codes';
  end if;

  select coalesce(array_agg(code order by code), '{}')
  into codes
  from (
    select distinct unnest(string_to_array(public.try_normalize_icd10_codes(src.code), ', ')) as code
    from (
      select active_icd10_code as code from public.patients where id = target_patient_id
      union all
      select il.icd10_code
      from public.invoice_lines il
      join public.invoices i on i.id = il.invoice_id
      where i.patient_id = target_patient_id
        and il.deleted_at is null
        and i.deleted_at is null
        and il.icd10_code is not null
      order by 1
      limit 20
    ) src
    where src.code is not null and btrim(src.code) <> ''
  ) distinct_codes
  where code is not null and code <> '';

  return codes;
end;
$$;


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

  bank_record := public.lookup_invoice_bank_account_for_therapist(session_record.tenant_id, session_record.therapist_profile_id);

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
    public.try_normalize_icd10_codes(coalesce(nullif(sp.metadata ->> 'icd10_code', ''), patient_record.active_icd10_code)),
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
    public.invoice_medical_aid_context(patient_record.id, responsible_party_record.id),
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
    practice_number,
    payment_instructions,
    payment_reference_instruction,
    invoice_footer,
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
    public.resolve_invoice_practice_number(practice_record.practice_number, therapist_record.practice_number),
    public.resolve_invoice_practice_number(practice_record.practice_number, therapist_record.practice_number),
    coalesce(nullif(btrim(billing_record.payment_reference_instruction), ''), 'Use your SURNAME as reference'),
    coalesce(nullif(btrim(billing_record.payment_reference_instruction), ''), 'Use your SURNAME as reference'),
    nullif(btrim(billing_record.invoice_disclaimer), ''),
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

  perform public.refresh_invoice_snapshots_for_issue(invoice_record.id);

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
        'subtotal_amount', invoice_rows.subtotal_amount,
        'tax_total', invoice_rows.tax_total,
        'party', invoice_rows.party,
        'issuer', invoice_rows.issuer,
        'lines', coalesce((
          select jsonb_agg(jsonb_build_object(
            'procedure_name', il.procedure_name,
            'procedure_code', il.procedure_code,
            'description', il.description,
            'service_date', il.service_date,
            'quantity', il.quantity,
            'unit_price', il.unit_price,
            'tax_amount', il.tax_amount,
            'line_total', il.line_total,
            'line_type', il.line_type,
            'icd10_code', il.icd10_code,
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
          i.balance_due,
          i.subtotal_amount,
          i.tax_total,
          (
            select jsonb_build_object(
              'responsible_party_name', ps.responsible_party_name,
              'patient_full_name', ps.patient_full_name,
              'billing_email', ps.billing_email,
              'billing_phone', ps.billing_phone,
              'billing_address', ps.billing_address,
              'patient_number', ps.patient_number,
              'patient_date_of_birth', ps.patient_date_of_birth,
              'patient_icd10_code', ps.patient_icd10_code,
              'medical_aid_context', ps.medical_aid_context
            )
            from public.invoice_party_snapshots ps
            where ps.invoice_id = i.id
              and ps.deleted_at is null
            limit 1
          ) as party,
          (
            select jsonb_build_object(
              'practice_trading_name', iss.practice_trading_name,
              'practice_legal_name', iss.practice_legal_name,
              'practice_email', iss.practice_email,
              'practice_phone', iss.practice_phone,
              'practice_website', iss.practice_website,
              'practice_registration_number', iss.practice_registration_number,
              'practice_vat_number', iss.practice_vat_number,
              'practice_address', iss.practice_address,
              'location_name', iss.location_name,
              'location_address', iss.location_address,
              'therapist_name', iss.therapist_name,
              'therapist_profession', iss.therapist_profession,
              'therapist_practice_number', iss.therapist_practice_number,
              'practice_number', iss.practice_number,
              'bank_account_holder', iss.bank_account_holder,
              'bank_name', iss.bank_name,
              'bank_account_number', iss.bank_account_number,
              'bank_branch_code', iss.bank_branch_code,
              'bank_account_type', iss.bank_account_type,
              'invoice_footer', iss.invoice_footer,
              'payment_instructions', iss.payment_instructions,
              'payment_reference_instruction', iss.payment_reference_instruction,
              'branding', iss.branding,
              'snapshot', iss.snapshot
            )
            from public.invoice_issuer_snapshots iss
            where iss.invoice_id = i.id
              and iss.deleted_at is null
            limit 1
          ) as issuer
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


revoke all on function public.normalize_icd10_codes(text) from public, anon;
revoke all on function public.try_normalize_icd10_codes(text) from public, anon;
revoke all on function public.resolve_invoice_practice_number(text, text) from public, anon;
revoke all on function public.invoice_medical_aid_context(uuid, uuid) from public, anon, authenticated;
revoke all on function public.lookup_invoice_bank_account_for_therapist(uuid, uuid) from public, anon, authenticated;
revoke all on function public.refresh_invoice_snapshots_for_issue(uuid) from public, anon, authenticated;
revoke all on function public.save_wrap_up_line_icd10(uuid, text) from public, anon;
revoke all on function public.patient_recent_icd10_codes(uuid) from public, anon;
revoke all on function public.create_draft_invoice_from_session(uuid) from public, anon;
revoke all on function public.confirm_invoice(uuid) from public, anon;
revoke all on function public.get_patient_link_portal_data(text, text, text) from public;

grant execute on function public.normalize_icd10_codes(text) to authenticated;
grant execute on function public.save_wrap_up_line_icd10(uuid, text) to authenticated;
grant execute on function public.patient_recent_icd10_codes(uuid) to authenticated;
grant execute on function public.create_draft_invoice_from_session(uuid) to authenticated;
grant execute on function public.confirm_invoice(uuid) to authenticated;
grant execute on function public.get_patient_link_portal_data(text, text, text) to anon, authenticated;
