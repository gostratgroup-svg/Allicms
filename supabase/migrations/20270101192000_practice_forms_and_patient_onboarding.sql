-- FLAG: Do not apply this migration from the agent. Review and apply separately.
-- Practice forms (multiple custom forms), booking attachments, Patient Link
-- onboarding status, and outstanding-form to-dos. Public access stays on
-- security-definer RPCs scoped to a valid Patient Link session.
-- Patient Link verification and token storage are unchanged.

-- ---------------------------------------------------------------------------
-- 1. Personal to-dos can be created by booking triggers for another owner.
-- ---------------------------------------------------------------------------

alter table public.user_todos
  add column if not exists booking_id uuid references public.bookings(id) on delete set null,
  add column if not exists source_kind text;

alter table public.user_todos
  drop constraint if exists user_todos_source_kind_check;

alter table public.user_todos
  add constraint user_todos_source_kind_check
  check (source_kind is null or source_kind in ('patient_onboarding', 'booking_form'));

create unique index if not exists user_todos_open_onboarding_patient_idx
  on public.user_todos (tenant_id, patient_id)
  where deleted_at is null
    and completed_at is null
    and source_kind = 'patient_onboarding'
    and patient_id is not null;

create unique index if not exists user_todos_open_booking_form_idx
  on public.user_todos (tenant_id, booking_id, title)
  where deleted_at is null
    and completed_at is null
    and source_kind = 'booking_form'
    and booking_id is not null;

create index if not exists user_todos_booking_idx
  on public.user_todos (booking_id)
  where booking_id is not null and deleted_at is null;

create or replace function public.validate_user_todo_integrity()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if TG_OP = 'UPDATE' then
    if new.tenant_id is distinct from old.tenant_id or new.user_id is distinct from old.user_id then
      raise exception 'Personal to-do ownership cannot be changed';
    end if;
  end if;

  if current_setting('allidesk.allow_system_todo', true) is distinct from 'on' then
    if new.user_id is distinct from auth.uid() then
      raise exception 'Personal to-dos can only be saved by their owner';
    end if;
  end if;

  if new.patient_id is not null and not exists (
    select 1 from public.patients p
    where p.id = new.patient_id and p.tenant_id = new.tenant_id and p.deleted_at is null
  ) then
    raise exception 'Linked patient must belong to the same practice';
  end if;

  if new.booking_id is not null and not exists (
    select 1 from public.bookings b
    where b.id = new.booking_id and b.tenant_id = new.tenant_id and b.deleted_at is null
  ) then
    raise exception 'Linked booking must belong to the same practice';
  end if;

  return new;
end;
$$;

revoke all on function public.validate_user_todo_integrity() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Practice forms, versions, questions, booking attachments, submissions.
-- ---------------------------------------------------------------------------

create table if not exists public.practice_forms (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null,
  description text,
  purpose text not null default 'other',
  is_active boolean not null default true,
  include_in_patient_link_onboarding boolean not null default false,
  current_version_number integer not null default 0,
  created_by_profile_id uuid references public.profiles(id) on delete set null,
  updated_by_profile_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint practice_forms_name_not_blank_check check (btrim(name) <> ''),
  constraint practice_forms_name_length_check check (char_length(name) <= 120),
  constraint practice_forms_description_length_check check (description is null or char_length(description) <= 500),
  constraint practice_forms_purpose_check check (purpose in ('onboarding', 'intake', 'assessment', 'other'))
);

create index if not exists practice_forms_tenant_idx
  on public.practice_forms (tenant_id, is_active)
  where deleted_at is null;

create table if not exists public.practice_form_versions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  form_id uuid not null references public.practice_forms(id) on delete cascade,
  version_number integer not null,
  published_at timestamptz not null default now(),
  published_by_profile_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint practice_form_versions_version_check check (version_number > 0)
);

create unique index if not exists practice_form_versions_form_version_idx
  on public.practice_form_versions (form_id, version_number)
  where deleted_at is null;

create table if not exists public.practice_form_questions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  form_id uuid not null references public.practice_forms(id) on delete cascade,
  form_version_id uuid not null references public.practice_form_versions(id) on delete cascade,
  question_key text not null,
  question_type text not null,
  question_text text not null,
  help_text text,
  is_required boolean not null default false,
  is_active boolean not null default true,
  display_order integer not null default 0,
  options jsonb not null default '[]'::jsonb,
  profile_field_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint practice_form_questions_key_not_blank_check check (btrim(question_key) <> ''),
  constraint practice_form_questions_text_not_blank_check check (btrim(question_text) <> ''),
  constraint practice_form_questions_text_length_check check (char_length(question_text) <= 240),
  constraint practice_form_questions_help_length_check check (help_text is null or char_length(help_text) <= 500),
  constraint practice_form_questions_type_check
    check (question_type in ('short_text', 'long_text', 'single_choice', 'multiple_choice', 'yes_no', 'date', 'number', 'profile_field')),
  constraint practice_form_questions_order_check check (display_order >= 0)
);

create unique index if not exists practice_form_questions_version_key_idx
  on public.practice_form_questions (form_version_id, question_key)
  where deleted_at is null;

create table if not exists public.booking_forms (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  booking_id uuid not null references public.bookings(id) on delete cascade,
  form_id uuid not null references public.practice_forms(id) on delete restrict,
  attached_by_profile_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create unique index if not exists booking_forms_booking_form_idx
  on public.booking_forms (booking_id, form_id)
  where deleted_at is null;

create table if not exists public.patient_form_submissions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  form_id uuid not null references public.practice_forms(id) on delete restrict,
  form_version_id uuid not null references public.practice_form_versions(id) on delete restrict,
  form_version_number integer not null,
  booking_id uuid references public.bookings(id) on delete set null,
  submission_status text not null default 'not_started',
  captured_by text not null default 'patient',
  captured_by_profile_id uuid references public.profiles(id) on delete set null,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint patient_form_submissions_status_check
    check (submission_status in ('not_started', 'in_progress', 'completed')),
  constraint patient_form_submissions_captured_by_check
    check (captured_by in ('patient', 'staff'))
);

create index if not exists patient_form_submissions_patient_idx
  on public.patient_form_submissions (tenant_id, patient_id, form_id)
  where deleted_at is null;

create table if not exists public.patient_form_answers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  submission_id uuid not null references public.patient_form_submissions(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  question_id uuid references public.practice_form_questions(id) on delete set null,
  question_key text not null,
  question_type text not null,
  question_text text not null,
  help_text text,
  options_snapshot jsonb not null default '[]'::jsonb,
  profile_field_key text,
  answer_text text,
  answer_json jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint patient_form_answers_text_length_check check (answer_text is null or char_length(answer_text) <= 4000),
  constraint patient_form_answers_question_text_length_check check (char_length(question_text) <= 240)
);

create unique index if not exists patient_form_answers_submission_question_idx
  on public.patient_form_answers (submission_id, question_key)
  where deleted_at is null;

drop trigger if exists practice_forms_set_updated_at on public.practice_forms;
create trigger practice_forms_set_updated_at
before update on public.practice_forms
for each row execute function public.set_updated_at();

drop trigger if exists practice_form_versions_set_updated_at on public.practice_form_versions;
create trigger practice_form_versions_set_updated_at
before update on public.practice_form_versions
for each row execute function public.set_updated_at();

drop trigger if exists practice_form_questions_set_updated_at on public.practice_form_questions;
create trigger practice_form_questions_set_updated_at
before update on public.practice_form_questions
for each row execute function public.set_updated_at();

