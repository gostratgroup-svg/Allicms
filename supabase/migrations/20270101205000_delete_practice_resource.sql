-- Soft-delete a practice resource by setting deleted_at.
--
-- File only. Do not apply this migration to a live Supabase project until approved.
-- Staff cannot set deleted_at through the table update policy, so this RPC is required.

create or replace function public.delete_practice_resource(target_resource_id uuid)
returns public.practice_resources
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  resource_row public.practice_resources;
begin
  if auth.uid() is null then
    raise exception 'Sign in is required to delete a practice resource';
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
    raise exception 'You do not have permission to delete practice resources';
  end if;

  update public.practice_resources
  set
    deleted_at = now(),
    is_active = false,
    archived_at = coalesce(archived_at, now()),
    archived_by_profile_id = coalesce(archived_by_profile_id, auth.uid()),
    updated_by_profile_id = auth.uid()
  where id = target_resource_id
  returning * into resource_row;

  return resource_row;
end;
$$;

revoke all on function public.delete_practice_resource(uuid) from public, anon;
grant execute on function public.delete_practice_resource(uuid) to authenticated;
