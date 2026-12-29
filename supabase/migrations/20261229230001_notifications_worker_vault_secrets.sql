-- Lets the notifications worker read Resend and worker secrets from Vault
-- when Edge Function secrets are not set.
-- File only. Do not apply this migration until approved.
--
-- The pg_cron job is unchanged. It still reads notifications_worker_url and
-- notifications_worker_secret from Vault.

create or replace function public.get_notifications_worker_secrets()
returns table (
  resend_api_key text,
  worker_secret text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if to_regclass('vault.decrypted_secrets') is null then
    resend_api_key := null;
    worker_secret := null;
    return next;
    return;
  end if;

  select secrets.decrypted_secret
    into resend_api_key
  from vault.decrypted_secrets as secrets
  where secrets.name = 'resend_api_key'
  limit 1;

  select secrets.decrypted_secret
    into worker_secret
  from vault.decrypted_secrets as secrets
  where secrets.name = 'notifications_worker_secret'
  limit 1;

  return next;
end;
$$;

revoke all on function public.get_notifications_worker_secrets() from public, anon, authenticated;
grant execute on function public.get_notifications_worker_secrets() to service_role;

comment on function public.get_notifications_worker_secrets() is
  'Service-role only. Returns Vault secrets resend_api_key and notifications_worker_secret for the notifications worker. Does not expose any other secret.';