drop trigger if exists booking_forms_set_updated_at on public.booking_forms;
create trigger booking_forms_set_updated_at
before update on public.booking_forms
for each row execute function public.set_updated_at();

drop trigger if exists patient_form_submissions_set_updated_at on public.patient_form_submissions;
create trigger patient_form_submissions_set_updated_at
before update on public.patient_form_submissions
for each row execute function public.set_updated_at();

drop trigger if exists patient_form_answers_set_updated_at on public.patient_form_answers;
create trigger patient_form_answers_set_updated_at
before update on public.patient_form_answers
for each row execute function public.set_updated_at();

alter table public.practice_forms enable row level security;
alter table public.practice_form_versions enable row level security;
alter table public.practice_form_questions enable row level security;
alter table public.booking_forms enable row level security;
alter table public.patient_form_submissions enable row level security;
alter table public.patient_form_answers enable row level security;

create policy "tenant care users can read practice forms"
on public.practice_forms for select to authenticated
using (deleted_at is null and public.has_tenant_role(tenant_id, array['admin', 'receptionist', 'therapist', 'finance']));

create policy "tenant admins can manage practice forms"
on public.practice_forms for all to authenticated
using (deleted_at is null and public.has_tenant_role(tenant_id, array['admin']))
with check (public.has_tenant_role(tenant_id, array['admin']));

create policy "tenant care users can read practice form versions"
on public.practice_form_versions for select to authenticated
using (deleted_at is null and public.has_tenant_role(tenant_id, array['admin', 'receptionist', 'therapist', 'finance']));

create policy "tenant admins can manage practice form versions"
on public.practice_form_versions for all to authenticated
using (deleted_at is null and public.has_tenant_role(tenant_id, array['admin']))
with check (public.has_tenant_role(tenant_id, array['admin']));

create policy "tenant care users can read practice form questions"
on public.practice_form_questions for select to authenticated
using (deleted_at is null and public.has_tenant_role(tenant_id, array['admin', 'receptionist', 'therapist', 'finance']));

create policy "tenant admins can manage practice form questions"
on public.practice_form_questions for all to authenticated
using (deleted_at is null and public.has_tenant_role(tenant_id, array['admin']))
with check (public.has_tenant_role(tenant_id, array['admin']));

create policy "tenant care users can read booking forms"
on public.booking_forms for select to authenticated
using (deleted_at is null and public.has_tenant_role(tenant_id, array['admin', 'receptionist', 'therapist', 'finance']));

create policy "tenant booking users can manage booking forms"
on public.booking_forms for all to authenticated
using (deleted_at is null and public.has_tenant_role(tenant_id, array['admin', 'receptionist', 'therapist']))
with check (public.has_tenant_role(tenant_id, array['admin', 'receptionist', 'therapist']));

create policy "tenant care users can read form submissions"
on public.patient_form_submissions for select to authenticated
using (deleted_at is null and public.has_tenant_role(tenant_id, array['admin', 'receptionist', 'therapist', 'finance']));

create policy "tenant care users can write form submissions"
on public.patient_form_submissions for insert to authenticated
with check (public.has_tenant_role(tenant_id, array['admin', 'receptionist', 'therapist']));

create policy "tenant care users can update form submissions"
on public.patient_form_submissions for update to authenticated
using (deleted_at is null and public.has_tenant_role(tenant_id, array['admin', 'receptionist', 'therapist']))
with check (public.has_tenant_role(tenant_id, array['admin', 'receptionist', 'therapist']));

create policy "tenant care users can read form answers"
on public.patient_form_answers for select to authenticated
using (deleted_at is null and public.has_tenant_role(tenant_id, array['admin', 'receptionist', 'therapist', 'finance']));

create policy "tenant care users can write form answers"
on public.patient_form_answers for insert to authenticated
with check (public.has_tenant_role(tenant_id, array['admin', 'receptionist', 'therapist']));

create policy "tenant care users can update form answers"
on public.patient_form_answers for update to authenticated
using (deleted_at is null and public.has_tenant_role(tenant_id, array['admin', 'receptionist', 'therapist']))
with check (public.has_tenant_role(tenant_id, array['admin', 'receptionist', 'therapist']));

revoke all on public.practice_forms from anon, authenticated;
revoke all on public.practice_form_versions from anon, authenticated;
revoke all on public.practice_form_questions from anon, authenticated;
revoke all on public.booking_forms from anon, authenticated;
revoke all on public.patient_form_submissions from anon, authenticated;
revoke all on public.patient_form_answers from anon, authenticated;

grant select, insert, update on public.practice_forms to authenticated;
grant select, insert, update on public.practice_form_versions to authenticated;
grant select, insert, update on public.practice_form_questions to authenticated;
grant select, insert, update on public.booking_forms to authenticated;
grant select, insert, update on public.patient_form_submissions to authenticated;
grant select, insert, update on public.patient_form_answers to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Onboarding status helpers.
-- ---------------------------------------------------------------------------

create or replace function public.patient_onboarding_is_complete(target_patient_id uuid)
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select coalesce((
    select p.intake_completed_at is not null
      or exists (
        select 1 from public.patient_links pl
        where pl.patient_id = p.id
          and pl.tenant_id = p.tenant_id
          and pl.deleted_at is null
          and pl.intake_completed_at is not null
      )
    from public.patients p
    where p.id = target_patient_id and p.deleted_at is null
  ), false);
$$;

create or replace function public.derive_patient_onboarding_status(target_patient_id uuid)
returns text
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  patient_record public.patients%rowtype;
  link_started timestamptz;
  link_sent boolean;
begin
  select * into patient_record from public.patients where id = target_patient_id and deleted_at is null;
  if patient_record.id is null then
    return 'not_sent';
  end if;
  if public.patient_onboarding_is_complete(patient_record.id) then
    return 'completed';
  end if;

  select pl.intake_started_at into link_started
  from public.patient_links pl
  where pl.patient_id = patient_record.id
    and pl.tenant_id = patient_record.tenant_id
    and pl.deleted_at is null
    and pl.link_status in ('pending', 'active', 'suspended')
  order by pl.created_at desc
  limit 1;

  if patient_record.intake_started_at is not null or link_started is not null then
    return 'in_progress';
  end if;

  select exists (
    select 1 from public.patient_links pl
    where pl.patient_id = patient_record.id
      and pl.tenant_id = patient_record.tenant_id
      and pl.deleted_at is null
      and pl.link_status in ('pending', 'active', 'suspended')
  ) into link_sent;

  if patient_record.intake_sent_at is not null or link_sent then
    return 'sent';
  end if;
  return 'not_sent';
end;
$$;

create or replace function public.practice_has_onboarding_forms(target_tenant_id uuid)
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.practice_forms f
    where f.tenant_id = target_tenant_id
      and f.deleted_at is null
      and f.is_active = true
      and f.include_in_patient_link_onboarding = true
      and f.current_version_number > 0
  );
$$;

create or replace function public.patient_onboarding_forms_complete(target_patient_id uuid)
returns boolean
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  patient_record public.patients%rowtype;
begin
  select * into patient_record from public.patients where id = target_patient_id and deleted_at is null;
  if patient_record.id is null then
    return true;
  end if;
  if not public.practice_has_onboarding_forms(patient_record.tenant_id) then
    return true;
  end if;

  return not exists (
    select 1
    from public.practice_forms f
    where f.tenant_id = patient_record.tenant_id
      and f.deleted_at is null
      and f.is_active = true
      and f.include_in_patient_link_onboarding = true
      and f.current_version_number > 0
      and not exists (
        select 1 from public.patient_form_submissions s
        where s.patient_id = patient_record.id
          and s.form_id = f.id
          and s.deleted_at is null
          and s.submission_status = 'completed'
      )
  );
