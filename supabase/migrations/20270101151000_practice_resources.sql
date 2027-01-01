-- Practice Resources library: tenant-scoped files, links, videos and lists
-- that staff can share with patients.
--
-- File only. Do not apply this migration to a live Supabase project until approved.
--
-- Public patient access never reads this table or the storage bucket directly.
-- Staff keep a stable share token so previously emailed links stay valid.
-- Only the SHA-256 hash is used for anonymous lookup.

create extension if not exists pgcrypto;

create table public.practice_resources (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  title text not null,
  resource_type text not null,
  description text,
  category text,
  tags text[] not null default '{}'::text[],
  body_text text,
  source_url text,
  storage_bucket text,
  storage_path text,
  original_filename text,
  content_type text,
  file_size_bytes bigint,
  share_token text not null,
  share_token_hash text not null,
  is_active boolean not null default true,
  archived_at timestamptz,
  archived_by_profile_id uuid references public.profiles(id) on delete set null,
  created_by_profile_id uuid references public.profiles(id) on delete set null,
  updated_by_profile_id uuid references public.profiles(id) on delete set null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint practice_resources_title_not_blank_check
    check (btrim(title) <> ''),
  constraint practice_resources_title_length_check
    check (char_length(title) <= 180),
  constraint practice_resources_type_check
    check (resource_type in ('file', 'link', 'video', 'list')),
  constraint practice_resources_description_length_check
    check (description is null or char_length(description) <= 500),
  constraint practice_resources_category_length_check
    check (category is null or char_length(category) <= 80),
  constraint practice_resources_tags_check
    check (cardinality(tags) <= 12),
  constraint practice_resources_body_length_check
    check (body_text is null or char_length(body_text) <= 20000),
  constraint practice_resources_source_url_check
    check (
      source_url is null
      or source_url ~* '^https://[^[:space:]]+$'
    ),
  constraint practice_resources_file_fields_check
    check (
      resource_type <> 'file'
      or (
        storage_bucket = 'practice-resources'
        and storage_path is not null
        and original_filename is not null
        and content_type is not null
        and file_size_bytes is not null
        and file_size_bytes > 0
        and file_size_bytes <= 20971520
      )
    ),
  constraint practice_resources_link_fields_check
    check (
      resource_type not in ('link', 'video')
      or source_url is not null
    ),
  constraint practice_resources_list_fields_check
    check (
      resource_type <> 'list'
      or (body_text is not null and btrim(body_text) <> '')
    ),
  constraint practice_resources_share_token_check
    check (share_token ~ '^[A-Fa-f0-9]{64}$'),
  constraint practice_resources_share_token_hash_check
    check (share_token_hash ~ '^[A-Fa-f0-9]{64}$'),
  constraint practice_resources_archive_state_check
    check (
      (is_active = true and archived_at is null)
      or (is_active = false and archived_at is not null)
    )
);

create unique index practice_resources_share_token_hash_uidx
  on public.practice_resources (share_token_hash);

create unique index practice_resources_share_token_uidx
  on public.practice_resources (share_token);

create index practice_resources_tenant_active_idx
  on public.practice_resources (tenant_id, is_active, created_at desc)
  where deleted_at is null;

create index practice_resources_tenant_type_idx
  on public.practice_resources (tenant_id, resource_type)
  where deleted_at is null;

create trigger practice_resources_set_updated_at
before update on public.practice_resources
for each row execute function public.set_updated_at();

create or replace function public.hash_practice_resource_share_token(raw_token text)
returns text
language sql
immutable
set search_path = public, extensions, pg_temp
as $$
  select encode(extensions.digest(convert_to(coalesce(raw_token, ''), 'utf8'), 'sha256'), 'hex');
$$;

create or replace function public.generate_practice_resource_share_token()
returns text
language sql
volatile
set search_path = public, extensions, pg_temp
as $$
  select encode(extensions.gen_random_bytes(32), 'hex');
$$;

create or replace function public.practice_resource_storage_path_matches(
  target_tenant_id uuid,
  target_resource_id uuid,
  target_object_path text
)
returns boolean
language sql
immutable
set search_path = public
as $$
  select
    target_object_path is not null
    and target_object_path like (
      'tenant/' || target_tenant_id::text || '/resources/' || target_resource_id::text || '/%'
    )
    and target_object_path !~ '\.\.';
$$;

