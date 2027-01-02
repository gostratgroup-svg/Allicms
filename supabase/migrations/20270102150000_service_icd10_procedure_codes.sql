-- Service defaults: keep procedure_code as the procedure/tariff code and add an
-- optional ICD-10 default for each price list item.
-- FILE ONLY. Do not apply this migration to any live Supabase project from this pull request.
-- Apply after 20270102140000.
-- Additive only: new nullable column, plus readers updated from the latest live definitions.

alter table public.price_list_items
  add column if not exists icd10_code text;

comment on column public.price_list_items.icd10_code is
  'Optional default ICD-10 diagnosis code for this service. procedure_code remains the procedure or tariff code.';

-- Keep any ICD-10 values already stored on the service metadata.
update public.price_list_items
set icd10_code = nullif(btrim(metadata ->> 'icd10_code'), '')
where icd10_code is null
  and nullif(btrim(coalesce(metadata ->> 'icd10_code', '')), '') is not null;

create or replace function public.service_default_icd10(target_price_list_item_id uuid)
returns text
language sql
stable
set search_path = public, pg_temp
as $$
  select coalesce(
    nullif(btrim(pli.icd10_code), ''),
    nullif(btrim(pli.metadata ->> 'icd10_code'), '')
  )
  from public.price_list_items pli
  where pli.id = target_price_list_item_id
    and pli.deleted_at is null;
$$;

revoke all on function public.service_default_icd10(uuid) from public, anon;
grant execute on function public.service_default_icd10(uuid) to authenticated, service_role;

-- Latest live definition: 202607180012_procedure_icd10_snapshot_propagation.sql
create or replace function public.preserve_session_procedure_icd10_snapshot()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  booking_icd10 text;
  service_icd10 text;
begin
  if nullif(btrim(coalesce(new.metadata ->> 'icd10_code', '')), '') is not null then
    return new;
  end if;

  if new.booking_procedure_id is not null then
    select nullif(btrim(bp.metadata ->> 'icd10_code'), '')
    into booking_icd10
    from public.booking_procedures bp
    where bp.id = new.booking_procedure_id
      and bp.tenant_id = new.tenant_id
      and bp.deleted_at is null;
  end if;

  if booking_icd10 is null and new.price_list_item_id is not null then
    service_icd10 := public.service_default_icd10(new.price_list_item_id);
  end if;

  if coalesce(booking_icd10, service_icd10) is not null then
    new.metadata := jsonb_set(
      coalesce(new.metadata, '{}'::jsonb),
      '{icd10_code}',
      to_jsonb(coalesce(booking_icd10, service_icd10)),
      true
    );
  end if;

  return new;
end;
$$;

revoke all on function public.preserve_session_procedure_icd10_snapshot() from public, anon, authenticated;

-- Latest live definition: 202607180012_procedure_icd10_snapshot_propagation.sql
create or replace function public.prefer_procedure_icd10_on_invoice_line()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  procedure_icd10 text;
begin
  if new.source_session_procedure_id is null and new.source_price_list_item_id is null then
    return new;
  end if;

  select coalesce(
    nullif(btrim(sp.metadata ->> 'icd10_code'), ''),
    nullif(btrim(bp.metadata ->> 'icd10_code'), ''),
    public.service_default_icd10(coalesce(new.source_price_list_item_id, sp.price_list_item_id))
  )
  into procedure_icd10
  from public.session_procedures sp
  left join public.booking_procedures bp
    on bp.id = sp.booking_procedure_id
   and bp.tenant_id = sp.tenant_id
   and bp.deleted_at is null
  where sp.id = new.source_session_procedure_id
    and sp.tenant_id = new.tenant_id
    and sp.deleted_at is null;

  if procedure_icd10 is null then
    procedure_icd10 := public.service_default_icd10(new.source_price_list_item_id);
  end if;

  if procedure_icd10 is not null then
    new.icd10_code := procedure_icd10;
  end if;

  return new;
end;
$$;

revoke all on function public.prefer_procedure_icd10_on_invoice_line() from public, anon, authenticated;

comment on function public.preserve_session_procedure_icd10_snapshot() is
  'Copies a Booking procedure ICD-10 snapshot, or the service default ICD-10, into its Session procedure when no Session-specific value exists.';

comment on function public.prefer_procedure_icd10_on_invoice_line() is
  'Gives a source procedure ICD-10 snapshot, then the service default ICD-10, precedence over the patient-level fallback during Invoice line creation.';
