-- Support tickets for practice staff. Patients do not use this flow.
-- Tickets go to the AlliDesk Super Admin back office.
-- This file is the migration. It is not applied by the pull request.
-- Apply it only after review, then redeploy notifications-worker.
-- Do not apply this to a live Supabase project from the agent.

create sequence if not exists public.support_ticket_number_seq
  as bigint
  start with 1001
  increment by 1
  minvalue 1001
  no maxvalue
  cache 1;

create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  ticket_number text not null,
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  created_by_profile_id uuid references public.profiles(id) on delete set null,
  created_by_name text not null,
  created_by_email text,
  created_by_role text not null,
  topic text not null,
  issue_kind text not null,
  urgency text not null,
  description text not null,
  page_url text,
  browser_info text,
  status text not null default 'open',
  screenshot_path text,
  screenshot_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz,
  deleted_at timestamptz,
  constraint support_tickets_ticket_number_unique unique (ticket_number),
  constraint support_tickets_ticket_number_check
    check (ticket_number ~ '^AD-[0-9]{4,}$'),
  constraint support_tickets_created_by_name_check
    check (btrim(created_by_name) <> ''),
  constraint support_tickets_created_by_role_check
    check (created_by_role in ('admin', 'therapist', 'receptionist', 'finance')),
  constraint support_tickets_topic_check
    check (topic in (
      'bookings_calendar',
      'patients',
      'sessions_notes',
      'invoices_payments',
      'patient_link',
      'practice_setup',
      'login_access',
      'something_else'
    )),
  constraint support_tickets_issue_kind_check
    check (issue_kind in ('not_working', 'how_do_i', 'idea_request')),
  constraint support_tickets_urgency_check
    check (urgency in ('blocking', 'soon', 'whenever')),
  constraint support_tickets_description_check
    check (btrim(description) <> '' and char_length(description) <= 800),
  constraint support_tickets_page_url_check
    check (page_url is null or char_length(page_url) <= 500),
  constraint support_tickets_browser_info_check
    check (browser_info is null or char_length(browser_info) <= 400),
  constraint support_tickets_status_check
    check (status in ('open', 'in_progress', 'resolved')),
  constraint support_tickets_screenshot_path_check
    check (screenshot_path is null or char_length(screenshot_path) <= 400),
  constraint support_tickets_screenshot_name_check
    check (screenshot_name is null or char_length(screenshot_name) <= 180)
);

create index if not exists support_tickets_tenant_created_idx
  on public.support_tickets (tenant_id, created_at desc)
  where deleted_at is null;

create index if not exists support_tickets_status_urgency_idx
  on public.support_tickets (status, urgency, created_at desc)
  where deleted_at is null;

create table if not exists public.support_ticket_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets(id) on delete restrict,
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  author_profile_id uuid references public.profiles(id) on delete set null,
  author_name text not null,
  author_kind text not null,
  body text not null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint support_ticket_messages_author_name_check
    check (btrim(author_name) <> ''),
  constraint support_ticket_messages_author_kind_check
    check (author_kind in ('staff', 'allidesk')),
  constraint support_ticket_messages_body_check
    check (btrim(body) <> '' and char_length(body) <= 2000)
);

create index if not exists support_ticket_messages_ticket_idx
  on public.support_ticket_messages (ticket_id, created_at asc)
  where deleted_at is null;

create table if not exists public.support_ticket_internal_notes (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets(id) on delete restrict,
  author_profile_id uuid references public.profiles(id) on delete set null,
  author_name text not null,
  body text not null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint support_ticket_internal_notes_author_name_check
    check (btrim(author_name) <> ''),
  constraint support_ticket_internal_notes_body_check
    check (btrim(body) <> '' and char_length(body) <= 2000)
);

create index if not exists support_ticket_internal_notes_ticket_idx
  on public.support_ticket_internal_notes (ticket_id, created_at asc)
  where deleted_at is null;

drop trigger if exists support_tickets_set_updated_at on public.support_tickets;
create trigger support_tickets_set_updated_at
before update on public.support_tickets
for each row execute function public.set_updated_at();

alter table public.support_tickets enable row level security;
alter table public.support_ticket_messages enable row level security;
alter table public.support_ticket_internal_notes enable row level security;

