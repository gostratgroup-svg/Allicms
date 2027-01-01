-- Add a calendar colour to each therapist profile.
-- File only. Do not apply this migration to a live Supabase project until approved.
--
-- Therapist profiles are saved through table insert/update, not an RPC.
-- New rows receive the least-used preset colour in the tenant when none is supplied.
-- Existing therapists are backfilled with distinct presets per tenant.

alter table public.therapist_profiles
  add column if not exists calendar_color text;

create or replace function public.therapist_calendar_colour_presets()
returns text[]
language sql
immutable
set search_path = public, pg_temp
as $$
  select array[
    '#221672',
    '#3D4F9F',
    '#E06A32',
    '#C9841A',
    '#0F766E',
    '#2F6B3A',
    '#9D174D',
    '#6D28D9',
    '#0369A1',
    '#BE185D',
    '#4D7C0F',
    '#475569'
  ]::text[];
$$;

comment on function public.therapist_calendar_colour_presets() is
  'Preset calendar colours for therapist profiles, including the brand navy and orange families.';

create or replace function public.normalize_therapist_calendar_colour(colour_input text)
returns text
language plpgsql
immutable
set search_path = public, pg_temp
as $$
begin
  if colour_input is null or btrim(colour_input) = '' then
    return null;
  end if;

  if btrim(colour_input) !~ '^#[0-9A-Fa-f]{6}$' then
    raise exception 'calendar_color must be a #RRGGBB hex colour';
  end if;

  return upper(btrim(colour_input));
end;
$$;

create or replace function public.next_therapist_calendar_colour(tenant_id_input uuid)
returns text
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  chosen text;
begin
  select preset.colour
    into chosen
  from unnest(public.therapist_calendar_colour_presets()) with ordinality as preset(colour, position)
  left join public.therapist_profiles therapist
    on therapist.tenant_id = tenant_id_input
   and therapist.deleted_at is null
   and upper(therapist.calendar_color) = preset.colour
  group by preset.colour, preset.position
  order by count(therapist.id) asc, preset.position asc
  limit 1;

  return coalesce(chosen, '#221672');
end;
$$;

comment on function public.next_therapist_calendar_colour(uuid) is
  'Picks the least-used preset calendar colour for a tenant, breaking ties by preset order.';

create or replace function public.assign_therapist_calendar_colour()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.calendar_color is null or btrim(new.calendar_color) = '' then
    new.calendar_color := public.next_therapist_calendar_colour(new.tenant_id);
  else
    new.calendar_color := public.normalize_therapist_calendar_colour(new.calendar_color);
  end if;

  return new;
end;
$$;

drop trigger if exists therapist_profiles_assign_calendar_colour on public.therapist_profiles;
create trigger therapist_profiles_assign_calendar_colour
before insert or update of calendar_color, tenant_id
on public.therapist_profiles
for each row
execute function public.assign_therapist_calendar_colour();

do $$
declare
  tenant_row record;
  therapist_row record;
begin
  for tenant_row in
    select distinct tenant_id
    from public.therapist_profiles
  loop
    for therapist_row in
      select id
      from public.therapist_profiles
      where tenant_id = tenant_row.tenant_id
      order by created_at, id
    loop
      update public.therapist_profiles
      set calendar_color = public.next_therapist_calendar_colour(tenant_row.tenant_id)
      where id = therapist_row.id
        and (calendar_color is null or btrim(calendar_color) = '');
    end loop;
  end loop;
end;
$$;

alter table public.therapist_profiles
  alter column calendar_color set not null;

alter table public.therapist_profiles
  drop constraint if exists therapist_profiles_calendar_color_check;

alter table public.therapist_profiles
  add constraint therapist_profiles_calendar_color_check
  check (calendar_color ~ '^#[0-9A-F]{6}$');

comment on column public.therapist_profiles.calendar_color is
  'Calendar colour as a #RRGGBB hex. Preset swatches are preferred; any valid hex is allowed.';

revoke all on function public.therapist_calendar_colour_presets() from public, anon, authenticated;
revoke all on function public.normalize_therapist_calendar_colour(text) from public, anon, authenticated;
revoke all on function public.next_therapist_calendar_colour(uuid) from public, anon, authenticated;
revoke all on function public.assign_therapist_calendar_colour() from public, anon, authenticated;
