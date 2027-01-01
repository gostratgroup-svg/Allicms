-- Completed patient-linked tasks write to patient_history_events.
-- Personal to-dos stay private; only the history entry is visible to practice staff.
-- Un-completing a personal to-do voids that history entry.

create or replace function public.profile_display_name(target_profile_id uuid)
returns text
language sql
stable
set search_path = public
as $$
  select coalesce(
    nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''),
    nullif(btrim(p.email), ''),
    'Practice staff'
  )
  from public.profiles p
  where p.id = target_profile_id
$$;

create or replace function public.enrich_patient_history_event()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  actor_name text;
  invoice_number text;
begin
  actor_name := coalesce(
    public.profile_display_name(coalesce(new.created_by_profile_id, auth.uid())),
    'Practice staff'
  );

  if new.event_type in ('invoice_confirmed', 'invoice_issued', 'draft_invoice_created') then
    invoice_number := nullif(btrim(coalesce(new.metadata ->> 'invoice_number', '')), '');
    if invoice_number is null and new.source_table = 'invoices' and new.source_id is not null then
      select coalesce(i.invoice_number, i.draft_reference)
      into invoice_number
      from public.invoices i
      where i.id = new.source_id;
    end if;
    invoice_number := coalesce(invoice_number, 'invoice');

    if new.event_type = 'invoice_confirmed' then
      new.event_title := 'Invoice ' || invoice_number || ' confirmed by ' || actor_name;
      new.event_body := new.event_title;
    elsif new.event_type = 'invoice_issued' then
      new.event_title := 'Invoice ' || invoice_number || ' issued by ' || actor_name;
      new.event_body := new.event_title;
    else
      new.event_title := 'Session billed by ' || actor_name;
      new.event_body := 'Draft invoice ' || invoice_number || ' created from the completed session.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists patient_history_events_enrich on public.patient_history_events;
create trigger patient_history_events_enrich
before insert on public.patient_history_events
for each row execute function public.enrich_patient_history_event();

create or replace function public.record_finalised_note_patient_history()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  actor_name text;
begin
  if new.deleted_at is not null then
    return new;
  end if;

  if new.note_status not in ('finalised', 'signed', 'amended', 'locked') then
    return new;
  end if;

  if TG_OP = 'UPDATE' and old.note_status in ('finalised', 'signed', 'amended', 'locked') then
    return new;
  end if;

  if new.patient_id is null then
    return new;
  end if;

  if exists (
    select 1
    from public.patient_history_events e
    where e.tenant_id = new.tenant_id
      and e.patient_id = new.patient_id
      and e.source_table = 'clinical_notes'
      and e.source_id = new.id
      and e.event_type = 'clinical_note_finalised'
      and e.deleted_at is null
  ) then
    return new;
  end if;

  actor_name := coalesce(
    public.profile_display_name(coalesce(new.finalised_by_profile_id, auth.uid())),
    'Practice staff'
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
    new.tenant_id,
    new.patient_id,
    'clinical_note_finalised',
    case
      when new.note_type = 'process_note' then 'Process note completed by ' || actor_name
      else coalesce(new.note_title, 'Clinical note') || ' completed by ' || actor_name
    end,
    'Completed by ' || actor_name,
    'clinical_notes',
    new.id,
    false,
    coalesce(new.finalised_at, now()),
    coalesce(new.finalised_by_profile_id, auth.uid()),
    jsonb_build_object('note_type', new.note_type, 'session_id', new.session_id)
  );

  return new;
end;
$$;

drop trigger if exists clinical_notes_patient_history on public.clinical_notes;
create trigger clinical_notes_patient_history
after insert or update of note_status on public.clinical_notes
for each row execute function public.record_finalised_note_patient_history();

create or replace function public.sync_user_todo_patient_history()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  actor_name text;
begin
  if new.deleted_at is not null then
    update public.patient_history_events
    set deleted_at = now()
    where tenant_id = new.tenant_id
      and source_table = 'user_todos'
      and source_id = new.id
      and event_type = 'user_todo_completed'
      and deleted_at is null;
    return new;
  end if;

  if new.completed_at is not null and (TG_OP = 'INSERT' or old.completed_at is null) then
    if new.patient_id is null then
      return new;
    end if;

    if exists (
      select 1
      from public.patient_history_events e
      where e.tenant_id = new.tenant_id
        and e.source_table = 'user_todos'
        and e.source_id = new.id
        and e.event_type = 'user_todo_completed'
        and e.deleted_at is null
    ) then
      return new;
    end if;

    actor_name := coalesce(public.profile_display_name(new.user_id), 'Practice staff');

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
      new.tenant_id,
      new.patient_id,
      'user_todo_completed',
      'Task completed: ' || new.title,
      'Completed by ' || actor_name || ' at ' || to_char(new.completed_at at time zone 'UTC', 'FMDD Mon YYYY HH24:MI'),
      'user_todos',
      new.id,
      false,
      new.completed_at,
      new.user_id,
      jsonb_build_object('todo_title', new.title, 'completed_by', actor_name)
    );
  elsif new.completed_at is null and TG_OP = 'UPDATE' and old.completed_at is not null then
    update public.patient_history_events
    set deleted_at = now()
    where tenant_id = new.tenant_id
      and source_table = 'user_todos'
      and source_id = new.id
      and event_type = 'user_todo_completed'
      and deleted_at is null;
  end if;

  return new;
end;
$$;

drop trigger if exists user_todos_patient_history on public.user_todos;
create trigger user_todos_patient_history
after insert or update of completed_at, patient_id, deleted_at, title on public.user_todos
for each row execute function public.sync_user_todo_patient_history();

create or replace function public.void_user_todo_patient_history(target_todo_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  todo_record public.user_todos%rowtype;
begin
  select *
  into todo_record
  from public.user_todos
  where id = target_todo_id;

  if todo_record.id is null then
    raise exception 'Personal to-do not found';
  end if;

  if todo_record.user_id is distinct from auth.uid() then
    raise exception 'Personal to-dos can only be changed by their owner';
  end if;

  if not public.is_tenant_member(todo_record.tenant_id) then
    raise exception 'Not allowed to update this patient history';
  end if;

  update public.patient_history_events
  set deleted_at = now()
  where tenant_id = todo_record.tenant_id
    and source_table = 'user_todos'
    and source_id = todo_record.id
    and event_type = 'user_todo_completed'
    and deleted_at is null;
end;
$$;

revoke all on function public.profile_display_name(uuid) from public, anon, authenticated;
revoke all on function public.enrich_patient_history_event() from public, anon, authenticated;
revoke all on function public.record_finalised_note_patient_history() from public, anon, authenticated;
revoke all on function public.sync_user_todo_patient_history() from public, anon, authenticated;
revoke all on function public.void_user_todo_patient_history(uuid) from public, anon;
grant execute on function public.void_user_todo_patient_history(uuid) to authenticated;