drop policy if exists "practice staff can read their practice tickets" on public.support_tickets;
create policy "practice staff can read their practice tickets"
on public.support_tickets
for select
to authenticated
using (
  deleted_at is null
  and (
    public.is_super_admin()
    or public.has_tenant_role(tenant_id, array['admin', 'therapist', 'receptionist', 'finance'])
  )
);

drop policy if exists "practice staff can read ticket replies" on public.support_ticket_messages;
create policy "practice staff can read ticket replies"
on public.support_ticket_messages
for select
to authenticated
using (
  deleted_at is null
  and (
    public.is_super_admin()
    or public.has_tenant_role(tenant_id, array['admin', 'therapist', 'receptionist', 'finance'])
  )
);

drop policy if exists "super admins can read ticket internal notes" on public.support_ticket_internal_notes;
create policy "super admins can read ticket internal notes"
on public.support_ticket_internal_notes
for select
to authenticated
using (
  deleted_at is null
  and public.is_super_admin()
);

revoke all on public.support_tickets from anon, authenticated;
revoke all on public.support_ticket_messages from anon, authenticated;
revoke all on public.support_ticket_internal_notes from anon, authenticated;
grant select on public.support_tickets to authenticated;
grant select on public.support_ticket_messages to authenticated;
grant select on public.support_ticket_internal_notes to authenticated;
grant select, insert, update on public.support_tickets to service_role;
grant select, insert, update on public.support_ticket_messages to service_role;
grant select, insert, update on public.support_ticket_internal_notes to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'support-ticket-attachments',
  'support-ticket-attachments',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.can_access_support_ticket_object(target_bucket_id text, target_object_path text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, storage, pg_temp
as $$
declare
  tenant_folder text;
  ticket_folder text;
begin
  if target_bucket_id is distinct from 'support-ticket-attachments' then
    return false;
  end if;

  tenant_folder := (storage.foldername(target_object_path))[1];
  ticket_folder := (storage.foldername(target_object_path))[2];
  if tenant_folder is null or ticket_folder is null then
    return false;
  end if;
  if tenant_folder !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  if ticket_folder !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;

  if public.is_super_admin() then
    return exists (
      select 1
      from public.support_tickets t
      where t.id = ticket_folder::uuid
        and t.tenant_id = tenant_folder::uuid
        and t.deleted_at is null
    );
  end if;

  return public.has_tenant_role(tenant_folder::uuid, array['admin', 'therapist', 'receptionist', 'finance'])
    and exists (
      select 1
      from public.support_tickets t
      where t.id = ticket_folder::uuid
        and t.tenant_id = tenant_folder::uuid
        and t.deleted_at is null
    );
end;
$$;

drop policy if exists "staff and super admins can read ticket screenshots" on storage.objects;
create policy "staff and super admins can read ticket screenshots"
on storage.objects
for select
to authenticated
using (public.can_access_support_ticket_object(bucket_id, name));

drop policy if exists "staff can upload ticket screenshots" on storage.objects;
create policy "staff can upload ticket screenshots"
on storage.objects
for insert
to authenticated
with check (public.can_access_support_ticket_object(bucket_id, name));

create or replace function public.support_ticket_staff_membership(target_tenant_id uuid)
returns table(role text, display_name text, email text)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  actor_id uuid := auth.uid();
begin
  if actor_id is null or target_tenant_id is null then
    raise exception 'Sign in to send a support ticket';
  end if;

  if not exists (
    select 1
    from public.tenant_users tu
    join public.profiles p on p.id = tu.profile_id
    where tu.tenant_id = target_tenant_id
      and tu.profile_id = actor_id
      and tu.is_active = true
      and tu.deleted_at is null
      and p.deleted_at is null
      and tu.role in ('admin', 'therapist', 'receptionist', 'finance')
  ) then
    raise exception 'Only practice staff can send a support ticket';
  end if;

  return query
  select
    tu.role,
    btrim(concat_ws(' ', p.first_name, p.last_name)),
    p.email
  from public.tenant_users tu
  join public.profiles p on p.id = tu.profile_id
  where tu.tenant_id = target_tenant_id
    and tu.profile_id = actor_id
    and tu.is_active = true
    and tu.deleted_at is null
    and p.deleted_at is null
    and tu.role in ('admin', 'therapist', 'receptionist', 'finance')
  limit 1;
end;
$$;

create or replace function public.support_ticket_topic_label(topic_input text)
returns text
language sql
immutable
as $$
  select case topic_input
    when 'bookings_calendar' then 'Bookings and calendar'
    when 'patients' then 'Patients'
    when 'sessions_notes' then 'Sessions and notes'
    when 'invoices_payments' then 'Invoices and payments'
    when 'patient_link' then 'Patient Link'
    when 'practice_setup' then 'Practice setup'
    when 'login_access' then 'Login and access'
    else 'Something else'
  end;
$$;

create or replace function public.support_ticket_kind_label(kind_input text)
returns text
language sql
immutable
as $$
  select case kind_input
    when 'not_working' then 'Something isn''t working'
    when 'how_do_i' then 'How do I...'
    else 'Idea or request'
  end;
$$;

create or replace function public.support_ticket_urgency_label(urgency_input text)
returns text
language sql
immutable
as $$
  select case urgency_input
    when 'blocking' then 'Blocking my work'
    when 'soon' then 'Soon'
    else 'Whenever'
  end;
$$;

create or replace function public.enqueue_support_ticket_email(
  target_ticket public.support_tickets,
  event_type_input text,
  recipient_email_input text,
  recipient_name_input text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  practice_name text;
begin
  if recipient_email_input is null or btrim(recipient_email_input) = '' then
    return;
  end if;

  select t.practice_name into practice_name
  from public.tenants t
  where t.id = target_ticket.tenant_id;

  perform public.enqueue_workflow_event(
    target_ticket.tenant_id,
    event_type_input,
    'system',
    'support_tickets',
    null,
    target_ticket.id,
    'email-v1:' || event_type_input || ':' || target_ticket.id::text || ':' || gen_random_uuid()::text,
    jsonb_build_object(
      'ticket_id', target_ticket.id,
      'ticket_number', target_ticket.ticket_number,
      'practice_name', coalesce(practice_name, 'A practice'),
      'staff_name', target_ticket.created_by_name,
      'staff_role', target_ticket.created_by_role,
      'topic_label', public.support_ticket_topic_label(target_ticket.topic),
      'kind_label', public.support_ticket_kind_label(target_ticket.issue_kind),
      'urgency_label', public.support_ticket_urgency_label(target_ticket.urgency),
      'status', target_ticket.status,
      'recipient_email', lower(btrim(recipient_email_input)),
      'recipient_name', coalesce(nullif(btrim(recipient_name_input), ''), 'there'),
      'help_url', case
        when event_type_input = 'support_ticket_created' then 'https://allidesk.co.za/super-admin/tickets/' || target_ticket.id::text
        else 'https://allidesk.co.za/help/support/' || target_ticket.id::text
      end
    ),
    null, null, null, null, null, null, null,
    target_ticket.created_by_profile_id
  );
end;
$$;

create or replace function public.create_support_ticket(
  target_tenant_id uuid,
  topic_input text,
  issue_kind_input text,
  urgency_input text,
  description_input text,
  page_url_input text default null,
  browser_info_input text default null
)
returns public.support_tickets
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  membership record;
  created_row public.support_tickets;
  admin_row record;
  clean_description text := btrim(coalesce(description_input, ''));
  clean_page_url text := nullif(btrim(coalesce(page_url_input, '')), '');
  clean_browser text := nullif(btrim(coalesce(browser_info_input, '')), '');
  staff_name text;
begin
  select * into membership from public.support_ticket_staff_membership(target_tenant_id);

  if topic_input not in (
    'bookings_calendar', 'patients', 'sessions_notes', 'invoices_payments',
    'patient_link', 'practice_setup', 'login_access', 'something_else'
  ) then
    raise exception 'Choose what the ticket is about';
  end if;
  if issue_kind_input not in ('not_working', 'how_do_i', 'idea_request') then
    raise exception 'Choose what kind of issue this is';
  end if;
  if urgency_input not in ('blocking', 'soon', 'whenever') then
    raise exception 'Choose how urgent this is';
  end if;
  if clean_description = '' or char_length(clean_description) > 800 then
    raise exception 'Add a short description of the issue';
  end if;
  if clean_page_url is not null and char_length(clean_page_url) > 500 then
    clean_page_url := left(clean_page_url, 500);
  end if;
  if clean_browser is not null and char_length(clean_browser) > 400 then
    clean_browser := left(clean_browser, 400);
  end if;

  staff_name := coalesce(nullif(membership.display_name, ''), 'Practice staff');

  insert into public.support_tickets (
    ticket_number, tenant_id, created_by_profile_id, created_by_name, created_by_email, created_by_role,
    topic, issue_kind, urgency, description, page_url, browser_info, status
  ) values (
    'AD-' || nextval('public.support_ticket_number_seq')::text,
    target_tenant_id,
    auth.uid(),
    staff_name,
    membership.email,
    membership.role,
    topic_input,
    issue_kind_input,
    urgency_input,
    clean_description,
    clean_page_url,
    clean_browser,
    'open'
  )
  returning * into created_row;

  for admin_row in
    select p.email, btrim(concat_ws(' ', p.first_name, p.last_name)) as display_name
    from public.profiles p
    where p.is_super_admin = true
      and p.deleted_at is null
      and p.email is not null
      and btrim(p.email) <> ''
  loop
    perform public.enqueue_support_ticket_email(
      created_row,
      'support_ticket_created',
      admin_row.email,
      admin_row.display_name
    );
  end loop;

  return created_row;
end;
$$;

create or replace function public.attach_support_ticket_screenshot(
  target_ticket_id uuid,
  screenshot_path_input text,
  screenshot_name_input text
)
returns public.support_tickets
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  ticket_row public.support_tickets;
  expected_prefix text;
begin
  select * into ticket_row
  from public.support_tickets
  where id = target_ticket_id
    and deleted_at is null;

  if ticket_row.id is null then
    raise exception 'Ticket not found';
  end if;

  perform public.support_ticket_staff_membership(ticket_row.tenant_id);

  if ticket_row.created_by_profile_id is distinct from auth.uid() then
    raise exception 'Only the person who sent the ticket can add a screenshot';
  end if;

  expected_prefix := ticket_row.tenant_id::text || '/' || ticket_row.id::text || '/';
  if screenshot_path_input is null or screenshot_path_input not like expected_prefix || '%' then
    raise exception 'Screenshot path is not valid';
  end if;

  update public.support_tickets
  set screenshot_path = screenshot_path_input,
      screenshot_name = nullif(btrim(coalesce(screenshot_name_input, '')), '')
  where id = ticket_row.id
  returning * into ticket_row;

  return ticket_row;
end;
$$;

create or replace function public.list_practice_support_tickets(target_tenant_id uuid)
returns setof public.support_tickets
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.support_ticket_staff_membership(target_tenant_id);

  return query
  select t.*
  from public.support_tickets t
  where t.tenant_id = target_tenant_id
    and t.deleted_at is null
  order by t.created_at desc;
end;
$$;

create or replace function public.get_practice_support_ticket(target_ticket_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  ticket_row public.support_tickets;
  messages jsonb;
begin
  select * into ticket_row
  from public.support_tickets
  where id = target_ticket_id
    and deleted_at is null;

  if ticket_row.id is null then
    raise exception 'Ticket not found';
  end if;

  perform public.support_ticket_staff_membership(ticket_row.tenant_id);

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', m.id,
    'author_name', m.author_name,
    'author_kind', m.author_kind,
    'body', m.body,
    'created_at', m.created_at
  ) order by m.created_at), '[]'::jsonb)
  into messages
  from public.support_ticket_messages m
  where m.ticket_id = ticket_row.id
    and m.deleted_at is null;

  return jsonb_build_object(
    'ticket', to_jsonb(ticket_row),
    'messages', messages
  );
