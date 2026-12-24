# AlliDesk password recovery and security hardening

This note covers the Forgot Password / Change Password flow and the security-hardening migration in this change. The migration file is in the repository only. It has not been applied to any live Supabase project.

Fictional test data only. Do not use real patient or staff personal information (POPIA).

## What changed

- Signed-out visitors can no longer call four internal workflow functions once the migration is applied.
- Eight database functions now have a fixed `search_path`.
- Future functions in schema `public` will not be executable by `PUBLIC` or `anon` by default.
- The login screen can send a password-reset email.
- `/reset-password` lets a user choose a new password from that email link.
- Settings → Password & Security lets a signed-in user change their own password.

## Supabase Auth Redirect URLs to add

G needs to add these Redirect URLs in the Supabase Auth dashboard before Forgot Password can complete on each environment:

- `https://allidesk.co.za/reset-password`
- `https://allicms.vercel.app/reset-password`
- Local development: `http://127.0.0.1:5173/reset-password`

If a Vercel preview URL is used for testing, also add that preview origin plus `/reset-password`.

Site URL can stay as the current app origin. The reset email uses `redirectTo` of `{origin}/reset-password`.

## Dashboard toggles for G to approve

These are dashboard settings, not code changes. This pull request does not change them.

1. **Disable public sign-up** so strangers cannot create AlliDesk accounts.
2. **Enable leaked-password protection** when the project is on Supabase Pro.

Also confirm password-recovery emails are enabled and that the reset-password email template is acceptable.

## How to test Forgot Password on a preview

Use a fictional test login only, for example `gostratgroup+allidesk-admin-a@gmail.com`.

1. Open the preview sign-in screen.
2. Click **Forgot Password**.
3. Enter the fictional test email and submit.
4. Confirm the screen always shows the same generic message, whether or not the email exists.
5. Open the reset email and follow the link to `/reset-password`.
6. Choose a strong new password, confirm it, and save.
7. Sign in with the new password.

Until the Redirect URLs above are added, the email link may fail even if the rest of the screen works.

Change Password can be tested after signing in: open **Settings**, use **Password & Security**, enter the current password and a new password, then sign out and sign back in.

## What still needs G's approval before going live

1. Apply `supabase/migrations/202612240001_security_hardening_workflow_and_search_path.sql` to the approved Supabase project.
2. Add the Redirect URLs listed above.
3. Approve and set the two dashboard toggles: disable public sign-up, and enable leaked-password protection on Pro.
4. Confirm this change on a preview with a fictional login before production.

This work does not change Vercel environment variables, domains, or DNS.
