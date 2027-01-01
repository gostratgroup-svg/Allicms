-- Patient booking emails: create Patient Link access when missing,
-- keep verification hashed/expiring, and add a session-scoped intake form.

create or replace function public.ensure_patient_link_for_email(
  target_tenant_id uuid,
  target_patient_id uuid,
  responsible_party_id_input uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  patient_record public.patients%rowtype;
  link_record public.patient_links%rowtype;
  grant_record public.patient_link_access_grants%rowtype;
  party_record public.responsible_parties%rowtype;
  generated_identifier text;
  generated_credential text;
  grant_type text;
  destination_email text;
begin
  if target_tenant_id is null or target_patient_id is null then
    raise exception 'Patient Link tenant and patient are required';
  end if;

  select p.*
  into patient_record
  from public.patients p
  where p.id = target_patient_id
    and p.tenant_id = target_tenant_id
    and p.deleted_at is null;

  if patient_record.id is null then
    raise exception 'Patient not found';
  end if;

  select pl.*
  into link_record
  from public.patient_links pl
  where pl.patient_id = patient_record.id
    and pl.tenant_id = patient_record.tenant_id
    and pl.deleted_at is null
    and pl.link_status in ('pending', 'active')
  order by pl.created_at desc
  limit 1;

  if link_record.id is null then
    generated_identifier := encode(extensions.gen_random_bytes(24), 'hex');
    generated_credential := encode(extensions.gen_random_bytes(32), 'hex');

    insert into public.patient_links (
      tenant_id,
      patient_id,
      link_token,
      public_identifier,
      credential_hash,
      link_status,
      requires_intake
    )
    values (
      patient_record.tenant_id,
      patient_record.id,
      generated_identifier,
      generated_identifier,
      public.hash_patient_link_secret(generated_credential),
      'active',
      patient_record.intake_completed_at is null
    )
    returning * into link_record;

    insert into public.patient_link_workflow_events (
      tenant_id, patient_link_id, patient_id, event_type, event_status, idempotency_key, payload
    )
    values (
      link_record.tenant_id, link_record.id, link_record.patient_id, 'patient_link_created', 'ready',
      'patient_link:' || link_record.id::text || ':created:v1',
      jsonb_build_object('source', 'ensure_patient_link_for_email')
    )
    on conflict do nothing;
  end if;

  if responsible_party_id_input is not null then
    select rp.*
    into party_record
    from public.responsible_parties rp
    where rp.id = responsible_party_id_input
      and rp.tenant_id = patient_record.tenant_id
      and rp.patient_id = patient_record.id
      and rp.deleted_at is null;

    if party_record.id is null then
      raise exception 'Responsible party not found';
    end if;
  end if;

  if party_record.id is not null then
    grant_type := case
      when patient_record.patient_type in ('child', 'teen') then 'parent_guardian'
      else 'responsible_party'
    end;
    destination_email := lower(btrim(coalesce(party_record.email, '')));
  else
    grant_type := 'patient_self';
    destination_email := lower(btrim(coalesce(patient_record.email, '')));
  end if;

  select ag.*
  into grant_record
  from public.patient_link_access_grants ag
  where ag.tenant_id = link_record.tenant_id
    and ag.patient_link_id = link_record.id
    and ag.patient_id = link_record.patient_id
    and ag.access_status = 'active'
    and ag.deleted_at is null
    and (
      (party_record.id is null and ag.responsible_party_id is null and ag.access_type = 'patient_self')
      or (party_record.id is not null and ag.responsible_party_id = party_record.id)
    )
  order by ag.created_at asc
  limit 1;

  if grant_record.id is null then
    insert into public.patient_link_access_grants (
      tenant_id,
      patient_link_id,
      patient_id,
      responsible_party_id,
      access_type,
      access_status,
      finance_visible,
      appointments_visible,
      documents_visible,
      contact_destination_hash,
      authority_confirmed_at
    )
    values (
      link_record.tenant_id,
      link_record.id,
      link_record.patient_id,
      party_record.id,
      grant_type,
      'active',
      true,
      true,
      false,
      case when destination_email <> '' then encode(extensions.digest(destination_email, 'sha256'), 'hex') else null end,
      now()
    )
    returning * into grant_record;
  end if;

  return jsonb_build_object(
    'patient_link_id', link_record.id,
    'public_identifier', link_record.public_identifier,
    'link_status', link_record.link_status,
    'requires_intake', link_record.requires_intake and link_record.intake_completed_at is null and patient_record.intake_completed_at is null,
    'intake_completed_at', coalesce(link_record.intake_completed_at, patient_record.intake_completed_at),
    'access_grant_id', grant_record.id
  );
end;
$$;

revoke all on function public.ensure_patient_link_for_email(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.ensure_patient_link_for_email(uuid, uuid, uuid) to service_role;

comment on function public.ensure_patient_link_for_email(uuid, uuid, uuid) is
  'Creates or returns an active Patient Link and access grant for notification delivery. Callable only with the service role.';

create or replace function public.patient_link_session_grant(
  target_public_identifier text,
  session_token_input text
)
returns table (
  patient_link_id uuid,
  tenant_id uuid,
  patient_id uuid,
  access_grant_id uuid,
  session_id uuid
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  link_record public.patient_links%rowtype;
  session_record public.patient_link_sessions%rowtype;
  grant_record public.patient_link_access_grants%rowtype;
begin
  if session_token_input is null or btrim(session_token_input) = '' then
    return;
  end if;

  select pl.*
  into link_record
  from public.patient_links pl
  where pl.public_identifier = target_public_identifier
    and pl.deleted_at is null
    and pl.link_status = 'active'
  limit 1;

  if link_record.id is null then
    return;
  end if;

  select s.*
  into session_record
  from public.patient_link_sessions s
  where s.patient_link_id = link_record.id
    and s.session_token_hash = public.hash_patient_link_secret(session_token_input)
    and s.session_status = 'active'
    and s.deleted_at is null
    and s.expires_at > now()
  limit 1;

  if session_record.id is null or session_record.access_grant_id is null then
    return;
  end if;

  select ag.*
  into grant_record
  from public.patient_link_access_grants ag
  where ag.id = session_record.access_grant_id
    and ag.tenant_id = link_record.tenant_id
    and ag.patient_link_id = link_record.id
    and ag.patient_id = link_record.patient_id
    and ag.access_status = 'active'
    and ag.deleted_at is null
  limit 1;

  if grant_record.id is null then
    return;
  end if;

  patient_link_id := link_record.id;
  tenant_id := link_record.tenant_id;
  patient_id := link_record.patient_id;
  access_grant_id := grant_record.id;
  session_id := session_record.id;
  return next;
end;
$$;

revoke all on function public.patient_link_session_grant(text, text) from public, anon, authenticated;

create or replace function public.get_patient_link_intake(
  target_public_identifier text,
  session_token_input text
)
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
begin
  select * into session_row
  from public.patient_link_session_grant(target_public_identifier, session_token_input);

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
  where tenant_id = patient_record.tenant_id
    and patient_id = patient_record.id
    and address_owner_type = 'patient'
    and deleted_at is null
  order by is_primary desc, created_at asc
  limit 1;

  select * into medical_record
  from public.patient_medical_information
  where tenant_id = patient_record.tenant_id
    and patient_id = patient_record.id
    and deleted_at is null
  limit 1;

  select * into party_record
  from public.responsible_parties
  where tenant_id = patient_record.tenant_id
    and patient_id = patient_record.id
    and deleted_at is null
  order by is_primary desc, created_at asc
  limit 1;

  return jsonb_build_object(
    'ok', true,
    'requires_intake', link_record.requires_intake and link_record.intake_completed_at is null and patient_record.intake_completed_at is null,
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
begin
  select * into session_row
  from public.patient_link_session_grant(target_public_identifier, session_token_input);

  if session_row.patient_link_id is null then
    return jsonb_build_object('ok', false, 'access_state', 'expired_session');
  end if;

  select * into patient_record
  from public.patients
  where id = session_row.patient_id
    and tenant_id = session_row.tenant_id
    and deleted_at is null;

  if patient_record.id is null then
    return jsonb_build_object('ok', false, 'access_state', 'unavailable');
  end if;

  consent_ok := coalesce((intake_input ->> 'popia_accepted')::boolean, false);
  signed_name := btrim(coalesce(intake_input ->> 'signed_by_name', ''));
  if not consent_ok or signed_name = '' then
    return jsonb_build_object('ok', false, 'error', 'consent_required');
  end if;

  update public.patients
  set
    preferred_name = nullif(btrim(coalesce(intake_input ->> 'preferred_name', preferred_name, '')), ''),
    date_of_birth = coalesce(nullif(intake_input ->> 'date_of_birth', '')::date, date_of_birth),
    email = coalesce(nullif(btrim(coalesce(intake_input ->> 'email', '')), ''), email),
    phone = coalesce(nullif(btrim(coalesce(intake_input ->> 'phone', '')), ''), phone),
    intake_started_at = coalesce(intake_started_at, now()),
    intake_completed_at = now(),
    patient_status = case when patient_status in ('prospective', 'intake_sent', 'intake_in_progress') then 'pending_review' else patient_status end,
    updated_at = now()
  where id = patient_record.id;

  select id into address_id
  from public.patient_addresses
  where tenant_id = patient_record.tenant_id
    and patient_id = patient_record.id
    and address_owner_type = 'patient'
    and deleted_at is null
  order by is_primary desc, created_at asc
  limit 1;

  if address_id is null then
    insert into public.patient_addresses (
      tenant_id, patient_id, address_owner_type, address_type, address_line_1, address_line_2, suburb, city, province, postal_code, is_primary
    )
    values (
      patient_record.tenant_id,
      patient_record.id,
      'patient',
      'residential',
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
  where tenant_id = patient_record.tenant_id
    and patient_id = patient_record.id
    and deleted_at is null
  limit 1;

  if medical_id is null then
    insert into public.patient_medical_information (
      tenant_id, patient_id, has_medical_aid, medical_aid_name, medical_aid_number, medical_aid_plan, medical_aid_dependant_code, main_member_name
    )
    values (
      patient_record.tenant_id,
      patient_record.id,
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
    where tenant_id = patient_record.tenant_id
      and patient_id = patient_record.id
      and deleted_at is null
    order by is_primary desc, created_at asc
    limit 1;

    if party_id is null then
      insert into public.responsible_parties (
        tenant_id, patient_id, full_name, relationship_to_patient, email, phone, is_primary, is_billing_contact
      )
      values (
        patient_record.tenant_id,
        patient_record.id,
        btrim(intake_input ->> 'guardian_full_name'),
        nullif(btrim(coalesce(intake_input ->> 'guardian_relationship', '')), ''),
        nullif(btrim(coalesce(intake_input ->> 'guardian_email', '')), ''),
        nullif(btrim(coalesce(intake_input ->> 'guardian_phone', '')), ''),
        true,
        true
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
    tenant_id, patient_id, consent_type, consent_status, consent_text, signed_by_name, accepted_at, source
  )
  values (
    patient_record.tenant_id,
    patient_record.id,
    'popia',
    'accepted',
    'Patient Link intake POPIA acknowledgement',
    signed_name,
    now(),
    'patient_link'
  );

  update public.patient_links
  set
    requires_intake = false,
    intake_started_at = coalesce(intake_started_at, now()),
    intake_completed_at = now(),
    updated_at = now()
  where id = session_row.patient_link_id;

  update public.patient_link_access_grants
  set consent_acknowledged_at = coalesce(consent_acknowledged_at, now())
  where id = session_row.access_grant_id;

  return jsonb_build_object('ok', true, 'requires_intake', false);
end;
$$;

revoke all on function public.submit_patient_link_intake(text, text, jsonb) from public;
grant execute on function public.submit_patient_link_intake(text, text, jsonb) to anon, authenticated;

update public.communication_templates
set message_body = $body$Hello {{patient_preferred_name}},

Your appointment with {{practice_name}} is booked.

When: {{appointment_date}} at {{appointment_time}}
Therapist: {{therapist_name}}
Where: {{location_name}} ({{appointment_mode}})

{{notice}}

{{intake_prompt}}
{{patient_onboarding_url}}

{{patient_link_url}}$body$
where channel = 'email'
  and template_key = 'appointment_booked'
  and deleted_at is null
  and coalesce(metadata ->> 'system_default', 'false') = 'true';

update public.communication_templates
set message_body = $body$Hello {{patient_preferred_name}},

This is a reminder of your appointment with {{practice_name}}.

When: {{appointment_date}} at {{appointment_time}}
Therapist: {{therapist_name}}
Where: {{location_name}} ({{appointment_mode}})

{{patient_link_url}}$body$
where channel = 'email'
  and template_key = 'appointment_reminder'
  and deleted_at is null
  and coalesce(metadata ->> 'system_default', 'false') = 'true';

update public.communication_templates
set message_body = $body$Hello {{patient_preferred_name}},

An invoice from {{practice_name}} is ready.

Invoice: {{invoice_number}}
Amount due: {{amount_due}}
Due date: {{due_date}}

The invoice PDF is attached to this email.

{{patient_link_url}}$body$
where channel = 'email'
  and template_key = 'invoice_available'
  and deleted_at is null
  and coalesce(metadata ->> 'system_default', 'false') = 'true';

update public.communication_templates
set message_body = $body$Hello {{patient_preferred_name}},

A statement from {{practice_name}} is ready.

{{statement_label}}

{{patient_link_url}}$body$
where channel = 'email'
  and template_key = 'statement_available'
  and deleted_at is null
  and coalesce(metadata ->> 'system_default', 'false') = 'true';

update public.communication_templates
set message_body = $body$Hello {{patient_preferred_name}},

A payment to {{practice_name}} is still outstanding.

Invoice: {{invoice_number}}
Amount due: {{amount_due}}
Due date: {{due_date}}

The invoice PDF is attached to this email.

{{patient_link_url}}$body$
where channel = 'email'
  and template_key = 'payment_due'
  and deleted_at is null
  and coalesce(metadata ->> 'system_default', 'false') = 'true';

create or replace function public.seed_tenant_email_notification_defaults(target_tenant_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $seed$
begin
  if target_tenant_id is null then
    raise exception 'Email notification tenant is required';
  end if;

  if not exists (
    select 1 from public.tenants
    where id = target_tenant_id
      and deleted_at is null
  ) then
    return;
  end if;

  insert into public.practice_email_settings (tenant_id)
  values (target_tenant_id)
  on conflict (tenant_id) where deleted_at is null do nothing;

  insert into public.communication_templates (
    tenant_id, template_key, channel, title, message_body, automation_trigger_key, is_active, metadata
  )
  values
    (
      target_tenant_id, 'appointment_booked', 'email', 'Appointment booked',
      $body$Hello {{patient_preferred_name}},

Your appointment with {{practice_name}} is booked.

When: {{appointment_date}} at {{appointment_time}}
Therapist: {{therapist_name}}
Where: {{location_name}} ({{appointment_mode}})

{{notice}}

{{intake_prompt}}
{{patient_onboarding_url}}

{{patient_link_url}}$body$,
      'booking_confirmed', true,
      '{"system_default": true, "subject": "Your appointment is booked"}'::jsonb
    ),
    (
      target_tenant_id, 'appointment_reminder', 'email', 'Appointment reminder',
      $body$Hello {{patient_preferred_name}},

This is a reminder of your appointment with {{practice_name}}.

When: {{appointment_date}} at {{appointment_time}}
Therapist: {{therapist_name}}
Where: {{location_name}} ({{appointment_mode}})

{{patient_link_url}}$body$,
      'appointment_reminder', true,
      '{"system_default": true, "subject": "Reminder: your appointment is coming up"}'::jsonb
    ),
    (
      target_tenant_id, 'appointment_cancelled', 'email', 'Appointment cancelled',
      $body$Hello {{patient_preferred_name}},

Your appointment with {{practice_name}} on {{appointment_date}} at {{appointment_time}} has been cancelled.

If you still need a time, reply to this email and the practice will help you book another one.$body$,
      'booking_cancelled', true,
      '{"system_default": true, "subject": "Your appointment has been cancelled"}'::jsonb
    ),
    (
      target_tenant_id, 'invoice_available', 'email', 'Invoice available',
      $body$Hello {{patient_preferred_name}},

An invoice from {{practice_name}} is ready.

Invoice: {{invoice_number}}
Amount due: {{amount_due}}
Due date: {{due_date}}

The invoice PDF is attached to this email.

{{patient_link_url}}$body$,
      'invoice_issued', true,
      '{"system_default": true, "subject": "Your invoice from {{practice_name}}"}'::jsonb
    ),
    (
      target_tenant_id, 'statement_available', 'email', 'Statement available',
      $body$Hello {{patient_preferred_name}},

A statement from {{practice_name}} is ready.

{{statement_label}}

{{patient_link_url}}$body$,
      'statement_available', true,
      '{"system_default": true, "subject": "Your statement from {{practice_name}}"}'::jsonb
    ),
    (
      target_tenant_id, 'payment_due', 'email', 'Payment due',
      $body$Hello {{patient_preferred_name}},

A payment to {{practice_name}} is still outstanding.

Invoice: {{invoice_number}}
Amount due: {{amount_due}}
Due date: {{due_date}}

The invoice PDF is attached to this email.

{{patient_link_url}}$body$,
      'payment_due', true,
      '{"system_default": true, "subject": "Payment reminder from {{practice_name}}"}'::jsonb
    ),
    (
      target_tenant_id, 'patient_link_verification', 'email', 'Patient Link verification code',
      $body$Hello,

Use this code to open your Patient Link for {{practice_name}}.

Verification code: {{verification_code}}

This code expires at {{code_expires_at}}. If you did not request it, you can ignore this email.$body$,
      'patient_link_verification', true,
      '{"system_default": true, "subject": "Your Patient Link verification code"}'::jsonb
    )
  on conflict (tenant_id, template_key, channel) where deleted_at is null do nothing;
end;
$seed$;

revoke all on function public.seed_tenant_email_notification_defaults(uuid) from public, anon, authenticated, service_role;