end;
$$;

create or replace function public.list_super_admin_support_tickets(
  status_input text default null,
  tenant_id_input uuid default null,
  urgency_input text default null,
  topic_input text default null
)
returns table(
  id uuid,
  ticket_number text,
  tenant_id uuid,
  practice_name text,
  created_by_name text,
  created_by_role text,
  topic text,
  issue_kind text,
  urgency text,
  status text,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.require_super_admin();

  return query
  select
    t.id,
    t.ticket_number,
    t.tenant_id,
    ten.practice_name,
    t.created_by_name,
    t.created_by_role,
    t.topic,
    t.issue_kind,
    t.urgency,
    t.status,
    t.created_at,
    t.updated_at
  from public.support_tickets t
  join public.tenants ten on ten.id = t.tenant_id
  where t.deleted_at is null
    and (status_input is null or status_input = '' or t.status = status_input)
    and (tenant_id_input is null or t.tenant_id = tenant_id_input)
    and (urgency_input is null or urgency_input = '' or t.urgency = urgency_input)
    and (topic_input is null or topic_input = '' or t.topic = topic_input)
  order by
    case t.status when 'open' then 0 when 'in_progress' then 1 else 2 end,
    case t.urgency when 'blocking' then 0 when 'soon' then 1 else 2 end,
    t.created_at desc;
end;
$$;

create or replace function public.get_super_admin_support_ticket(target_ticket_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  ticket_row public.support_tickets;
  practice_name text;
  messages jsonb;
  notes jsonb;
begin
  perform public.require_super_admin();

  select * into ticket_row
  from public.support_tickets
  where id = target_ticket_id
    and deleted_at is null;

  if ticket_row.id is null then
    raise exception 'Ticket not found';
  end if;

  select t.practice_name into practice_name
  from public.tenants t
  where t.id = ticket_row.tenant_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', m.id,
    'author_name', m.author_name,
    'author_kind', m.author_kind,
    'body', m.body,
    'created_at', m.created_at
  ) order by m.created_at), '[]'::jsonb)
  into messages
  from public.support_ticket_messages m
  where m.ticket_id = ticket_row.id
    and m.deleted_at is null;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', n.id,
    'author_name', n.author_name,
    'body', n.body,
    'created_at', n.created_at
  ) order by n.created_at), '[]'::jsonb)
  into notes
  from public.support_ticket_internal_notes n
  where n.ticket_id = ticket_row.id
    and n.deleted_at is null;

  return jsonb_build_object(
    'ticket', to_jsonb(ticket_row) || jsonb_build_object('practice_name', practice_name),
    'messages', messages,
    'internal_notes', notes
  );