end;
$$;

create or replace function public.booking_forms_complete(target_booking_id uuid)
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select not exists (
    select 1
    from public.booking_forms bf
    join public.bookings b on b.id = bf.booking_id
    where bf.booking_id = target_booking_id
      and bf.deleted_at is null
      and not exists (
        select 1 from public.patient_form_submissions s
        where s.patient_id = b.patient_id
          and s.form_id = bf.form_id
          and s.deleted_at is null
          and s.submission_status = 'completed'
          and (s.booking_id = bf.booking_id or s.booking_id is null)
      )
  );
$$;

revoke all on function public.patient_onboarding_is_complete(uuid) from public, anon, authenticated;
revoke all on function public.derive_patient_onboarding_status(uuid) from public, anon, authenticated;
revoke all on function public.practice_has_onboarding_forms(uuid) from public, anon, authenticated;
revoke all on function public.patient_onboarding_forms_complete(uuid) from public, anon, authenticated;
revoke all on function public.booking_forms_complete(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Booking to-dos for onboarding and attached forms.
-- ---------------------------------------------------------------------------

create or replace function public.resolve_onboarding_todo_owner(target_tenant_id uuid, booking_creator_id uuid)
returns uuid
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  owner_id uuid;
begin
  if booking_creator_id is not null and exists (
    select 1 from public.tenant_users tu
    where tu.tenant_id = target_tenant_id
      and tu.profile_id = booking_creator_id
      and tu.is_active = true
      and tu.deleted_at is null
  ) then
    return booking_creator_id;
  end if;

  select tu.profile_id into owner_id
  from public.tenant_users tu
  where tu.tenant_id = target_tenant_id
    and tu.role = 'receptionist'
    and tu.is_active = true
    and tu.deleted_at is null
  order by tu.created_at asc
  limit 1;
  if owner_id is not null then
    return owner_id;
  end if;

  select tu.profile_id into owner_id
  from public.tenant_users tu
  where tu.tenant_id = target_tenant_id
    and tu.role = 'admin'
    and tu.is_active = true
    and tu.deleted_at is null
  order by tu.created_at asc
  limit 1;
  return owner_id;
end;
$$;

create or replace function public.complete_patient_onboarding_todos(target_patient_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform set_config('allidesk.allow_system_todo', 'on', true);
  update public.user_todos
  set completed_at = coalesce(completed_at, now()), updated_at = now()
  where patient_id = target_patient_id
    and source_kind = 'patient_onboarding'
    and deleted_at is null
    and completed_at is null;
end;
$$;

create or replace function public.complete_booking_form_todos(target_booking_id uuid, target_form_name text default null)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform set_config('allidesk.allow_system_todo', 'on', true);
  update public.user_todos
  set completed_at = coalesce(completed_at, now()), updated_at = now()
  where booking_id = target_booking_id
    and source_kind = 'booking_form'
    and deleted_at is null
    and completed_at is null
    and (target_form_name is null or title like '%' || target_form_name || '%');
end;
$$;

create or replace function public.enqueue_patient_onboarding_todo()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  patient_record public.patients%rowtype;
  owner_id uuid;
  due_key date;
  patient_name text;
  todo_title text;
begin
  if NEW.deleted_at is not null or NEW.booking_status in ('cancelled', 'no_show', 'rescheduled') then
    return NEW;
  end if;
  if public.patient_onboarding_is_complete(NEW.patient_id) then
    return NEW;
  end if;
  if exists (
    select 1 from public.user_todos t
    where t.tenant_id = NEW.tenant_id
      and t.patient_id = NEW.patient_id
      and t.source_kind = 'patient_onboarding'
      and t.deleted_at is null
      and t.completed_at is null
  ) then
    return NEW;
  end if;

  select * into patient_record
  from public.patients
  where id = NEW.patient_id and tenant_id = NEW.tenant_id and deleted_at is null;
  if patient_record.id is null then
    return NEW;
  end if;

  owner_id := public.resolve_onboarding_todo_owner(NEW.tenant_id, NEW.created_by_profile_id);
  if owner_id is null then
    return NEW;
  end if;

  due_key := coalesce((NEW.start_at at time zone coalesce(NEW.timezone, 'Africa/Johannesburg'))::date, current_date);
  patient_name := btrim(concat_ws(' ', coalesce(nullif(patient_record.preferred_name, ''), patient_record.first_name), patient_record.last_name));
  todo_title := left('Send onboarding link to ' || patient_name || ' before ' || to_char(due_key, 'DD Mon YYYY'), 240);

  perform set_config('allidesk.allow_system_todo', 'on', true);
  insert into public.user_todos (tenant_id, user_id, title, due_date, patient_id, booking_id, source_kind)
  values (NEW.tenant_id, owner_id, todo_title, due_key, NEW.patient_id, NEW.id, 'patient_onboarding');
  return NEW;
end;
$$;

create or replace function public.enqueue_booking_form_todo()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  booking_record public.bookings%rowtype;
  form_record public.practice_forms%rowtype;
  patient_record public.patients%rowtype;
  owner_id uuid;
  due_key date;
  patient_name text;
  todo_title text;
begin
  if NEW.deleted_at is not null then
    return NEW;
  end if;

  select * into booking_record from public.bookings where id = NEW.booking_id and deleted_at is null;
  select * into form_record from public.practice_forms where id = NEW.form_id and deleted_at is null;
  if booking_record.id is null or form_record.id is null then
    return NEW;
  end if;
  if booking_record.booking_status in ('cancelled', 'no_show', 'rescheduled') then
    return NEW;
  end if;
  if exists (
    select 1 from public.patient_form_submissions s
    where s.patient_id = booking_record.patient_id
      and s.form_id = form_record.id
      and s.deleted_at is null
      and s.submission_status = 'completed'
  ) then
    return NEW;
  end if;

  select * into patient_record from public.patients where id = booking_record.patient_id and deleted_at is null;
  owner_id := public.resolve_onboarding_todo_owner(booking_record.tenant_id, booking_record.created_by_profile_id);
  if owner_id is null or patient_record.id is null then
    return NEW;
  end if;

  due_key := coalesce((booking_record.start_at at time zone coalesce(booking_record.timezone, 'Africa/Johannesburg'))::date, current_date);
  patient_name := btrim(concat_ws(' ', coalesce(nullif(patient_record.preferred_name, ''), patient_record.first_name), patient_record.last_name));
  todo_title := left('Complete ' || form_record.name || ' for ' || patient_name || ' before ' || to_char(due_key, 'DD Mon YYYY'), 240);

  if exists (
    select 1 from public.user_todos t
    where t.tenant_id = booking_record.tenant_id
      and t.booking_id = booking_record.id
      and t.source_kind = 'booking_form'
      and t.title = todo_title
      and t.deleted_at is null
      and t.completed_at is null
  ) then
    return NEW;
  end if;

  perform set_config('allidesk.allow_system_todo', 'on', true);
  insert into public.user_todos (tenant_id, user_id, title, due_date, patient_id, booking_id, source_kind)
  values (booking_record.tenant_id, owner_id, todo_title, due_key, booking_record.patient_id, booking_record.id, 'booking_form');
  return NEW;
end;
$$;

drop trigger if exists bookings_enqueue_patient_onboarding_todo on public.bookings;
create trigger bookings_enqueue_patient_onboarding_todo
after insert on public.bookings
for each row execute function public.enqueue_patient_onboarding_todo();

drop trigger if exists booking_forms_enqueue_todo on public.booking_forms;
create trigger booking_forms_enqueue_todo
after insert on public.booking_forms
for each row execute function public.enqueue_booking_form_todo();

create or replace function public.complete_onboarding_todos_when_intake_done()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if NEW.intake_completed_at is not null and (TG_OP = 'INSERT' or OLD.intake_completed_at is null) then
    perform public.complete_patient_onboarding_todos(NEW.id);
  end if;
  return NEW;
end;
$$;

create or replace function public.complete_onboarding_todos_when_link_intake_done()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if NEW.intake_completed_at is not null and (TG_OP = 'INSERT' or OLD.intake_completed_at is null) then
    perform public.complete_patient_onboarding_todos(NEW.patient_id);
  end if;
  return NEW;
end;
$$;

create or replace function public.complete_form_todos_when_submission_done()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  form_name text;
begin
  if NEW.submission_status = 'completed' and (TG_OP = 'INSERT' or OLD.submission_status is distinct from 'completed') then
    select name into form_name from public.practice_forms where id = NEW.form_id;
    if NEW.booking_id is not null then
      perform public.complete_booking_form_todos(NEW.booking_id, form_name);
    else
      perform set_config('allidesk.allow_system_todo', 'on', true);
      update public.user_todos
      set completed_at = coalesce(completed_at, now()), updated_at = now()
      where patient_id = NEW.patient_id
        and source_kind = 'booking_form'
        and deleted_at is null
        and completed_at is null
        and title like '%' || coalesce(form_name, '') || '%';
    end if;
  end if;
  return NEW;
end;
$$;

drop trigger if exists patients_complete_onboarding_todos on public.patients;
create trigger patients_complete_onboarding_todos
after insert or update of intake_completed_at on public.patients
for each row execute function public.complete_onboarding_todos_when_intake_done();

drop trigger if exists patient_links_complete_onboarding_todos on public.patient_links;
create trigger patient_links_complete_onboarding_todos
after insert or update of intake_completed_at on public.patient_links
for each row execute function public.complete_onboarding_todos_when_link_intake_done();

drop trigger if exists patient_form_submissions_complete_todos on public.patient_form_submissions;
create trigger patient_form_submissions_complete_todos
after insert or update of submission_status on public.patient_form_submissions
for each row execute function public.complete_form_todos_when_submission_done();

revoke all on function public.resolve_onboarding_todo_owner(uuid, uuid) from public, anon, authenticated;
revoke all on function public.complete_patient_onboarding_todos(uuid) from public, anon, authenticated;
revoke all on function public.complete_booking_form_todos(uuid, text) from public, anon, authenticated;
revoke all on function public.enqueue_patient_onboarding_todo() from public, anon, authenticated, service_role;
revoke all on function public.enqueue_booking_form_todo() from public, anon, authenticated, service_role;
revoke all on function public.complete_onboarding_todos_when_intake_done() from public, anon, authenticated, service_role;
revoke all on function public.complete_onboarding_todos_when_link_intake_done() from public, anon, authenticated, service_role;
revoke all on function public.complete_form_todos_when_submission_done() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. Staff RPCs.
-- ---------------------------------------------------------------------------

create or replace function public.patient_profile_field_value(target_patient_id uuid, field_key text)
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  patient_record public.patients%rowtype;
  address_record public.patient_addresses%rowtype;
  medical_record public.patient_medical_information%rowtype;
  party_record public.responsible_parties%rowtype;
begin
  select * into patient_record from public.patients where id = target_patient_id and deleted_at is null;
  if patient_record.id is null then
    return null;
  end if;

  select * into address_record
  from public.patient_addresses
  where patient_id = patient_record.id and tenant_id = patient_record.tenant_id
    and address_owner_type = 'patient' and deleted_at is null
  order by is_primary desc, created_at asc limit 1;

  select * into medical_record
  from public.patient_medical_information
  where patient_id = patient_record.id and tenant_id = patient_record.tenant_id and deleted_at is null
  limit 1;

  select * into party_record
  from public.responsible_parties
  where patient_id = patient_record.id and tenant_id = patient_record.tenant_id and deleted_at is null
  order by is_primary desc, created_at asc limit 1;

  return case field_key
    when 'first_name' then patient_record.first_name
    when 'last_name' then patient_record.last_name
    when 'preferred_name' then patient_record.preferred_name
    when 'title' then patient_record.title
    when 'date_of_birth' then patient_record.date_of_birth::text
    when 'id_number' then patient_record.id_number
    when 'email' then patient_record.email
    when 'phone' then patient_record.phone
    when 'gender' then patient_record.gender
    when 'language' then patient_record.language
    when 'address_line_1' then address_record.address_line_1
    when 'address_line_2' then address_record.address_line_2
    when 'suburb' then address_record.suburb
    when 'city' then address_record.city
    when 'province' then address_record.province
    when 'postal_code' then address_record.postal_code
    when 'has_medical_aid' then case when medical_record.has_medical_aid then 'Yes' else 'No' end
    when 'medical_aid_name' then medical_record.medical_aid_name
    when 'medical_aid_number' then medical_record.medical_aid_number
    when 'medical_aid_plan' then medical_record.medical_aid_plan
    when 'medical_aid_dependant_code' then medical_record.medical_aid_dependant_code
    when 'main_member_name' then medical_record.main_member_name
    when 'guardian_full_name' then party_record.full_name
    when 'guardian_relationship' then party_record.relationship_to_patient
    when 'guardian_email' then party_record.email
    when 'guardian_phone' then party_record.phone
    else null
  end;
end;
$$;

create or replace function public.get_patient_onboarding_status(target_patient_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  patient_record public.patients%rowtype;
  link_record public.patient_links%rowtype;
begin
  select * into patient_record from public.patients where id = target_patient_id and deleted_at is null;
  if patient_record.id is null then
    raise exception 'Patient not found';
  end if;
  if not public.has_tenant_role(patient_record.tenant_id, array['admin', 'receptionist', 'therapist', 'finance']) then
    raise exception 'Not allowed to view onboarding for this patient';
  end if;

  select pl.* into link_record
  from public.patient_links pl
  where pl.patient_id = patient_record.id
    and pl.tenant_id = patient_record.tenant_id
    and pl.deleted_at is null
    and pl.link_status in ('pending', 'active', 'suspended')
  order by pl.created_at desc
  limit 1;

  return jsonb_build_object(
    'patient_id', patient_record.id,
    'status', public.derive_patient_onboarding_status(patient_record.id),
    'intake_sent_at', patient_record.intake_sent_at,
    'intake_started_at', coalesce(patient_record.intake_started_at, link_record.intake_started_at),
    'intake_completed_at', coalesce(patient_record.intake_completed_at, link_record.intake_completed_at),
    'public_identifier', link_record.public_identifier,
    'patient_link_id', link_record.id,
    'onboarding_forms_complete', public.patient_onboarding_forms_complete(patient_record.id)
  );
end;
$$;

create or replace function public.send_patient_onboarding_link(target_patient_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  patient_record public.patients%rowtype;
  link_row record;
  booking_record public.bookings%rowtype;
  event_key text;
begin
  select * into patient_record from public.patients where id = target_patient_id and deleted_at is null;
  if patient_record.id is null then
    raise exception 'Patient not found';
  end if;
  if not public.has_tenant_role(patient_record.tenant_id, array['admin', 'receptionist', 'therapist']) then
    raise exception 'Not allowed to send the Patient Link for this patient';
  end if;

  select * into link_row from public.create_or_get_patient_link(target_patient_id);

  update public.patients
  set intake_sent_at = coalesce(intake_sent_at, now()),
      patient_status = case when patient_status = 'prospective' then 'intake_sent' else patient_status end,
      updated_at = now()
  where id = patient_record.id and intake_completed_at is null;

  select b.* into booking_record
  from public.bookings b
  where b.patient_id = patient_record.id
    and b.tenant_id = patient_record.tenant_id
    and b.deleted_at is null
    and b.booking_status in ('scheduled', 'confirmed')
    and b.start_at is not null
  order by b.start_at asc
  limit 1;

  if booking_record.id is not null then
    event_key := 'email-v1:booking_confirmed:' || booking_record.id::text || ':onboarding-resend:' || floor(extract(epoch from now()))::bigint::text;
    perform public.enqueue_workflow_event(
      booking_record.tenant_id, 'booking_confirmed', 'booking', 'bookings', null, booking_record.id, event_key,
      jsonb_build_object('notification', 'email-v1', 'email_kind', 'booking_confirmed', 'source', 'send_patient_onboarding_link'),
      booking_record.patient_id, null, booking_record.id
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'emailed', booking_record.id is not null,
    'public_identifier', link_row.public_identifier,
    'patient_link_id', link_row.patient_link_id,
    'status', public.derive_patient_onboarding_status(patient_record.id)
  );
end;
$$;

create or replace function public.list_practice_forms(target_tenant_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_tenant_role(target_tenant_id, array['admin', 'receptionist', 'therapist', 'finance']) then
    raise exception 'Not allowed to view practice forms';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', f.id,
      'name', f.name,
      'description', f.description,
      'purpose', f.purpose,
      'is_active', f.is_active,
      'include_in_patient_link_onboarding', f.include_in_patient_link_onboarding,
      'current_version_number', f.current_version_number,
      'updated_at', f.updated_at
    ) order by f.name)
    from public.practice_forms f
    where f.tenant_id = target_tenant_id and f.deleted_at is null
  ), '[]'::jsonb);
end;
$$;

create or replace function public.get_practice_form(target_form_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  form_record public.practice_forms%rowtype;
  version_record public.practice_form_versions%rowtype;
  questions jsonb;
begin
  select * into form_record from public.practice_forms where id = target_form_id and deleted_at is null;
  if form_record.id is null then
    raise exception 'Form not found';
  end if;
  if not public.has_tenant_role(form_record.tenant_id, array['admin', 'receptionist', 'therapist', 'finance']) then
    raise exception 'Not allowed to view this form';
  end if;

  select * into version_record
  from public.practice_form_versions
  where form_id = form_record.id and deleted_at is null
  order by version_number desc
  limit 1;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', q.id,
    'question_key', q.question_key,
    'question_type', q.question_type,
    'question_text', q.question_text,
    'help_text', q.help_text,
    'is_required', q.is_required,
    'is_active', q.is_active,
    'display_order', q.display_order,
    'options', q.options,
    'profile_field_key', q.profile_field_key
  ) order by q.display_order, q.created_at), '[]'::jsonb)
  into questions
  from public.practice_form_questions q
  where q.form_version_id = version_record.id and q.deleted_at is null;

  return jsonb_build_object(
    'ok', true,
    'form', jsonb_build_object(
      'id', form_record.id,
      'name', form_record.name,
      'description', form_record.description,
      'purpose', form_record.purpose,
      'is_active', form_record.is_active,
      'include_in_patient_link_onboarding', form_record.include_in_patient_link_onboarding,
      'current_version_number', form_record.current_version_number
    ),
    'questions', questions
  );
