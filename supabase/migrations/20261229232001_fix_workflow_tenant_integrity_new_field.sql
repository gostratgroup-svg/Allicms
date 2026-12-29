-- Fix workflow tenant integrity trigger on tables without active_version_id.
-- All existing tenant integrity checks are preserved.

CREATE OR REPLACE FUNCTION public.validate_workflow_tenant_integrity()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  definition_record public.workflow_definitions%rowtype;
  version_record public.workflow_definition_versions%rowtype;
  execution_record public.workflow_executions%rowtype;
  step_record public.workflow_step_executions%rowtype;
begin
  if TG_TABLE_NAME = 'workflow_definition_versions' then
    select * into definition_record
    from public.workflow_definitions
    where id = NEW.workflow_definition_id;

    if definition_record.id is null then
      raise exception 'Workflow version must reference an existing workflow definition';
    end if;

    if coalesce(NEW.tenant_id, '00000000-0000-0000-0000-000000000000'::uuid) <> coalesce(definition_record.tenant_id, '00000000-0000-0000-0000-000000000000'::uuid) then
      raise exception 'Workflow version tenant must match workflow definition tenant';
    end if;
  elsif TG_TABLE_NAME = 'workflow_definitions' then
    if NEW.active_version_id is not null then
        select * into version_record
        from public.workflow_definition_versions
        where id = NEW.active_version_id;

        if version_record.id is null or version_record.workflow_definition_id <> NEW.id then
          raise exception 'Active workflow version must belong to the workflow definition';
        end if;
    end if;
  elsif TG_TABLE_NAME = 'workflow_executions' then
    select * into definition_record
    from public.workflow_definitions
    where id = NEW.workflow_definition_id;

    select * into version_record
    from public.workflow_definition_versions
    where id = NEW.workflow_definition_version_id;

    if definition_record.id is null or version_record.id is null or version_record.workflow_definition_id <> definition_record.id then
      raise exception 'Workflow execution must reference a matching definition and version';
    end if;

    if coalesce(definition_record.tenant_id, NEW.tenant_id) <> NEW.tenant_id or coalesce(version_record.tenant_id, NEW.tenant_id) <> NEW.tenant_id then
      raise exception 'Workflow execution tenant must match tenant-scoped definition and version';
    end if;
  elsif TG_TABLE_NAME = 'workflow_step_executions' then
    select * into execution_record
    from public.workflow_executions
    where id = NEW.workflow_execution_id;

    if execution_record.id is null or execution_record.tenant_id <> NEW.tenant_id or execution_record.workflow_definition_version_id <> NEW.workflow_definition_version_id then
      raise exception 'Workflow step execution must match parent execution tenant and version';
    end if;
  elsif TG_TABLE_NAME = 'workflow_scheduled_jobs' then
    if NEW.workflow_execution_id is not null then
      select * into execution_record
      from public.workflow_executions
      where id = NEW.workflow_execution_id;

      if execution_record.id is null or execution_record.tenant_id <> NEW.tenant_id then
        raise exception 'Workflow scheduled job execution must belong to the same tenant';
      end if;
    end if;

    if NEW.workflow_step_execution_id is not null then
      select * into step_record
      from public.workflow_step_executions
      where id = NEW.workflow_step_execution_id;

      if step_record.id is null or step_record.tenant_id <> NEW.tenant_id then
        raise exception 'Workflow scheduled job step must belong to the same tenant';
      end if;
    end if;
  elsif TG_TABLE_NAME in ('workflow_action_requests', 'communication_requests') then
    if NEW.workflow_execution_id is not null then
      select * into execution_record
      from public.workflow_executions
      where id = NEW.workflow_execution_id;

      if execution_record.id is null or execution_record.tenant_id <> NEW.tenant_id then
        raise exception 'Workflow action request execution must belong to the same tenant';
      end if;
    end if;

    if NEW.workflow_step_execution_id is not null then
      select * into step_record
      from public.workflow_step_executions
      where id = NEW.workflow_step_execution_id;

      if step_record.id is null or step_record.tenant_id <> NEW.tenant_id then
        raise exception 'Workflow action request step must belong to the same tenant';
      end if;
    end if;
  end if;

  return NEW;
end;
$function$;
