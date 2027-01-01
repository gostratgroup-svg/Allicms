-- Practice Resource documents: branded long-form pages staff can share or print.
--
-- File only. Do not apply this migration to a live Supabase project until approved.
--
-- Documents reuse practice_resources, hashed share tokens, tenant RLS and the
-- existing admin/therapist/receptionist manager roles. Public patients still
-- never read this table directly.

alter table public.practice_resources
  add column if not exists body_html text,
  add column if not exists body_json jsonb;

alter table public.practice_resources
  drop constraint if exists practice_resources_type_check;

alter table public.practice_resources
  add constraint practice_resources_type_check
    check (resource_type in ('file', 'link', 'video', 'list', 'document'));

alter table public.practice_resources
  drop constraint if exists practice_resources_body_html_length_check;

alter table public.practice_resources
  add constraint practice_resources_body_html_length_check
    check (body_html is null or char_length(body_html) <= 250000);

alter table public.practice_resources
  drop constraint if exists practice_resources_body_json_length_check;

alter table public.practice_resources
  add constraint practice_resources_body_json_length_check
    check (body_json is null or char_length(body_json::text) <= 400000);

alter table public.practice_resources
  drop constraint if exists practice_resources_document_fields_check;

alter table public.practice_resources
  add constraint practice_resources_document_fields_check
    check (
      resource_type <> 'document'
      or (
        body_html is not null
        and btrim(body_html) <> ''
        and source_url is null
        and storage_bucket is null
        and storage_path is null
      )
    );

alter table public.practice_resources
  drop constraint if exists practice_resources_non_document_html_check;

alter table public.practice_resources
  add constraint practice_resources_non_document_html_check
    check (
      resource_type = 'document'
      or (body_html is null and body_json is null)
    );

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

  if new.resource_type = 'document' then
    if new.body_html is null or btrim(new.body_html) = '' then
      raise exception 'Document resources need formatted content';
    end if;
    if new.body_html ~* '<script|javascript:|on[a-z]+\s*=' then
      raise exception 'Document content contains unsafe markup';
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

drop function if exists public.create_practice_resource(uuid, text, text, text, text, text[], text, text, text, text, bigint, uuid);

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
  resource_id_input uuid default null,
  body_html_input text default null,
  body_json_input jsonb default null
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

  if resource_type_input = 'document' then
    if body_html_input is null or btrim(body_html_input) = '' then
      raise exception 'Document resources need formatted content';
    end if;
    if char_length(body_html_input) > 250000 then
      raise exception 'Document content is too long';
    end if;
    if body_json_input is not null and char_length(body_json_input::text) > 400000 then
      raise exception 'Document editor data is too long';
    end if;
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
    body_html,
    body_json,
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
    case when resource_type_input = 'document' then nullif(btrim(coalesce(body_html_input, '')), '') else null end,
    case when resource_type_input = 'document' then body_json_input else null end,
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
    'body_html', case when resource_row.resource_type = 'document' then resource_row.body_html else null end,
    'source_url', case when resource_row.resource_type in ('link', 'video') then resource_row.source_url else null end,
    'original_filename', resource_row.original_filename,
    'content_type', resource_row.content_type
  );
end;
$$;

revoke all on function public.create_practice_resource(uuid, text, text, text, text, text[], text, text, text, text, bigint, uuid, text, jsonb) from public, anon;
grant execute on function public.create_practice_resource(uuid, text, text, text, text, text[], text, text, text, text, bigint, uuid, text, jsonb) to authenticated;

revoke all on function public.resolve_practice_resource_share(text) from public;
grant execute on function public.resolve_practice_resource_share(text) to anon, authenticated, service_role;
