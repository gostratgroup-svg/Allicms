-- Personal to-dos owned by the signed-in user within a tenant.
-- Admins and other roles cannot read another user's rows.

create table public.user_todos (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  due_date date,
  patient_id uuid references public.patients(id) on delete set null,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint user_todos_title_not_blank_check check (btrim(title) <> ''),
  constraint user_todos_title_length_check check (char_length(title) <= 240)
);

create index user_todos_owner_open_idx
  on public.user_todos (tenant_id, user_id, due_date, created_at desc)
  where deleted_at is null;

create index user_todos_owner_completed_idx
  on public.user_todos (tenant_id, user_id, completed_at desc)
  where deleted_at is null and completed_at is not null;

create index user_todos_patient_idx
  on public.user_todos (patient_id)
  where patient_id is not null and deleted_at is null;

create trigger user_todos_set_updated_at
before update on public.user_todos
for each row execute function public.set_updated_at();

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

  if new.user_id is distinct from auth.uid() then
    raise exception 'Personal to-dos can only be saved by their owner';
  end if;

  if new.patient_id is not null and not exists (
    select 1
    from public.patients p
    where p.id = new.patient_id
      and p.tenant_id = new.tenant_id
      and p.deleted_at is null
  ) then
    raise exception 'Linked patient must belong to the same practice';
  end if;

  return new;
end;
$$;

create trigger user_todos_validate_integrity
before insert or update on public.user_todos
for each row execute function public.validate_user_todo_integrity();

alter table public.user_todos enable row level security;

create policy "owners can read their personal todos"
on public.user_todos
for select
to authenticated
using (
  deleted_at is null
  and user_id = (select auth.uid())
  and public.is_tenant_member(tenant_id)
);

create policy "owners can create their personal todos"
on public.user_todos
for insert
to authenticated
with check (
  user_id = (select auth.uid())
  and public.is_tenant_member(tenant_id)
);

create policy "owners can update their personal todos"
on public.user_todos
for update
to authenticated
using (
  deleted_at is null
  and user_id = (select auth.uid())
  and public.is_tenant_member(tenant_id)
)
with check (
  user_id = (select auth.uid())
  and public.is_tenant_member(tenant_id)
);

revoke all on public.user_todos from anon, authenticated;
grant select, insert, update on public.user_todos to authenticated;

revoke all on function public.validate_user_todo_integrity() from public, anon, authenticated;