end;
$$;

create or replace function public.save_practice_form(
  target_tenant_id uuid,
  form_input jsonb,
  questions_input jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  form_id uuid;
  form_record public.practice_forms%rowtype;
  next_version integer;
  version_id uuid;
  question jsonb;
  question_index integer := 0;
  question_type text;
  question_text text;
  help_text text;
  question_key text;
  options jsonb;
  profile_field_key text;
begin
  if not public.has_tenant_role(target_tenant_id, array['admin']) then
    raise exception 'Only practice admins can change forms';
  end if;
  if form_input is null or jsonb_typeof(form_input) <> 'object' then
    raise exception 'Form details are required';
  end if;
  if questions_input is null or jsonb_typeof(questions_input) <> 'array' then
    raise exception 'Form questions must be a list';
  end if;
  if jsonb_array_length(questions_input) > 40 then
    raise exception 'A form can keep up to 40 questions';
  end if;
  if btrim(coalesce(form_input ->> 'name', '')) = '' then
    raise exception 'Form name is required';
  end if;

  form_id := nullif(form_input ->> 'id', '')::uuid;
  if form_id is null then
    insert into public.practice_forms (
      tenant_id, name, description, purpose, is_active, include_in_patient_link_onboarding,
      created_by_profile_id, updated_by_profile_id
    )
    values (
      target_tenant_id,
      left(btrim(form_input ->> 'name'), 120),
      nullif(left(btrim(coalesce(form_input ->> 'description', '')), 500), ''),
      case when coalesce(form_input ->> 'purpose', 'other') in ('onboarding', 'intake', 'assessment', 'other')
        then form_input ->> 'purpose' else 'other' end,
      coalesce((form_input ->> 'is_active')::boolean, true),
      coalesce((form_input ->> 'include_in_patient_link_onboarding')::boolean, false),
      auth.uid(), auth.uid()
    )
    returning * into form_record;
  else
    update public.practice_forms
    set name = left(btrim(form_input ->> 'name'), 120),
        description = nullif(left(btrim(coalesce(form_input ->> 'description', '')), 500), ''),
        purpose = case when coalesce(form_input ->> 'purpose', purpose) in ('onboarding', 'intake', 'assessment', 'other')
          then coalesce(form_input ->> 'purpose', purpose) else purpose end,
        is_active = coalesce((form_input ->> 'is_active')::boolean, is_active),
        include_in_patient_link_onboarding = coalesce((form_input ->> 'include_in_patient_link_onboarding')::boolean, include_in_patient_link_onboarding),
        updated_by_profile_id = auth.uid(),
        updated_at = now()
    where id = form_id and tenant_id = target_tenant_id and deleted_at is null
    returning * into form_record;
    if form_record.id is null then
      raise exception 'Form not found';
    end if;
  end if;

  next_version := form_record.current_version_number + 1;
  insert into public.practice_form_versions (tenant_id, form_id, version_number, published_by_profile_id)
  values (target_tenant_id, form_record.id, next_version, auth.uid())
  returning id into version_id;

  for question in select value from jsonb_array_elements(questions_input)
  loop
    question_index := question_index + 1;
    question_type := coalesce(question ->> 'question_type', '');
    question_text := btrim(coalesce(question ->> 'question_text', ''));
    help_text := nullif(btrim(coalesce(question ->> 'help_text', '')), '');
    question_key := coalesce(nullif(btrim(coalesce(question ->> 'question_key', '')), ''), 'q' || question_index::text);
    options := coalesce(question -> 'options', '[]'::jsonb);
    profile_field_key := nullif(btrim(coalesce(question ->> 'profile_field_key', '')), '');

    if question_text = '' or char_length(question_text) > 240 then
      raise exception 'Each question needs text of up to 240 characters';
    end if;
    if question_type not in ('short_text', 'long_text', 'single_choice', 'multiple_choice', 'yes_no', 'date', 'number', 'profile_field') then
      raise exception 'Unsupported question type';
    end if;
    if question_type = 'profile_field' and profile_field_key is null then
      raise exception 'Profile field questions need a patient profile field';
    end if;
    if jsonb_typeof(options) <> 'array' or jsonb_array_length(options) > 20 then
      raise exception 'Question options must be a list of up to 20 choices';
    end if;
    if question_type in ('single_choice', 'multiple_choice') and jsonb_array_length(options) < 2 then
      raise exception 'Choice questions need at least two options';
    end if;

    insert into public.practice_form_questions (
      tenant_id, form_id, form_version_id, question_key, question_type, question_text, help_text,
      is_required, is_active, display_order, options, profile_field_key
    )
    values (
      target_tenant_id, form_record.id, version_id, left(question_key, 80), question_type, question_text, help_text,
      coalesce((question ->> 'is_required')::boolean, false),
      coalesce((question ->> 'is_active')::boolean, true),
      coalesce((question ->> 'display_order')::integer, question_index),
      options, profile_field_key
    );
  end loop;

  update public.practice_forms
  set current_version_number = next_version, updated_at = now()
  where id = form_record.id;

  return public.get_practice_form(form_record.id);
end;
$$;

create or replace function public.set_booking_forms(target_booking_id uuid, form_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  booking_record public.bookings%rowtype;
  form_id uuid;
begin
  select * into booking_record from public.bookings where id = target_booking_id and deleted_at is null;
  if booking_record.id is null then
    raise exception 'Booking not found';
  end if;
  if not public.has_tenant_role(booking_record.tenant_id, array['admin', 'receptionist', 'therapist']) then
    raise exception 'Not allowed to attach forms to this booking';
  end if;

  update public.booking_forms
  set deleted_at = now(), updated_at = now()
  where booking_id = booking_record.id
    and deleted_at is null
    and (form_ids is null or form_id <> all(form_ids));

  if form_ids is not null then
    foreach form_id in array form_ids
    loop
      if exists (
        select 1 from public.practice_forms f
        where f.id = form_id and f.tenant_id = booking_record.tenant_id and f.deleted_at is null and f.is_active = true
      ) and not exists (
        select 1 from public.booking_forms bf
        where bf.booking_id = booking_record.id and bf.form_id = form_id and bf.deleted_at is null
      ) then
        insert into public.booking_forms (tenant_id, booking_id, form_id, attached_by_profile_id)
        values (booking_record.tenant_id, booking_record.id, form_id, auth.uid());
      end if;
    end loop;
  end if;

  return public.get_booking_forms(target_booking_id);
end;
$$;

create or replace function public.get_booking_forms(target_booking_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  booking_record public.bookings%rowtype;
begin
  select * into booking_record from public.bookings where id = target_booking_id and deleted_at is null;
  if booking_record.id is null then
    raise exception 'Booking not found';
  end if;
  if not public.has_tenant_role(booking_record.tenant_id, array['admin', 'receptionist', 'therapist', 'finance']) then
    raise exception 'Not allowed to view booking forms';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'form_id', f.id,
      'name', f.name,
      'purpose', f.purpose,
      'status', coalesce((
        select s.submission_status
        from public.patient_form_submissions s
        where s.patient_id = booking_record.patient_id
          and s.form_id = f.id
          and s.deleted_at is null
        order by s.updated_at desc
        limit 1
      ), 'not_started'),
      'submission_id', (
        select s.id
        from public.patient_form_submissions s
        where s.patient_id = booking_record.patient_id
          and s.form_id = f.id
          and s.deleted_at is null
        order by s.updated_at desc
        limit 1
      )
    ) order by f.name)
    from public.booking_forms bf
    join public.practice_forms f on f.id = bf.form_id
    where bf.booking_id = booking_record.id and bf.deleted_at is null and f.deleted_at is null
  ), '[]'::jsonb);
