-- AlliDesk security hardening: workflow RPC grants, fixed search_path, default privileges.
-- File only. Do not apply this migration to a live Supabase project until G approves.
--
-- This migration:
-- 1. Revokes EXECUTE from PUBLIC and anon on four internal workflow functions
--    that remained callable while signed out, and keeps authenticated grants.
-- 2. Sets a fixed search_path on the eight functions whose latest repo
--    definitions did not pin search_path.
-- 3. Stops future public-schema functions from being executable by PUBLIC or anon.

-- ---------------------------------------------------------------------------
-- 1. Workflow functions: signed-out callers must not execute these RPCs.
-- Latest definitions already enforce Super Admin / tenant admin checks.
-- ---------------------------------------------------------------------------

revoke execute on function public.activate_workflow_version(uuid) from public, anon;
revoke execute on function public.validate_workflow_definition_version(uuid) from public, anon;
revoke execute on function public.cancel_workflow_execution(uuid, text) from public, anon;
revoke execute on function public.retry_workflow_dead_letter(uuid) from public, anon;

grant execute on function public.activate_workflow_version(uuid) to authenticated, service_role;
grant execute on function public.validate_workflow_definition_version(uuid) to authenticated, service_role;
grant execute on function public.cancel_workflow_execution(uuid, text) to authenticated, service_role;
grant execute on function public.retry_workflow_dead_letter(uuid) to authenticated, service_role;

comment on function public.activate_workflow_version(uuid) is
  'Activates a validated workflow version. Callable by authenticated tenant admins or Super Admin only; PUBLIC and anon EXECUTE are revoked.';

comment on function public.validate_workflow_definition_version(uuid) is
  'Validates a workflow definition version. Callable by authenticated tenant admins or Super Admin only; PUBLIC and anon EXECUTE are revoked.';

comment on function public.cancel_workflow_execution(uuid, text) is
  'Cancels a workflow execution. Callable by authenticated tenant admins or Super Admin only; PUBLIC and anon EXECUTE are revoked.';

comment on function public.retry_workflow_dead_letter(uuid) is
  'Retries a workflow dead letter. Callable by authenticated tenant admins or Super Admin only; PUBLIC and anon EXECUTE are revoked.';

-- ---------------------------------------------------------------------------
-- 2. Pin search_path on functions currently missing a fixed search_path.
-- ---------------------------------------------------------------------------

alter function public.set_updated_at()
  set search_path = public, pg_temp;

alter function public.increment_clinical_lock_version()
  set search_path = public, pg_temp;

alter function public.enforce_clinical_note_version_immutability()
  set search_path = public, pg_temp;

alter function public.enforce_clinical_template_version_immutability()
  set search_path = public, pg_temp;

alter function public.enforce_clinical_append_only()
  set search_path = public, pg_temp;

alter function public.increment_clinical_response_lock_version()
  set search_path = public, pg_temp;

alter function public.validate_clinical_template_stable_key(text)
  set search_path = public, pg_temp;

alter function public.validate_assessment_stable_key(text)
  set search_path = public, pg_temp;

-- ---------------------------------------------------------------------------
-- 3. Future functions in schema public are not executable by PUBLIC or anon.
-- Existing grants are unchanged except for the four workflow functions above.
-- ---------------------------------------------------------------------------

alter default privileges in schema public
  revoke execute on functions from public, anon;
