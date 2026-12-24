# Super Admin console

This note explains how to apply the Super Admin console, deploy the `super-admin-users` Edge Function, and onboard a new practice such as G’s wife’s practice in January.

The migration and function files are in the repository only. This change does **not** apply the migration to any live Supabase project, deploy the function, or change Vercel environment variables, domains, or DNS.

Use fictional practice and staff details only while testing (POPIA). Do not load real patient records into Super Admin screens.

## What Super Admin can do

A signed-in Super Admin (`profiles.is_super_admin = true`) can:

- See every AlliDesk practice, with status, plan, staff counts, setup readiness, and operational health counts
- Create a new practice with default practice profile, billing settings, main location, and `Africa/Johannesburg` timezone
- Open a practice support view for setup completeness, billing cycle / statement day, and queue health
- Add or invite staff as admin, therapist, receptionist, or finance
- Change a staff role, deactivate or reactivate access, and send a password reset
- Review the Super Admin audit trail for that practice

Super Admin support stays on practice setup, users, roles, account access, and operational counts. The console does not show patient clinical notes, diagnoses, ID numbers, or other patient personal information.

## Security checks

- Every Super Admin screen is hidden unless the signed-in profile has `is_super_admin = true`.
- Non-super-admins who open `/super-admin` see an access-not-allowed screen.
- Database RPCs re-check `profiles.is_super_admin = true` on the authenticated caller. Client-only checks are not trusted.
- `super-admin-users` verifies the caller JWT and `is_super_admin = true` before inviting a user or sending a password reset.
- `SUPABASE_SERVICE_ROLE_KEY` is used only inside the Edge Function. It must never be added to the Vite bundle or Vercel frontend env vars.
- Super Admin writes are logged in `super_admin_audit_logs`.

## Apply the migration (after G approves)

Do this only on the approved Supabase project, after G says the change can go live.

1. Open the Supabase SQL editor, or use the CLI against the approved project.
2. Run `supabase/migrations/202612240010_super_admin_console.sql`.
3. Confirm the new objects exist:

```sql
select proname
from pg_proc
where proname like 'super_admin_%'
   or proname = 'require_super_admin';

select relname, relrowsecurity
from pg_class
where relname = 'super_admin_audit_logs';
```

4. Confirm a non-super-admin cannot execute the RPCs, and a Super Admin can:

```sql
select public.super_admin_list_tenants();
```

The first Super Admin profile is still created with `docs/initial-super-admin-bootstrap.md`.

## Deploy `super-admin-users` (after G approves)

Do this only after G approves going live.

```bash
supabase functions deploy super-admin-users
```

The function uses the project’s built-in secrets:

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`

Optional: set `ALLIDESK_APP_URL` to the app origin so invite and reset emails can redirect back to AlliDesk, for example `https://app.allidesk.co.za`.

If Auth invitation or reset email is not configured, the function still creates or attaches the staff login when possible and returns a clear status. The recovery link is not shown in the Super Admin screen.

## Onboard a new practice

Example using fictional details for G’s wife’s practice:

1. Sign in as Super Admin.
2. Open **Super Admin** in the sidebar.
3. Click **New Practice**.
4. Enter fictional setup details, for example:
   - Practice name: `Example Family Therapy`
   - Trading name: `Example Family Therapy`
   - Primary contact: `Practice Owner`
   - Contact email: `owner@example-family-therapy.test`
   - Plan: `Starter` or `Professional`
5. Create the practice. AlliDesk adds:
   - tenant shell in trial
   - draft practice profile
   - default billing settings
   - main location
   - `Africa/Johannesburg` timezone
6. Open the practice, then **Users & access**.
7. Click **Add / Invite User** and add the practice admin, then therapists, reception, or finance as needed.
8. If a staff member is locked out, use **Send Password Reset**.
9. Use **Setup & health** to check practice email, services, billing settings, staff counts, and pending/failed queues.
10. Use **Support activity** to confirm the create, invite, role, status, and reset actions were logged.

The practice admin then completes remaining setup in the tenant workspace: practice profile, services and pricing, banking, and branding.

## How to try this on a preview

1. Wait for G to approve applying the migration and deploying `super-admin-users` on the preview/staging Supabase project. Until then, the Super Admin screen will load but live practice actions will fail.
2. Sign in with a fictional Super Admin login.
3. Confirm **Super Admin** appears in the sidebar.
4. Create a fictional practice and invite a fictional staff email such as `admin@example-family-therapy.test`.
5. Sign in as a fictional non-super-admin and open `/super-admin`. Confirm access is blocked.
6. Confirm Super Admin screens show counts and setup flags only, with no patient names or clinical content.

## What still needs G’s approval before going live

1. Apply `supabase/migrations/202612240010_super_admin_console.sql` to the approved Supabase project.
2. Deploy the `super-admin-users` Edge Function.
3. Confirm Auth invitation and password-reset emails are configured, and add the app origin as a Redirect URL if invite/reset links should return to AlliDesk.
4. Optionally set `ALLIDESK_APP_URL` on the Edge Function.
5. Try the flow on a preview with fictional data before production.

This work does not change Vercel environment variables, domains, or DNS.