end;
$$;

create or replace function public.get_patient_form_submissions(target_patient_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  patient_record public.patients%rowtype;
begin
  select * into patient_record from public.patients where id = target_patient_id and deleted_at is null;
  if patient_record.id is null then
    raise exception 'Patient not found';
  end if;
  if not public.has_tenant_role(patient_record.tenant_id, array['admin', 'receptionist', 'therapist', 'finance']) then
    raise exception 'Not allowed to view form answers';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', s.id,
      'form_id', s.form_id,
      'form_name', f.name,
      'purpose', f.purpose,
      'form_version_number', s.form_version_number,
      'booking_id', s.booking_id,
      'status', s.submission_status,
      'captured_by', s.captured_by,
      'captured_by_profile_id', s.captured_by_profile_id,
      'captured_by_name', nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''),
      'started_at', s.started_at,
      'completed_at', s.completed_at,
      'updated_at', s.updated_at,
      'answers', coalesce((
        select jsonb_agg(jsonb_build_object(
          'question_key', a.question_key,
          'question_type', a.question_type,
          'question_text', a.question_text,
          'help_text', a.help_text,
          'profile_field_key', a.profile_field_key,
          'answer_text', a.answer_text,
          'answer_json', a.answer_json
        ) order by a.created_at)
        from public.patient_form_answers a
        where a.submission_id = s.id and a.deleted_at is null
      ), '[]'::jsonb)
    ) order by coalesce(s.completed_at, s.updated_at) desc)
    from public.patient_form_submissions s
    join public.practice_forms f on f.id = s.form_id
    left join public.profiles p on p.id = s.captured_by_profile_id
    where s.patient_id = patient_record.id and s.deleted_at is null
  ), '[]'::jsonb);