create or replace function public.validate_practice_resource_integrity()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if TG_OP = 'UPDATE' then
    if new.tenant_id is distinct from old.tenant_id then
      raise exception 'Practice resource tenant cannot be changed';
    end if;
    if new.share_token is distinct from old.share_token
      or new.share_token_hash is distinct from old.share_token_hash then
      raise exception 'Practice resource share token cannot be changed';
    end if;
  end if;

  if new.resource_type = 'file' then
    if new.storage_bucket is distinct from 'practice-resources' then
      raise exception 'Practice resource files must use the practice-resources bucket';
    end if;
    if not public.practice_resource_storage_path_matches(new.tenant_id, new.id, new.storage_path) then
      raise exception 'Practice resource storage path must stay inside the tenant resource folder';
    end if;
  end if;

  if new.tags is null then
    new.tags := '{}'::text[];
  end if;

  new.tags := array(
    select distinct btrim(tag)
    from unnest(new.tags) as tag
    where btrim(tag) <> ''
    limit 12
  );

  return new;
end;
$$;

create trigger practice_resources_validate_integrity
before insert or update on public.practice_resources
for each row execute function public.validate_practice_resource_integrity();

alter table public.practice_resources enable row level security;

create policy "tenant members can read practice resources"
on public.practice_resources
for select
to authenticated
using (
  deleted_at is null
  and public.is_tenant_member(tenant_id)
);

create policy "resource managers can create practice resources"
on public.practice_resources
for insert
to authenticated
with check (
  public.has_tenant_role(tenant_id, array['admin', 'therapist', 'receptionist'])
  and created_by_profile_id = (select auth.uid())
);

create policy "resource managers can update practice resources"
on public.practice_resources
for update
to authenticated
using (
  deleted_at is null
  and public.has_tenant_role(tenant_id, array['admin', 'therapist', 'receptionist'])
)
with check (
  deleted_at is null
  and public.has_tenant_role(tenant_id, array['admin', 'therapist', 'receptionist'])
);

revoke all on public.practice_resources from anon, authenticated;
grant select, insert, update on public.practice_resources to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'practice-resources',
  'practice-resources',
  false,
  20971520,
  array[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel',
    'text/plain',
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif'
  ]
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.can_read_practice_resource_object(target_bucket_id text, target_object_path text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, storage, pg_temp
as $$
declare
  tenant_folder text;
begin
  if target_bucket_id is distinct from 'practice-resources' then
    return false;
  end if;

  tenant_folder := (storage.foldername(target_object_path))[2];
  if tenant_folder is null or tenant_folder !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;

  return public.is_tenant_member(tenant_folder::uuid)
    and (storage.foldername(target_object_path))[1] = 'tenant'
    and (storage.foldername(target_object_path))[3] = 'resources';
end;
$$;

create or replace function public.can_manage_practice_resource_object(target_bucket_id text, target_object_path text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, storage, pg_temp
as $$
declare
  tenant_folder text;
begin
  if target_bucket_id is distinct from 'practice-resources' then
    return false;
  end if;

  tenant_folder := (storage.foldername(target_object_path))[2];
  if tenant_folder is null or tenant_folder !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;

  return public.has_tenant_role(tenant_folder::uuid, array['admin', 'therapist', 'receptionist'])
    and (storage.foldername(target_object_path))[1] = 'tenant'
    and (storage.foldername(target_object_path))[3] = 'resources';
end;
$$;

drop policy if exists "tenant members can read practice resource objects" on storage.objects;
create policy "tenant members can read practice resource objects"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'practice-resources'
  and public.can_read_practice_resource_object(bucket_id, name)
);

drop policy if exists "resource managers can upload practice resource objects" on storage.objects;
create policy "resource managers can upload practice resource objects"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'practice-resources'
  and public.can_manage_practice_resource_object(bucket_id, name)
);

drop policy if exists "resource managers can update practice resource objects" on storage.objects;
create policy "resource managers can update practice resource objects"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'practice-resources'
  and public.can_manage_practice_resource_object(bucket_id, name)
)
with check (
  bucket_id = 'practice-resources'
  and public.can_manage_practice_resource_object(bucket_id, name)
);

drop policy if exists "no direct practice resource object deletes" on storage.objects;
create policy "no direct practice resource object deletes"
on storage.objects
for delete
to authenticated
using (false);

create or replace function public.create_practice_resource(
  target_tenant_id uuid,
  title_input text,
  resource_type_input text,
  description_input text default null,
  category_input text default null,
  tags_input text[] default '{}'::text[],
  body_text_input text default null,
  source_url_input text default null,
  original_filename_input text default null,
  content_type_input text default null,
  file_size_bytes_input bigint default null,
  resource_id_input uuid default null
)
returns public.practice_resources
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  new_id uuid := coalesce(resource_id_input, gen_random_uuid());
  raw_token text := public.generate_practice_resource_share_token();
  safe_name text;
  object_path text;
  created_row public.practice_resources;
