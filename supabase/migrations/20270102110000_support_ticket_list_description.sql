-- Super Admin ticket lists need the first line of the description.
-- This file is the migration. It is not applied by the pull request.
-- Apply it only after review. Do not apply this to a live Supabase project from the agent.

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
  description text,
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
    t.description,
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

revoke all on function public.list_super_admin_support_tickets(text, uuid, text, text) from public, anon;
grant execute on function public.list_super_admin_support_tickets(text, uuid, text, text) to authenticated;