end;
$$;

create or replace function public.get_staff_form_fill(target_patient_id uuid, target_form_id uuid, target_booking_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  patient_record public.patients%rowtype;
  form_payload jsonb;
  questions jsonb;
  question jsonb;
  filled jsonb := '[]'::jsonb;
begin
  select * into patient_record from public.patients where id = target_patient_id and deleted_at is null;
  if patient_record.id is null then
    raise exception 'Patient not found';
  end if;
  if not public.has_tenant_role(patient_record.tenant_id, array['admin', 'receptionist', 'therapist']) then
    raise exception 'Not allowed to fill this form';
  end if;

  form_payload := public.get_practice_form(target_form_id);
  questions := coalesce(form_payload -> 'questions', '[]'::jsonb);
  for question in select value from jsonb_array_elements(questions)
  loop
    if coalesce(question ->> 'question_type', '') = 'profile_field' then
      filled := filled || jsonb_build_array(question || jsonb_build_object(
        'profile_value', public.patient_profile_field_value(patient_record.id, question ->> 'profile_field_key')
      ));
    else
      filled := filled || jsonb_build_array(question);
    end if;
  end loop;

  return jsonb_build_object(
    'ok', true,
    'form', form_payload -> 'form',
    'questions', filled,
    'booking_id', target_booking_id,
    'submission', (
      select jsonb_build_object('id', s.id, 'status', s.submission_status)
      from public.patient_form_submissions s
      where s.patient_id = patient_record.id and s.form_id = target_form_id and s.deleted_at is null
      order by s.updated_at desc limit 1
    )
  );
end;
$$;

create or replace function public.save_patient_form_as_staff(
  target_patient_id uuid,
  target_form_id uuid,
  answers_input jsonb,
  target_booking_id uuid default null,
  complete_input boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  patient_record public.patients%rowtype;
  form_record public.practice_forms%rowtype;
  version_record public.practice_form_versions%rowtype;
  submission_id uuid;
  answer jsonb;
  question_record public.practice_form_questions%rowtype;
  answer_text text;
  answer_json jsonb;
begin
  select * into patient_record from public.patients where id = target_patient_id and deleted_at is null;
  select * into form_record from public.practice_forms where id = target_form_id and deleted_at is null;
  if patient_record.id is null or form_record.id is null or form_record.tenant_id <> patient_record.tenant_id then
    raise exception 'Form or patient not found';
  end if;
  if not public.has_tenant_role(patient_record.tenant_id, array['admin', 'receptionist', 'therapist']) then
    raise exception 'Not allowed to capture form answers';
  end if;

  select * into version_record
  from public.practice_form_versions
  where form_id = form_record.id and deleted_at is null
  order by version_number desc limit 1;
  if version_record.id is null then
    raise exception 'This form has no published questions yet';
  end if;

  select s.id into submission_id
  from public.patient_form_submissions s
  where s.patient_id = patient_record.id
    and s.form_id = form_record.id
    and s.deleted_at is null
    and s.submission_status <> 'completed'
  order by s.updated_at desc limit 1;

  if submission_id is null then
    insert into public.patient_form_submissions (
      tenant_id, patient_id, form_id, form_version_id, form_version_number, booking_id,
      submission_status, captured_by, captured_by_profile_id, started_at
    )
    values (
      patient_record.tenant_id, patient_record.id, form_record.id, version_record.id, version_record.version_number,
      target_booking_id, 'in_progress', 'staff', auth.uid(), now()
    )
    returning id into submission_id;
  else
    update public.patient_form_submissions
    set submission_status = 'in_progress',
        captured_by = 'staff',
        captured_by_profile_id = auth.uid(),
        booking_id = coalesce(target_booking_id, booking_id),
        started_at = coalesce(started_at, now()),
        updated_at = now()
    where id = submission_id;
  end if;

  for answer in select value from jsonb_array_elements(coalesce(answers_input, '[]'::jsonb))
  loop
    select * into question_record
    from public.practice_form_questions
    where form_version_id = version_record.id
      and question_key = coalesce(answer ->> 'question_key', '')
      and deleted_at is null
    limit 1;
    if question_record.id is null then
      continue;
    end if;

    answer_text := nullif(btrim(coalesce(answer ->> 'answer_text', '')), '');
    answer_json := answer -> 'answer_json';
    if question_record.question_type = 'profile_field' then
      answer_text := public.patient_profile_field_value(patient_record.id, question_record.profile_field_key);
    end if;

    insert into public.patient_form_answers (
      tenant_id, submission_id, patient_id, question_id, question_key, question_type, question_text,
      help_text, options_snapshot, profile_field_key, answer_text, answer_json
    )
    values (
      patient_record.tenant_id, submission_id, patient_record.id, question_record.id, question_record.question_key,
      question_record.question_type, question_record.question_text, question_record.help_text, question_record.options,
      question_record.profile_field_key, answer_text, answer_json
    )
    on conflict (submission_id, question_key) where deleted_at is null
    do update set
      answer_text = excluded.answer_text,
      answer_json = excluded.answer_json,
      question_text = excluded.question_text,
      updated_at = now();
  end loop;

  -- Snapshot profile-field questions even if the client omitted them.
  insert into public.patient_form_answers (
    tenant_id, submission_id, patient_id, question_id, question_key, question_type, question_text,
    help_text, options_snapshot, profile_field_key, answer_text
  )
  select
    patient_record.tenant_id, submission_id, patient_record.id, q.id, q.question_key, q.question_type, q.question_text,
    q.help_text, q.options, q.profile_field_key, public.patient_profile_field_value(patient_record.id, q.profile_field_key)
  from public.practice_form_questions q
  where q.form_version_id = version_record.id
    and q.deleted_at is null
    and q.is_active = true
    and q.question_type = 'profile_field'
  on conflict (submission_id, question_key) where deleted_at is null
  do update set answer_text = excluded.answer_text, updated_at = now();

  if complete_input then
    if exists (
      select 1 from public.practice_form_questions q
      where q.form_version_id = version_record.id
        and q.deleted_at is null and q.is_active = true and q.is_required = true
        and q.question_type <> 'profile_field'
        and not exists (
          select 1 from public.patient_form_answers a
          where a.submission_id = submission_id and a.question_key = q.question_key and a.deleted_at is null
            and (nullif(btrim(coalesce(a.answer_text, '')), '') is not null or a.answer_json is not null)
        )
    ) then
      raise exception 'Please complete the required questions';
    end if;

    update public.patient_form_submissions
    set submission_status = 'completed', completed_at = now(), updated_at = now()
    where id = submission_id;
  end if;

  return public.get_patient_form_submissions(target_patient_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Patient Link form RPCs. Session-scoped. Verification edge function unchanged.
-- ---------------------------------------------------------------------------

create or replace function public.get_patient_link_forms(target_public_identifier text, session_token_input text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  session_row record;
  forms jsonb := '[]'::jsonb;
  form_record public.practice_forms%rowtype;
  version_record public.practice_form_versions%rowtype;
  questions jsonb;
  question jsonb;
  filled jsonb;
begin
  select * into session_row from public.patient_link_session_grant(target_public_identifier, session_token_input);
  if session_row.patient_link_id is null then
    return jsonb_build_object('ok', false, 'access_state', 'expired_session');
  end if;

  for form_record in
    select f.*
    from public.practice_forms f
    where f.tenant_id = session_row.tenant_id
      and f.deleted_at is null
      and f.is_active = true
      and f.current_version_number > 0
      and (
        f.include_in_patient_link_onboarding = true
        or exists (
          select 1
          from public.booking_forms bf
          join public.bookings b on b.id = bf.booking_id
          where bf.form_id = f.id
            and bf.deleted_at is null
            and b.patient_id = session_row.patient_id
            and b.deleted_at is null
            and b.booking_status in ('scheduled', 'confirmed', 'checked_in', 'in_progress')
        )
      )
      and not exists (
        select 1 from public.patient_form_submissions s
        where s.patient_id = session_row.patient_id
          and s.form_id = f.id
          and s.deleted_at is null
          and s.submission_status = 'completed'
      )
    order by f.include_in_patient_link_onboarding desc, f.name
  loop
    select * into version_record
    from public.practice_form_versions
    where form_id = form_record.id and deleted_at is null
    order by version_number desc limit 1;

    filled := '[]'::jsonb;
    for question in
      select jsonb_build_object(
        'question_key', q.question_key,
        'question_type', q.question_type,
        'question_text', q.question_text,
        'help_text', q.help_text,
        'is_required', q.is_required,
        'display_order', q.display_order,
        'options', q.options,
        'profile_field_key', q.profile_field_key
      )
      from public.practice_form_questions q
      where q.form_version_id = version_record.id and q.deleted_at is null and q.is_active = true
      order by q.display_order, q.created_at
    loop
      if coalesce(question ->> 'question_type', '') = 'profile_field' then
        filled := filled || jsonb_build_array(question || jsonb_build_object(
          'profile_value', public.patient_profile_field_value(session_row.patient_id, question ->> 'profile_field_key')
        ));
      else
        filled := filled || jsonb_build_array(question);
      end if;
    end loop;

    forms := forms || jsonb_build_array(jsonb_build_object(
      'form_id', form_record.id,
      'name', form_record.name,
      'description', form_record.description,
      'purpose', form_record.purpose,
      'include_in_patient_link_onboarding', form_record.include_in_patient_link_onboarding,
      'questions', filled
    ));
  end loop;

  return jsonb_build_object('ok', true, 'forms', forms);
end;
$$;

create or replace function public.submit_patient_link_form(
  target_public_identifier text,
  session_token_input text,
  target_form_id uuid,
  answers_input jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  session_row record;
  form_record public.practice_forms%rowtype;
  version_record public.practice_form_versions%rowtype;
  submission_id uuid;
  answer jsonb;
  question_record public.practice_form_questions%rowtype;
  answer_text text;
  answer_json jsonb;
begin
  select * into session_row from public.patient_link_session_grant(target_public_identifier, session_token_input);
  if session_row.patient_link_id is null then
    return jsonb_build_object('ok', false, 'access_state', 'expired_session');
  end if;

  select * into form_record
  from public.practice_forms
  where id = target_form_id and tenant_id = session_row.tenant_id and deleted_at is null and is_active = true;
  if form_record.id is null then
    return jsonb_build_object('ok', false, 'error', 'form_unavailable');
  end if;

  select * into version_record
  from public.practice_form_versions
  where form_id = form_record.id and deleted_at is null
  order by version_number desc limit 1;

  insert into public.patient_form_submissions (
    tenant_id, patient_id, form_id, form_version_id, form_version_number,
    submission_status, captured_by, started_at
  )
  values (
    session_row.tenant_id, session_row.patient_id, form_record.id, version_record.id, version_record.version_number,
    'in_progress', 'patient', now()
  )
  returning id into submission_id;

  for answer in select value from jsonb_array_elements(coalesce(answers_input, '[]'::jsonb))
  loop
    select * into question_record
    from public.practice_form_questions
    where form_version_id = version_record.id
      and question_key = coalesce(answer ->> 'question_key', '')
      and deleted_at is null and is_active = true
    limit 1;
    if question_record.id is null then
      continue;
    end if;
    answer_text := nullif(btrim(coalesce(answer ->> 'answer_text', '')), '');
    answer_json := answer -> 'answer_json';
    if question_record.question_type = 'profile_field' then
      answer_text := public.patient_profile_field_value(session_row.patient_id, question_record.profile_field_key);
    end if;
    insert into public.patient_form_answers (
      tenant_id, submission_id, patient_id, question_id, question_key, question_type, question_text,
      help_text, options_snapshot, profile_field_key, answer_text, answer_json
    )
    values (
      session_row.tenant_id, submission_id, session_row.patient_id, question_record.id, question_record.question_key,
      question_record.question_type, question_record.question_text, question_record.help_text, question_record.options,
      question_record.profile_field_key, answer_text, answer_json
    );
  end loop;

  insert into public.patient_form_answers (
    tenant_id, submission_id, patient_id, question_id, question_key, question_type, question_text,
    help_text, options_snapshot, profile_field_key, answer_text
  )
  select
    session_row.tenant_id, submission_id, session_row.patient_id, q.id, q.question_key, q.question_type, q.question_text,
    q.help_text, q.options, q.profile_field_key, public.patient_profile_field_value(session_row.patient_id, q.profile_field_key)
  from public.practice_form_questions q
  where q.form_version_id = version_record.id and q.deleted_at is null and q.is_active = true and q.question_type = 'profile_field'
    and not exists (
      select 1 from public.patient_form_answers a
      where a.submission_id = submission_id and a.question_key = q.question_key and a.deleted_at is null
    );

  if exists (
    select 1 from public.practice_form_questions q
    where q.form_version_id = version_record.id
      and q.deleted_at is null and q.is_active = true and q.is_required = true
      and q.question_type <> 'profile_field'
      and not exists (
        select 1 from public.patient_form_answers a
        where a.submission_id = submission_id and a.question_key = q.question_key and a.deleted_at is null
          and (nullif(btrim(coalesce(a.answer_text, '')), '') is not null or a.answer_json is not null)
      )
  ) then
    return jsonb_build_object('ok', false, 'error', 'required_answers');
  end if;

  update public.patient_form_submissions
  set submission_status = 'completed', completed_at = now(), updated_at = now()
  where id = submission_id;

  if public.patient_onboarding_forms_complete(session_row.patient_id)
     and exists (select 1 from public.patients where id = session_row.patient_id and intake_started_at is not null) then
    update public.patients
    set intake_completed_at = coalesce(intake_completed_at, now()),
        patient_status = case when patient_status in ('prospective', 'intake_sent', 'intake_in_progress') then 'pending_review' else patient_status end,
        updated_at = now()
    where id = session_row.patient_id;
    update public.patient_links
    set requires_intake = false, intake_completed_at = coalesce(intake_completed_at, now()), updated_at = now()
    where id = session_row.patient_link_id;
  end if;

  return jsonb_build_object(
    'ok', true,
    'forms', public.get_patient_link_forms(target_public_identifier, session_token_input) -> 'forms',
    'onboarding_complete', public.patient_onboarding_is_complete(session_row.patient_id)
  );
end;
$$;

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
  if not consent_ok or signed_name = '' then
    return jsonb_build_object('ok', false, 'error', 'consent_required');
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
    tenant_id, patient_id, consent_type, consent_status, consent_text, signed_by_name, accepted_at, source
  ) values (
    patient_record.tenant_id, patient_record.id, 'popia', 'accepted',
    'Patient Link intake POPIA acknowledgement', signed_name, now(), 'patient_link'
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

revoke all on function public.patient_profile_field_value(uuid, text) from public, anon, authenticated;
revoke all on function public.get_patient_onboarding_status(uuid) from public, anon;
revoke all on function public.send_patient_onboarding_link(uuid) from public, anon;
revoke all on function public.list_practice_forms(uuid) from public, anon;
revoke all on function public.get_practice_form(uuid) from public, anon;
revoke all on function public.save_practice_form(uuid, jsonb, jsonb) from public, anon;
revoke all on function public.set_booking_forms(uuid, uuid[]) from public, anon;
revoke all on function public.get_booking_forms(uuid) from public, anon;
revoke all on function public.get_patient_form_submissions(uuid) from public, anon;
revoke all on function public.get_staff_form_fill(uuid, uuid, uuid) from public, anon;
revoke all on function public.save_patient_form_as_staff(uuid, uuid, jsonb, uuid, boolean) from public, anon;
revoke all on function public.get_patient_link_forms(text, text) from public;
revoke all on function public.submit_patient_link_form(text, text, uuid, jsonb) from public;
revoke all on function public.get_patient_link_intake(text, text) from public;
revoke all on function public.submit_patient_link_intake(text, text, jsonb) from public;

grant execute on function public.get_patient_onboarding_status(uuid) to authenticated;
grant execute on function public.send_patient_onboarding_link(uuid) to authenticated;
grant execute on function public.list_practice_forms(uuid) to authenticated;
grant execute on function public.get_practice_form(uuid) to authenticated;
grant execute on function public.save_practice_form(uuid, jsonb, jsonb) to authenticated;
grant execute on function public.set_booking_forms(uuid, uuid[]) to authenticated;
grant execute on function public.get_booking_forms(uuid) to authenticated;
grant execute on function public.get_patient_form_submissions(uuid) to authenticated;
grant execute on function public.get_staff_form_fill(uuid, uuid, uuid) to authenticated;
grant execute on function public.save_patient_form_as_staff(uuid, uuid, jsonb, uuid, boolean) to authenticated;
grant execute on function public.get_patient_link_forms(text, text) to anon, authenticated;
grant execute on function public.submit_patient_link_form(text, text, uuid, jsonb) to anon, authenticated;
grant execute on function public.get_patient_link_intake(text, text) to anon, authenticated;
grant execute on function public.submit_patient_link_intake(text, text, jsonb) to anon, authenticated;

comment on table public.practice_forms is
  'Practice-defined forms that can be included in Patient Link onboarding or attached to bookings.';
comment on function public.send_patient_onboarding_link(uuid) is
  'Creates or reuses the Patient Link, marks intake as sent, and requeues the existing booking confirmation email when a scheduled booking exists.';