begin
  if auth.uid() is null then
    raise exception 'Sign in is required to create a practice resource';
  end if;

  if not public.has_tenant_role(target_tenant_id, array['admin', 'therapist', 'receptionist']) then
    raise exception 'You do not have permission to create practice resources';
  end if;

  if resource_type_input = 'file' then
    if original_filename_input is null or content_type_input is null or file_size_bytes_input is null then
      raise exception 'File resources need a filename, content type and size';
    end if;
    safe_name := public.sanitise_storage_filename(original_filename_input);
    object_path := 'tenant/' || target_tenant_id::text || '/resources/' || new_id::text || '/' || safe_name;
  end if;

  insert into public.practice_resources (
    id,
    tenant_id,
    title,
    resource_type,
    description,
    category,
    tags,
    body_text,
    source_url,
    storage_bucket,
    storage_path,
    original_filename,
    content_type,
    file_size_bytes,
    share_token,
    share_token_hash,
    created_by_profile_id,
    updated_by_profile_id
  ) values (
    new_id,
    target_tenant_id,
    btrim(title_input),
    resource_type_input,
    nullif(btrim(coalesce(description_input, '')), ''),
    nullif(btrim(coalesce(category_input, '')), ''),
    coalesce(tags_input, '{}'::text[]),
    nullif(btrim(coalesce(body_text_input, '')), ''),
    nullif(btrim(coalesce(source_url_input, '')), ''),
    case when resource_type_input = 'file' then 'practice-resources' else null end,
    object_path,
    case when resource_type_input = 'file' then original_filename_input else null end,
    case when resource_type_input = 'file' then content_type_input else null end,
    case when resource_type_input = 'file' then file_size_bytes_input else null end,
    raw_token,
    public.hash_practice_resource_share_token(raw_token),
    auth.uid(),
    auth.uid()
  )
  returning * into created_row;

  return created_row;
end;
$$;

create or replace function public.archive_practice_resource(target_resource_id uuid)
returns public.practice_resources
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  resource_row public.practice_resources;
begin
  if auth.uid() is null then
    raise exception 'Sign in is required to archive a practice resource';
  end if;

  select *
  into resource_row
  from public.practice_resources
  where id = target_resource_id
    and deleted_at is null;

  if resource_row.id is null then
    raise exception 'Practice resource was not found';
  end if;

  if not public.has_tenant_role(resource_row.tenant_id, array['admin', 'therapist', 'receptionist']) then
    raise exception 'You do not have permission to archive practice resources';
  end if;

  update public.practice_resources
  set
    is_active = false,
    archived_at = now(),
    archived_by_profile_id = auth.uid(),
    updated_by_profile_id = auth.uid()
  where id = target_resource_id
  returning * into resource_row;

  return resource_row;
end;
$$;

create or replace function public.resolve_practice_resource_share(raw_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  cleaned text := lower(btrim(coalesce(raw_token, '')));
  resource_row public.practice_resources;
begin
  if cleaned !~ '^[a-f0-9]{64}$' then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  select *
  into resource_row
  from public.practice_resources
  where share_token_hash = public.hash_practice_resource_share_token(cleaned)
    and deleted_at is null
    and is_active = true;

  if resource_row.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  return jsonb_build_object(
    'ok', true,
    'id', resource_row.id,
    'title', resource_row.title,
    'resource_type', resource_row.resource_type,
    'description', resource_row.description,
    'body_text', case when resource_row.resource_type = 'list' then resource_row.body_text else null end,
    'source_url', case when resource_row.resource_type in ('link', 'video') then resource_row.source_url else null end,
    'original_filename', resource_row.original_filename,
    'content_type', resource_row.content_type
  );
end;
$$;

revoke all on function public.hash_practice_resource_share_token(text) from public, anon, authenticated;
revoke all on function public.generate_practice_resource_share_token() from public, anon, authenticated;
revoke all on function public.practice_resource_storage_path_matches(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.validate_practice_resource_integrity() from public, anon, authenticated;
revoke all on function public.can_read_practice_resource_object(text, text) from public, anon;
revoke all on function public.can_manage_practice_resource_object(text, text) from public, anon;
grant execute on function public.can_read_practice_resource_object(text, text) to authenticated;
grant execute on function public.can_manage_practice_resource_object(text, text) to authenticated;

revoke all on function public.create_practice_resource(uuid, text, text, text, text, text[], text, text, text, text, bigint, uuid) from public, anon;
grant execute on function public.create_practice_resource(uuid, text, text, text, text, text[], text, text, text, text, bigint, uuid) to authenticated;

revoke all on function public.archive_practice_resource(uuid) from public, anon;
grant execute on function public.archive_practice_resource(uuid) to authenticated;

revoke all on function public.resolve_practice_resource_share(text) from public;
grant execute on function public.resolve_practice_resource_share(text) to anon, authenticated, service_role;
