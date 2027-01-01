-- Feedback & Communication: staff-chosen recipients, attachment metadata,
-- and a fuller History record.
--
-- FILE ONLY. Do not apply this migration from the pull request.
-- Apply it only after review, then redeploy notifications-worker.
--
-- No new tables. Extra recipients and resource links are stored in the
-- existing metadata jsonb on patient_feedback_communications.
-- One email is sent per recipient through the existing communication_requests queue.

drop function if exists public.send_patient_feedback_communication(uuid, uuid, text, text, uuid, uuid);

create or replace function public.send_patient_feedback_communication(
  target_tenant_id uuid,
  target_patient_id uuid,
  subject_input text,
  body_input text,
  session_id_input uuid default null,
  booking_id_input uuid default null,
  recipient_emails_input text[] default null,
  resource_ids_input uuid[] default null,
  resources_input jsonb default null
)
returns public.patient_feedback_communications
language plpgsql
security definer
set search_path = public
as $$
declare
  patient_record public.patients%rowtype;
  session_record public.sessions%rowtype;
  actor_profile public.profiles%rowtype;
  recipient_record record;
  responsible_party uuid;
  created_row public.patient_feedback_communications%rowtype;
  actor_name text;
  cleaned_subject text;
  cleaned_body text;
  event_key text;
  cleaned_emails text[] := '{}'::text[];
  email_item text;
  primary_email text;
  primary_type text;
  resources_json jsonb := '[]'::jsonb;
  resource_row public.practice_resources%rowtype;
  resource_id uuid;
  share_url text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if not public.has_tenant_role(target_tenant_id, array['admin', 'therapist', 'receptionist']) then
    raise exception 'Not allowed to send Feedback & Communication for this tenant';
  end if;

  cleaned_subject := btrim(regexp_replace(coalesce(subject_input, ''), '\s+', ' ', 'g'));
  cleaned_body := btrim(coalesce(body_input, ''));
  if cleaned_subject = '' then
    raise exception 'Enter a subject before sending.';
  end if;
  if cleaned_body = '' then
    raise exception 'Enter a message before sending.';
  end if;

  select * into patient_record
  from public.patients
  where id = target_patient_id
    and tenant_id = target_tenant_id
    and deleted_at is null;

  if patient_record.id is null then
    raise exception 'Patient not found';
  end if;

  if session_id_input is not null then
    select * into session_record
    from public.sessions
    where id = session_id_input
      and tenant_id = target_tenant_id
      and patient_id = target_patient_id
      and deleted_at is null;

    if session_record.id is null then
      raise exception 'Session not found';
    end if;

    booking_id_input := coalesce(booking_id_input, session_record.booking_id);
  end if;

  if booking_id_input is not null and not exists (
    select 1 from public.bookings
    where id = booking_id_input
      and tenant_id = target_tenant_id
      and patient_id = target_patient_id
      and deleted_at is null
  ) then
    raise exception 'Booking not found';
  end if;

  select * into actor_profile
  from public.profiles
  where id = auth.uid();

  actor_name := nullif(btrim(concat_ws(' ', actor_profile.first_name, actor_profile.last_name)), '');
  actor_name := coalesce(actor_name, nullif(btrim(actor_profile.email), ''), 'Practice staff');

  if recipient_emails_input is not null then
    foreach email_item in array recipient_emails_input loop
      email_item := lower(btrim(coalesce(email_item, '')));
      if email_item = '' then
        continue;
      end if;
      if not public.feedback_email_is_valid(email_item) then
        raise exception 'Enter a valid email address for each recipient.';
      end if;
      if not (email_item = any(cleaned_emails)) then
        cleaned_emails := array_append(cleaned_emails, email_item);
      end if;
    end loop;
    if coalesce(array_length(cleaned_emails, 1), 0) = 0 then
      raise exception 'Add at least one recipient before sending.';
    end if;
    primary_email := cleaned_emails[1];
    primary_type := case
      when public.feedback_email_is_valid(patient_record.email)
        and lower(btrim(patient_record.email)) = primary_email then 'patient'
      else 'responsible_party'
    end;
    responsible_party := null;
  else
    select * into recipient_record
    from public.resolve_feedback_notification_recipient(target_patient_id);
    primary_email := recipient_record.recipient_email;
    primary_type := recipient_record.recipient_type;
    responsible_party := recipient_record.responsible_party_id;
    if primary_email is not null then
      cleaned_emails := array[lower(btrim(primary_email))];
    end if;
  end if;

  -- Ignore client-supplied titles and URLs. Only tenant-owned resources are stored.
  if resource_ids_input is not null then
    foreach resource_id in array resource_ids_input loop
      select * into resource_row
      from public.practice_resources
      where id = resource_id
        and tenant_id = target_tenant_id
        and deleted_at is null
        and is_active = true;
      if resource_row.id is null then
        raise exception 'One of the selected resources is not available in this practice.';
      end if;
      if resource_row.resource_type in ('link', 'video') then
        share_url := resource_row.source_url;
      else
        share_url := '/r/' || resource_row.share_token;
      end if;
      resources_json := resources_json || jsonb_build_array(jsonb_build_object(
        'id', resource_row.id,
        'title', resource_row.title,
        'shareUrl', share_url
      ));
    end loop;
  end if;

  insert into public.patient_feedback_communications (
    tenant_id,
    patient_id,
    booking_id,
    session_id,
    author_profile_id,
    author_display_name,
    subject,
    body,
    recipient_email,
    recipient_type,
    email_status,
    metadata
  )
  values (
    target_tenant_id,
    target_patient_id,
    booking_id_input,
    session_id_input,
    auth.uid(),
    actor_name,
    cleaned_subject,
    cleaned_body,
    primary_email,
    primary_type,
    case when primary_email is null then 'not_emailed_no_email' else 'queued' end,
    jsonb_build_object(
      'source', case when session_id_input is null then 'case_management' else 'session_workspace' end,
      'recipients', to_jsonb(cleaned_emails),
      'resource_ids', to_jsonb(coalesce(resource_ids_input, '{}'::uuid[])),
      'resources', resources_json
    )
  )
  returning * into created_row;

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
    target_tenant_id,
    target_patient_id,
    'feedback_communication_sent',
    'Communication sent',
    'Sent by ' || actor_name || case
      when coalesce(array_length(cleaned_emails, 1), 0) = 0 then '. Not emailed: no email on file.'
      else ' to ' || array_to_string(cleaned_emails, ', ') || '.'
    end,
    'patient_feedback_communications',
    created_row.id,
    false,
    now(),
    auth.uid(),
    jsonb_build_object(
      'subject', cleaned_subject,
      'email_status', created_row.email_status,
      'session_id', session_id_input,
      'sender', actor_name,
      'recipients', to_jsonb(cleaned_emails),
      'resources', resources_json
    )
  );

  if primary_email is not null then
    event_key := 'email-v1:feedback_communication:' || created_row.id::text;
    perform public.enqueue_workflow_event(
      target_tenant_id,
      'feedback_communication',
      'patient',
      'patient_feedback_communications',
      created_row.id,
      created_row.id,
      event_key,
      jsonb_build_object(
        'notification', 'email-v1',
        'email_kind', 'feedback_communication',
        'feedback_id', created_row.id,
        'subject', cleaned_subject,
        'recipients', to_jsonb(cleaned_emails)
      ),
      target_patient_id,
      responsible_party,
      booking_id_input,
      session_id_input,
      null,
      null,
      null,
      auth.uid()
    );
  end if;

  return created_row;
end;
$$;

revoke all on function public.send_patient_feedback_communication(uuid, uuid, text, text, uuid, uuid, text[], uuid[], jsonb) from public, anon;
grant execute on function public.send_patient_feedback_communication(uuid, uuid, text, text, uuid, uuid, text[], uuid[], jsonb) to authenticated;

comment on function public.send_patient_feedback_communication(uuid, uuid, text, text, uuid, uuid, text[], uuid[], jsonb) is
  'Stores Feedback & Communication, writes a Communication sent history entry, and queues one branded email per chosen recipient.';
