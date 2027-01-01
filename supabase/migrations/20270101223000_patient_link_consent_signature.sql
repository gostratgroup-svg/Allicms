-- Store the Patient Link consent signature with the signer name and timestamp.
-- File only. Do not apply this migration to a live Supabase project until approved.
--
-- The PNG is kept on the existing patient_consents.signature_url column.
-- That table is already tenant-scoped with RLS, and anon has no direct read.
-- No public storage bucket is created.

create or replace function public.submit_patient_link_intake(
  target_public_identifier text,
  session_token_input text,
  intake_input jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  session_row record;
  patient_record public.patients%rowtype;
  address_id uuid;
  medical_id uuid;
  party_id uuid;
  consent_ok boolean;
  signed_name text;
  signature_png text;
  signature_bytes bytea;
  forms_due boolean;
begin
  select * into session_row from public.patient_link_session_grant(target_public_identifier, session_token_input);
  if session_row.patient_link_id is null then
    return jsonb_build_object('ok', false, 'access_state', 'expired_session');
  end if;

  select * into patient_record
  from public.patients
  where id = session_row.patient_id and tenant_id = session_row.tenant_id and deleted_at is null;
  if patient_record.id is null then
    return jsonb_build_object('ok', false, 'access_state', 'unavailable');
  end if;

  consent_ok := coalesce((intake_input ->> 'popia_accepted')::boolean, false);
  signed_name := btrim(coalesce(intake_input ->> 'signed_by_name', ''));
  signature_png := btrim(coalesce(intake_input ->> 'signature_png', ''));
  if not consent_ok or signed_name = '' then
    return jsonb_build_object('ok', false, 'error', 'consent_required');
  end if;
  if signature_png !~ '^data:image/png;base64,[A-Za-z0-9+/]+={0,2}$'
     or char_length(signature_png) < 120
     or char_length(signature_png) > 180000 then
    return jsonb_build_object('ok', false, 'error', 'signature_required');
  end if;
  begin
    signature_bytes := decode(substr(signature_png, char_length('data:image/png;base64,') + 1), 'base64');
  exception when others then
    return jsonb_build_object('ok', false, 'error', 'signature_required');
  end;
  if signature_bytes is null
     or octet_length(signature_bytes) < 80
     or octet_length(signature_bytes) > 120000
     or substring(signature_bytes from 1 for 8) <> decode('89504e470d0a1a0a', 'hex') then
    return jsonb_build_object('ok', false, 'error', 'signature_required');
  end if;

  forms_due := not public.patient_onboarding_forms_complete(patient_record.id);

  update public.patients
  set
    preferred_name = nullif(btrim(coalesce(intake_input ->> 'preferred_name', preferred_name, '')), ''),
    date_of_birth = coalesce(nullif(intake_input ->> 'date_of_birth', '')::date, date_of_birth),
    email = coalesce(nullif(btrim(coalesce(intake_input ->> 'email', '')), ''), email),
    phone = coalesce(nullif(btrim(coalesce(intake_input ->> 'phone', '')), ''), phone),
    intake_started_at = coalesce(intake_started_at, now()),
    intake_completed_at = case when forms_due then intake_completed_at else now() end,
    patient_status = case
      when forms_due and patient_status in ('prospective', 'intake_sent') then 'intake_in_progress'
      when not forms_due and patient_status in ('prospective', 'intake_sent', 'intake_in_progress') then 'pending_review'
      else patient_status
    end,
    updated_at = now()
  where id = patient_record.id;

  select id into address_id
  from public.patient_addresses
  where tenant_id = patient_record.tenant_id and patient_id = patient_record.id
    and address_owner_type = 'patient' and deleted_at is null
  order by is_primary desc, created_at asc limit 1;

  if address_id is null then
    insert into public.patient_addresses (
      tenant_id, patient_id, address_owner_type, address_type, address_line_1, address_line_2, suburb, city, province, postal_code, is_primary
    ) values (
      patient_record.tenant_id, patient_record.id, 'patient', 'residential',
      nullif(btrim(coalesce(intake_input ->> 'address_line_1', '')), ''),
      nullif(btrim(coalesce(intake_input ->> 'address_line_2', '')), ''),
      nullif(btrim(coalesce(intake_input ->> 'suburb', '')), ''),
      nullif(btrim(coalesce(intake_input ->> 'city', '')), ''),
      nullif(btrim(coalesce(intake_input ->> 'province', '')), ''),
      nullif(btrim(coalesce(intake_input ->> 'postal_code', '')), ''),
      true
    );
  else
    update public.patient_addresses
    set
      address_line_1 = coalesce(nullif(btrim(coalesce(intake_input ->> 'address_line_1', '')), ''), address_line_1),
      address_line_2 = coalesce(nullif(btrim(coalesce(intake_input ->> 'address_line_2', '')), ''), address_line_2),
      suburb = coalesce(nullif(btrim(coalesce(intake_input ->> 'suburb', '')), ''), suburb),
      city = coalesce(nullif(btrim(coalesce(intake_input ->> 'city', '')), ''), city),
      province = coalesce(nullif(btrim(coalesce(intake_input ->> 'province', '')), ''), province),
      postal_code = coalesce(nullif(btrim(coalesce(intake_input ->> 'postal_code', '')), ''), postal_code),
      updated_at = now()
    where id = address_id;
  end if;

  select id into medical_id
  from public.patient_medical_information
  where tenant_id = patient_record.tenant_id and patient_id = patient_record.id and deleted_at is null
  limit 1;

  if medical_id is null then
    insert into public.patient_medical_information (
      tenant_id, patient_id, has_medical_aid, medical_aid_name, medical_aid_number, medical_aid_plan, medical_aid_dependant_code, main_member_name
    ) values (
      patient_record.tenant_id, patient_record.id,
      coalesce((intake_input ->> 'has_medical_aid')::boolean, false),
      nullif(btrim(coalesce(intake_input ->> 'medical_aid_name', '')), ''),
      nullif(btrim(coalesce(intake_input ->> 'medical_aid_number', '')), ''),
      nullif(btrim(coalesce(intake_input ->> 'medical_aid_plan', '')), ''),
      nullif(btrim(coalesce(intake_input ->> 'medical_aid_dependant_code', '')), ''),
      nullif(btrim(coalesce(intake_input ->> 'main_member_name', '')), '')
    );
  else
    update public.patient_medical_information
    set
      has_medical_aid = coalesce((intake_input ->> 'has_medical_aid')::boolean, has_medical_aid),
      medical_aid_name = coalesce(nullif(btrim(coalesce(intake_input ->> 'medical_aid_name', '')), ''), medical_aid_name),
      medical_aid_number = coalesce(nullif(btrim(coalesce(intake_input ->> 'medical_aid_number', '')), ''), medical_aid_number),
      medical_aid_plan = coalesce(nullif(btrim(coalesce(intake_input ->> 'medical_aid_plan', '')), ''), medical_aid_plan),
      medical_aid_dependant_code = coalesce(nullif(btrim(coalesce(intake_input ->> 'medical_aid_dependant_code', '')), ''), medical_aid_dependant_code),
      main_member_name = coalesce(nullif(btrim(coalesce(intake_input ->> 'main_member_name', '')), ''), main_member_name),
      updated_at = now()
    where id = medical_id;
  end if;

  if btrim(coalesce(intake_input ->> 'guardian_full_name', '')) <> '' then
    select id into party_id
    from public.responsible_parties
    where tenant_id = patient_record.tenant_id and patient_id = patient_record.id and deleted_at is null
    order by is_primary desc, created_at asc limit 1;
    if party_id is null then
      insert into public.responsible_parties (
        tenant_id, patient_id, full_name, relationship_to_patient, email, phone, is_primary, is_billing_contact
      ) values (
        patient_record.tenant_id, patient_record.id,
        btrim(intake_input ->> 'guardian_full_name'),
        nullif(btrim(coalesce(intake_input ->> 'guardian_relationship', '')), ''),
        nullif(btrim(coalesce(intake_input ->> 'guardian_email', '')), ''),
        nullif(btrim(coalesce(intake_input ->> 'guardian_phone', '')), ''),
        true, true
      );
    else
      update public.responsible_parties
      set
        full_name = btrim(intake_input ->> 'guardian_full_name'),
        relationship_to_patient = coalesce(nullif(btrim(coalesce(intake_input ->> 'guardian_relationship', '')), ''), relationship_to_patient),
        email = coalesce(nullif(btrim(coalesce(intake_input ->> 'guardian_email', '')), ''), email),
        phone = coalesce(nullif(btrim(coalesce(intake_input ->> 'guardian_phone', '')), ''), phone),
        updated_at = now()
      where id = party_id;
    end if;
  end if;

  insert into public.patient_consents (
    tenant_id, patient_id, consent_type, consent_status, consent_text, signed_by_name, signature_url, accepted_at, source, metadata
  ) values (
    patient_record.tenant_id, patient_record.id, 'popia', 'accepted',
    'I acknowledge the practice POPIA notice and consent to my details being stored and used for my care and billing, and I agree to the practice terms.', signed_name, signature_png, now(), 'patient_link',
    jsonb_build_object('signature_mime', 'image/png', 'signed_at', now())
  );

  update public.patient_links
  set
    requires_intake = forms_due,
    intake_started_at = coalesce(intake_started_at, now()),
    intake_completed_at = case when forms_due then intake_completed_at else now() end,
    updated_at = now()
  where id = session_row.patient_link_id;

  update public.patient_link_access_grants
  set consent_acknowledged_at = coalesce(consent_acknowledged_at, now())
  where id = session_row.access_grant_id;

  return jsonb_build_object('ok', true, 'requires_intake', forms_due, 'requires_forms', forms_due);
end;
$$;

revoke all on function public.submit_patient_link_intake(text, text, jsonb) from public;
grant execute on function public.submit_patient_link_intake(text, text, jsonb) to anon, authenticated;