end;
$$;

create or replace function public.super_admin_update_support_ticket_status(
  target_ticket_id uuid,
  status_input text
)
returns public.support_tickets
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  ticket_row public.support_tickets;
  previous_status text;
begin
  perform public.require_super_admin();

  if status_input not in ('open', 'in_progress', 'resolved') then
    raise exception 'Choose Open, In progress, or Resolved';
  end if;

  select * into ticket_row
  from public.support_tickets
  where id = target_ticket_id
    and deleted_at is null
  for update;

  if ticket_row.id is null then
    raise exception 'Ticket not found';
  end if;

  previous_status := ticket_row.status;

  update public.support_tickets
  set status = status_input,
      resolved_at = case when status_input = 'resolved' then now() else null end
  where id = ticket_row.id
  returning * into ticket_row;

  if status_input = 'resolved' and previous_status is distinct from 'resolved' then
    perform public.enqueue_support_ticket_email(
      ticket_row,
      'support_ticket_resolved',
      ticket_row.created_by_email,
      ticket_row.created_by_name
    );
  end if;

  return ticket_row;
end;
$$;

create or replace function public.super_admin_reply_support_ticket(
  target_ticket_id uuid,
  body_input text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  ticket_row public.support_tickets;
  actor_name text;
  clean_body text := btrim(coalesce(body_input, ''));
begin
  perform public.require_super_admin();

  if clean_body = '' or char_length(clean_body) > 2000 then
    raise exception 'Write a short reply for the staff member';
  end if;

  select * into ticket_row
  from public.support_tickets
  where id = target_ticket_id
    and deleted_at is null
  for update;

  if ticket_row.id is null then
    raise exception 'Ticket not found';
  end if;

  select coalesce(nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''), 'AlliDesk team')
  into actor_name
  from public.profiles p
  where p.id = auth.uid();

  insert into public.support_ticket_messages (
    ticket_id, tenant_id, author_profile_id, author_name, author_kind, body
  ) values (
    ticket_row.id, ticket_row.tenant_id, auth.uid(), actor_name, 'allidesk', clean_body
  );

  if ticket_row.status = 'open' then
    update public.support_tickets
    set status = 'in_progress'
    where id = ticket_row.id
    returning * into ticket_row;
  end if;

  perform public.enqueue_support_ticket_email(
    ticket_row,
    'support_ticket_replied',
    ticket_row.created_by_email,
    ticket_row.created_by_name
  );

  return public.get_super_admin_support_ticket(ticket_row.id);
