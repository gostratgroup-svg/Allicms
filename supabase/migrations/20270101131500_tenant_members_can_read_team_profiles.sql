-- Let practice admins read the name and email of people in their own tenant,
-- so therapist cards can show the linked person instead of a raw profile id.
-- File only. Do not apply this migration to a live Supabase project until approved.

create policy "tenant members can read profiles of people in their tenant"
on public.profiles
for select
to authenticated
using (
  deleted_at is null
  and exists (
    select 1
    from public.tenant_users viewer
    join public.tenant_users teammate
      on teammate.tenant_id = viewer.tenant_id
    where viewer.profile_id = auth.uid()
      and viewer.deleted_at is null
      and viewer.is_active = true
      and teammate.profile_id = profiles.id
      and teammate.deleted_at is null
  )
);
