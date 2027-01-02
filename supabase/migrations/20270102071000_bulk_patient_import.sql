-- Bulk patient import for practices moving onto AlliDesk.
-- File only. Do not apply this migration to a live Supabase project until approved.
-- Apply after 20270101230000.
--
-- What it does:
-- 1. Marks imported patients so Patient Link can ask them to confirm details.
-- 2. Adds a tenant-scoped import function for admin and receptionist roles.
-- 3. Imported patients still complete Patient Link consent and signature.
-- 4. The import itself does not create Patient Links or send email.

alter table public.patients
  add column if not exists imported_at timestamptz;

comment on column public.patients.imported_at is
  'Set when the practice imported this patient from a spreadsheet. Patient Link still requires the patient to confirm details and sign consent.';

create or replace function public.import_blank_to_null(value text)
returns text
language sql
immutable
as $$
  select nullif(btrim(coalesce(value, '')), '');
$$;

revoke all on function public.import_blank_to_null(text) from public, anon, authenticated;

create or replace function public.import_practice_patients(
  target_tenant_id uuid,
  patients_input jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor_id uuid := auth.uid();
  row_item jsonb;
  row_number integer;
  skip_row boolean;
  first_name text;
  last_name text;
  date_of_birth date;
  id_number text;
  email text;
  phone text;
  patient_type text;
  existing_id uuid;
  new_patient public.patients%rowtype;
  created jsonb := '[]'::jsonb;
  skipped jsonb := '[]'::jsonb;
  failed jsonb := '[]'::jsonb;
  display_name text;
  has_medical_aid boolean;
  has_address boolean;
  has_medical boolean;
begin
  if actor_id is null then
    return jsonb_build_object('ok', false, 'error', 'not_authenticated');
  end if;

  if target_tenant_id is null or not public.has_tenant_role(target_tenant_id, array['admin', 'receptionist']) then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;

  if patients_input is null or jsonb_typeof(patients_input -> 'rows') <> 'array' then
    return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end if;

  if jsonb_array_length(patients_input -> 'rows') > 400 then
    return jsonb_build_object('ok', false, 'error', 'too_many_rows');
  end if;

  for row_item in
    select value from jsonb_array_elements(patients_input -> 'rows')
  loop
    row_number := coalesce((row_item ->> 'row_number')::integer, 0);
    skip_row := coalesce((row_item ->> 'skip')::boolean, false);
    first_name := btrim(coalesce(row_item ->> 'first_name', ''));
    last_name := btrim(coalesce(row_item ->> 'last_name', ''));
    display_name := btrim(concat(first_name, ' ', last_name));
    id_number := public.import_blank_to_null(replace(coalesce(row_item ->> 'id_number', ''), ' ', ''));
    email := public.import_blank_to_null(row_item ->> 'email');
    phone := public.import_blank_to_null(row_item ->> 'phone');
    patient_type := lower(coalesce(public.import_blank_to_null(row_item ->> 'patient_type'), 'unspecified'));

    begin
      date_of_birth := nullif(row_item ->> 'date_of_birth', '')::date;
    exception when others then
      date_of_birth := null;
    end;

    if skip_row then
      skipped := skipped || jsonb_build_array(jsonb_build_object(
        'rowNumber', row_number,
        'name', display_name,
        'reason', 'Skipped'
      ));
      continue;
    end if;

    if first_name = '' or last_name = '' or (date_of_birth is null and id_number is null) then
      failed := failed || jsonb_build_array(jsonb_build_object(
        'rowNumber', row_number,
        'name', display_name,
        'reason', 'Missing required details'
      ));
      continue;
    end if;

    if patient_type not in ('adult', 'teen', 'child', 'other', 'unspecified') then
      patient_type := 'unspecified';
    end if;

    existing_id := null;
    select p.id into existing_id
    from public.patients p
    where p.tenant_id = target_tenant_id
      and p.deleted_at is null
      and p.patient_status not in ('archived', 'merged')
      and (
        (id_number is not null and p.id_number is not null and lower(replace(p.id_number, ' ', '')) = lower(id_number))
        or (email is not null and p.email is not null and lower(p.email) = lower(email))
        or (
          date_of_birth is not null
          and p.date_of_birth = date_of_birth
          and lower(p.first_name) = lower(first_name)
          and lower(p.last_name) = lower(last_name)
        )
      )
    limit 1;

    if existing_id is not null then
      skipped := skipped || jsonb_build_array(jsonb_build_object(
        'rowNumber', row_number,
        'name', display_name,
        'reason', 'Likely duplicate'
      ));
      continue;
    end if;

    insert into public.patients (
      tenant_id,
      first_name,
      last_name,
      preferred_name,
      title,
      date_of_birth,
      id_number,
      gender,
      language,
      email,
      phone,
      patient_type,
      referral_source,
      patient_status,
      imported_at,
      created_by_profile_id,
      updated_by_profile_id
    ) values (
      target_tenant_id,
      first_name,
      last_name,
      public.import_blank_to_null(row_item ->> 'preferred_name'),
      public.import_blank_to_null(row_item ->> 'title'),
      date_of_birth,
      id_number,
      public.import_blank_to_null(row_item ->> 'gender'),
      public.import_blank_to_null(row_item ->> 'language'),
      email,
      phone,
      patient_type,
      public.import_blank_to_null(row_item ->> 'referral_source'),
      'prospective',
      now(),
      actor_id,
      actor_id
    )
    returning * into new_patient;

    has_address := public.import_blank_to_null(row_item ->> 'address_line_1') is not null
      or public.import_blank_to_null(row_item ->> 'city') is not null
      or public.import_blank_to_null(row_item ->> 'suburb') is not null;

    if has_address then
      insert into public.patient_addresses (
        tenant_id, patient_id, address_owner_type, address_type,
        address_line_1, address_line_2, suburb, city, province, postal_code, country, is_primary,
        created_by_profile_id, updated_by_profile_id
      ) values (
        target_tenant_id, new_patient.id, 'patient', 'residential',
        public.import_blank_to_null(row_item ->> 'address_line_1'),
        public.import_blank_to_null(row_item ->> 'address_line_2'),
        public.import_blank_to_null(row_item ->> 'suburb'),
        public.import_blank_to_null(row_item ->> 'city'),
        public.import_blank_to_null(row_item ->> 'province'),
        public.import_blank_to_null(row_item ->> 'postal_code'),
        coalesce(public.import_blank_to_null(row_item ->> 'country'), 'South Africa'),
        true,
        actor_id,
        actor_id
      );
    end if;

    has_medical_aid := coalesce((row_item ->> 'has_medical_aid')::boolean, false);
    has_medical := has_medical_aid
      or public.import_blank_to_null(row_item ->> 'medical_aid_name') is not null
      or public.import_blank_to_null(row_item ->> 'medical_conditions') is not null
      or public.import_blank_to_null(row_item ->> 'current_medication') is not null
      or public.import_blank_to_null(row_item ->> 'medical_notes') is not null
      or public.import_blank_to_null(row_item ->> 'referring_professional') is not null
      or public.import_blank_to_null(row_item ->> 'referring_practice') is not null
      or public.import_blank_to_null(row_item ->> 'main_member_name') is not null;

    if has_medical then
      insert into public.patient_medical_information (
        tenant_id, patient_id, has_medical_aid, medical_aid_name, medical_aid_number, medical_aid_plan,
        medical_aid_dependant_code, main_member_name, main_member_id_number, referring_professional,
        referring_practice, medical_conditions, current_medication, medical_notes,
        created_by_profile_id, updated_by_profile_id
      ) values (
        target_tenant_id, new_patient.id, has_medical_aid,
        public.import_blank_to_null(row_item ->> 'medical_aid_name'),
        public.import_blank_to_null(row_item ->> 'medical_aid_number'),
        public.import_blank_to_null(row_item ->> 'medical_aid_plan'),
        public.import_blank_to_null(row_item ->> 'medical_aid_dependant_code'),
        public.import_blank_to_null(row_item ->> 'main_member_name'),
        public.import_blank_to_null(row_item ->> 'main_member_id_number'),
        public.import_blank_to_null(row_item ->> 'referring_professional'),
        public.import_blank_to_null(row_item ->> 'referring_practice'),
        public.import_blank_to_null(row_item ->> 'medical_conditions'),
        public.import_blank_to_null(row_item ->> 'current_medication'),
        public.import_blank_to_null(row_item ->> 'medical_notes'),
        actor_id,
        actor_id
      );
    end if;

    if public.import_blank_to_null(row_item ->> 'responsible_full_name') is not null then
      insert into public.responsible_parties (
        tenant_id, patient_id, party_type, relationship_to_patient, full_name, id_number, email, phone,
        is_primary, is_billing_contact, medical_aid_member_number, medical_aid_dependant_code,
        created_by_profile_id, updated_by_profile_id
      ) values (
        target_tenant_id, new_patient.id, 'person',
        public.import_blank_to_null(row_item ->> 'responsible_relationship'),
        btrim(row_item ->> 'responsible_full_name'),
        public.import_blank_to_null(row_item ->> 'responsible_id_number'),
        public.import_blank_to_null(row_item ->> 'responsible_email'),
        public.import_blank_to_null(row_item ->> 'responsible_phone'),
        true, true,
        public.import_blank_to_null(row_item ->> 'responsible_medical_aid_member_number'),
        public.import_blank_to_null(row_item ->> 'responsible_medical_aid_dependant_code'),
        actor_id,
        actor_id
      );
    end if;

    if public.import_blank_to_null(row_item ->> 'emergency_full_name') is not null
       and public.import_blank_to_null(row_item ->> 'emergency_phone') is not null then
      insert into public.patient_emergency_contacts (
        tenant_id, patient_id, full_name, phone, relationship_to_patient, email, notes, is_primary,
        created_by_profile_id, updated_by_profile_id
      ) values (
        target_tenant_id, new_patient.id,
        btrim(row_item ->> 'emergency_full_name'),
        btrim(row_item ->> 'emergency_phone'),
        public.import_blank_to_null(row_item ->> 'emergency_relationship'),
        public.import_blank_to_null(row_item ->> 'emergency_email'),
        public.import_blank_to_null(row_item ->> 'emergency_notes'),
        true,
        actor_id,
        actor_id
      );
    end if;

    insert into public.patient_history_events (
      tenant_id, patient_id, event_type, event_title, event_body, source_table, source_id,
      is_patient_visible, metadata, created_by_profile_id
    ) values (
      target_tenant_id, new_patient.id, 'patient_imported', 'Patient imported',
      'Imported from a spreadsheet. The patient still needs to confirm details and sign consent on Patient Link.',
      'patients', new_patient.id, false, jsonb_build_object('source', 'bulk_import'), actor_id
    );

    created := created || jsonb_build_array(jsonb_build_object(
      'rowNumber', row_number,
      'patientId', new_patient.id,
      'patientNumber', new_patient.patient_number,
      'name', display_name
    ));
  end loop;

  return jsonb_build_object(
    'ok', true,
    'created', created,
    'skipped', skipped,
    'failed', failed
  );
exception
  when others then
    return jsonb_build_object('ok', false, 'error', 'import_failed');
end;
$$;

revoke all on function public.import_practice_patients(uuid, jsonb) from public, anon;
grant execute on function public.import_practice_patients(uuid, jsonb) to authenticated;

comment on function public.import_practice_patients(uuid, jsonb) is
  'Creates imported patients for the signed-in admin or receptionist practice. Does not send Patient Link email.';

create or replace function public.get_patient_link_intake(target_public_identifier text, session_token_input text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  session_row record;
  link_record public.patient_links%rowtype;
  patient_record public.patients%rowtype;
  address_record public.patient_addresses%rowtype;
  medical_record public.patient_medical_information%rowtype;
  party_record public.responsible_parties%rowtype;
  forms_payload jsonb;
begin
  select * into session_row from public.patient_link_session_grant(target_public_identifier, session_token_input);
  if session_row.patient_link_id is null then
    return jsonb_build_object('ok', false, 'access_state', 'expired_session');
  end if;

  select * into link_record from public.patient_links where id = session_row.patient_link_id;
  select * into patient_record from public.patients where id = session_row.patient_id and deleted_at is null;
  if patient_record.id is null then
    return jsonb_build_object('ok', false, 'access_state', 'unavailable');
  end if;

  select * into address_record
  from public.patient_addresses
  where tenant_id = patient_record.tenant_id and patient_id = patient_record.id
    and address_owner_type = 'patient' and deleted_at is null
  order by is_primary desc, created_at asc limit 1;

  select * into medical_record
  from public.patient_medical_information
  where tenant_id = patient_record.tenant_id and patient_id = patient_record.id and deleted_at is null
  limit 1;

  select * into party_record
  from public.responsible_parties
  where tenant_id = patient_record.tenant_id and patient_id = patient_record.id and deleted_at is null
  order by is_primary desc, created_at asc limit 1;

  forms_payload := public.get_patient_link_forms(target_public_identifier, session_token_input);

  return jsonb_build_object(
    'ok', true,
    'requires_intake', (link_record.requires_intake and link_record.intake_completed_at is null and patient_record.intake_completed_at is null)
      or (
        coalesce(link_record.intake_started_at, patient_record.intake_started_at) is not null
        and not public.patient_onboarding_forms_complete(patient_record.id)
        and patient_record.intake_completed_at is null
      ),
    'details_submitted', coalesce(link_record.intake_started_at, patient_record.intake_started_at) is not null,
    'details_prefilled', patient_record.imported_at is not null
      and coalesce(link_record.intake_started_at, patient_record.intake_started_at) is null,
    'requires_forms', jsonb_array_length(coalesce(forms_payload -> 'forms', '[]'::jsonb)) > 0
      and coalesce(link_record.intake_started_at, patient_record.intake_started_at) is not null,
    'forms', coalesce(forms_payload -> 'forms', '[]'::jsonb),
    'patient', jsonb_build_object(
      'first_name', patient_record.first_name,
      'last_name', patient_record.last_name,
      'preferred_name', patient_record.preferred_name,
      'date_of_birth', patient_record.date_of_birth,
      'email', patient_record.email,
      'phone', patient_record.phone,
      'patient_type', patient_record.patient_type
    ),
    'address', jsonb_build_object(
      'address_line_1', address_record.address_line_1,
      'address_line_2', address_record.address_line_2,
      'suburb', address_record.suburb,
      'city', address_record.city,
      'province', address_record.province,
      'postal_code', address_record.postal_code
    ),
    'medical_aid', jsonb_build_object(
      'has_medical_aid', coalesce(medical_record.has_medical_aid, false),
      'medical_aid_name', medical_record.medical_aid_name,
      'medical_aid_number', medical_record.medical_aid_number,
      'medical_aid_plan', medical_record.medical_aid_plan,
      'medical_aid_dependant_code', medical_record.medical_aid_dependant_code,
      'main_member_name', medical_record.main_member_name
    ),
    'guardian', jsonb_build_object(
      'full_name', party_record.full_name,
      'relationship_to_patient', party_record.relationship_to_patient,
      'email', party_record.email,
      'phone', party_record.phone
    )
  );
end;
$$;

revoke all on function public.get_patient_link_intake(text, text) from public;
grant execute on function public.get_patient_link_intake(text, text) to anon, authenticated;