end;
$$;

create or replace function public.super_admin_add_support_ticket_note(
  target_ticket_id uuid,
  body_input text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  ticket_row public.support_tickets;
  actor_name text;
  clean_body text := btrim(coalesce(body_input, ''));
begin
  perform public.require_super_admin();

  if clean_body = '' or char_length(clean_body) > 2000 then
    raise exception 'Write a short internal note';
  end if;

  select * into ticket_row
  from public.support_tickets
  where id = target_ticket_id
    and deleted_at is null;

  if ticket_row.id is null then
    raise exception 'Ticket not found';
  end if;

  select coalesce(nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''), 'AlliDesk team')
  into actor_name
  from public.profiles p
  where p.id = auth.uid();

  insert into public.support_ticket_internal_notes (
    ticket_id, author_profile_id, author_name, body
  ) values (
    ticket_row.id, auth.uid(), actor_name, clean_body
  );

  return public.get_super_admin_support_ticket(ticket_row.id);
end;
$$;

create or replace function public.count_open_support_tickets()
returns integer
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  open_count integer;
begin
  perform public.require_super_admin();

  select count(*)::integer into open_count
  from public.support_tickets
  where deleted_at is null
    and status in ('open', 'in_progress');

  return coalesce(open_count, 0);
end;
$$;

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
        'support_ticket_created', 'support_ticket_replied', 'support_ticket_resolved'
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

revoke all on function public.can_access_support_ticket_object(text, text) from public, anon;
grant execute on function public.can_access_support_ticket_object(text, text) to authenticated, service_role;

revoke all on function public.support_ticket_staff_membership(uuid) from public, anon, authenticated;
grant execute on function public.support_ticket_staff_membership(uuid) to service_role;

revoke all on function public.support_ticket_topic_label(text) from public, anon;
grant execute on function public.support_ticket_topic_label(text) to authenticated, service_role;
revoke all on function public.support_ticket_kind_label(text) from public, anon;
grant execute on function public.support_ticket_kind_label(text) to authenticated, service_role;
revoke all on function public.support_ticket_urgency_label(text) from public, anon;
grant execute on function public.support_ticket_urgency_label(text) to authenticated, service_role;

revoke all on function public.enqueue_support_ticket_email(public.support_tickets, text, text, text) from public, anon, authenticated;
grant execute on function public.enqueue_support_ticket_email(public.support_tickets, text, text, text) to service_role;

revoke all on function public.create_support_ticket(uuid, text, text, text, text, text, text) from public, anon;
grant execute on function public.create_support_ticket(uuid, text, text, text, text, text, text) to authenticated;

revoke all on function public.attach_support_ticket_screenshot(uuid, text, text) from public, anon;
grant execute on function public.attach_support_ticket_screenshot(uuid, text, text) to authenticated;

revoke all on function public.list_practice_support_tickets(uuid) from public, anon;
grant execute on function public.list_practice_support_tickets(uuid) to authenticated;

revoke all on function public.get_practice_support_ticket(uuid) from public, anon;
grant execute on function public.get_practice_support_ticket(uuid) to authenticated;

revoke all on function public.list_super_admin_support_tickets(text, uuid, text, text) from public, anon;
grant execute on function public.list_super_admin_support_tickets(text, uuid, text, text) to authenticated;

revoke all on function public.get_super_admin_support_ticket(uuid) from public, anon;
grant execute on function public.get_super_admin_support_ticket(uuid) to authenticated;

revoke all on function public.super_admin_update_support_ticket_status(uuid, text) from public, anon;
grant execute on function public.super_admin_update_support_ticket_status(uuid, text) to authenticated;

revoke all on function public.super_admin_reply_support_ticket(uuid, text) from public, anon;
grant execute on function public.super_admin_reply_support_ticket(uuid, text) to authenticated;

revoke all on function public.super_admin_add_support_ticket_note(uuid, text) from public, anon;
grant execute on function public.super_admin_add_support_ticket_note(uuid, text) to authenticated;

revoke all on function public.count_open_support_tickets() from public, anon;
grant execute on function public.count_open_support_tickets() to authenticated;

revoke all on function public.claim_notification_outbox_events(text, integer) from public, anon, authenticated;
grant execute on function public.claim_notification_outbox_events(text, integer) to service_role;

comment on table public.support_tickets is 'Practice staff support tickets for the AlliDesk Super Admin back office. Ticket text may contain sensitive practice details.';
comment on table public.support_ticket_messages is 'Staff-visible replies on a support ticket.';
comment on table public.support_ticket_internal_notes is 'Super Admin notes that practice staff cannot read.';
comment on function public.create_support_ticket(uuid, text, text, text, text, text, text) is 'Creates a practice staff support ticket and queues Super Admin emails without ticket description text.';
