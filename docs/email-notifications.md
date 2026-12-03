# Email notifications

This is phase 1 and 2 of practice email. It queues appointment messages on the existing workflow outbox and sends them with Resend. It does not send WhatsApp or SMS.

Nothing in this change has been applied to the live database, and no real email is sent from the app itself. The worker only calls Resend when `RESEND_API_KEY` is present on the Supabase function. Without that key it renders the message, writes it to the function log, and marks the request `dry_run`.

## What a practice receives

The From address is always `notifications@allidesk.co.za`. The display name is the practice trading name (then the legal name, then the patient-facing name). Reply-To is `practice_profiles.main_email`, or the booking location `contact_email`, or the main location contact email.

Patient email is required before an appointment can be scheduled or confirmed. For a child or teen, a parent, guardian, or billing-contact email is enough. The booking screen and the patient screen say so when it is missing. Draft appointments can still be saved without an email.

Messages include the practice name, the patient's preferred name, the date and time in the practice time zone, the therapist, the location and mode, and the Patient Link `https://allidesk.co.za/p/{public_identifier}` when that identifier is safe to print. If intake is still required, the message asks the person to complete onboarding. Emails do not include clinical notes, ID numbers, one-time passwords, or link tokens.

## What is queued

Saving a booking as scheduled or confirmed writes a `booking_confirmed` outbox event and a reminder job for 24 hours before the start (or the practice's chosen offset). Changing the time writes `booking_rescheduled`, cancels the old reminder, and schedules a new one. Cancelling writes `booking_cancelled` and cancels the reminder. A reminder inside the offset window is not scheduled, because the confirmation already covers it. If a message is blocked because the email address is missing, adding the address later does not send that same message. Save the appointment again after the address is on the patient or guardian.

These events use idempotency keys that start with `email-v1:`. The worker claims only those keys. Older pending outbox rows stay untouched.

Issuing an invoice (the first time `issued_at` is set) queues an invoice email and a late-payment job for 3 days after the due date, then every 14 days while the balance is above zero. Both timings are practice settings. Statement wording is seeded, but nothing creates a statement email until a later phase inserts a `statement_available` event.

## Try the booking rule on the preview

Sign in with a fictional practice account, for example `gostratgroup+allidesk-admin-a@gmail.com` or `gostratgroup+allidesk-reception-a@gmail.com`. Use only fictional patients.

1. Open Bookings and start a new appointment.
2. Create a patient with no email and try to save. The form should stop you and explain that a child or teen can use a parent or guardian email.
3. Add a parent or guardian email, save the patient, and save the appointment. That should succeed.
4. Open an adult patient with no email and try to schedule them. The same message should appear until their own email is saved.
5. Open Practice, then Communication Templates. After the migration is applied, the email switches and the 24 hour / 3 day / 14 day timings can be changed there. Until then the page explains that the settings table is not available yet. That page does not send email.

The preview will not deliver mail until the steps below are done. A booked appointment on the preview only stores the booking.

## What G must approve before this can go live

Do these in order. Do not put `RESEND_API_KEY` in a `VITE_` variable. The Vite app must never see it.

1. Create the Resend account and confirm `notifications@allidesk.co.za` is the sender.
2. Add the Resend DNS records for `allidesk.co.za` in Vercel DNS. Resend will show the exact records. They are usually:
   - an SPF TXT record that includes Resend
   - DKIM CNAMEs that Resend generates
   - a DMARC TXT record if the domain does not already have one
   Leave the existing website records in place. This repository does not change DNS.
3. Apply `supabase/migrations/202607190001_email_notifications_phase1.sql` to the Supabase project. That creates the email settings, seeds the templates, and adds the booking and invoice triggers. It also tries to enable `pg_cron` and `pg_net`.
4. Supabase Pro is the practical place to run this. `pg_cron` is not available on the free plan, and the worker needs a reliable schedule. If the extensions cannot be created, the migration still keeps the tables and prints a notice. Schedule the worker after the project is upgraded.
5. Deploy the edge function with platform JWT checks turned off. The schedule uses `NOTIFICATIONS_WORKER_SECRET`, which is not a Supabase user token. The function rejects every request that does not carry that secret.

```bash
supabase functions deploy notifications-worker --no-verify-jwt
```

Set these function secrets, not Vercel env vars:
   - `RESEND_API_KEY`
   - `NOTIFICATIONS_WORKER_SECRET` (a long random string used only by the schedule)
   Supabase injects `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` for the function. Do not copy the service role key into the cron job.
6. In Supabase Vault, create:
   - `notifications_worker_url` = `https://<project-ref>.supabase.co/functions/v1/notifications-worker`
   - `notifications_worker_secret` = the same value as `NOTIFICATIONS_WORKER_SECRET`
   The cron job runs every 5 minutes. Until both secrets exist, the job returns without calling anything. The URL must be that function URL. The migration will not post to any other host.
7. If the migration could not schedule the job because the extensions were missing, enable `pg_cron` and `pg_net` and run the migration again, or run the `cron.schedule('allidesk-notifications-worker', ...)` statement from the bottom of the migration.
8. Send one dry run first: deploy the function without `RESEND_API_KEY`, book a fictional appointment, invoke the function with the worker secret, and read the function log. The communication request should be `sent` with delivery status `dry_run`. Then add the Resend key and repeat with a fictional inbox you control.

Example invoke, after the secret exists:

```bash
curl -X POST "$NOTIFICATIONS_WORKER_URL" \
  -H "Authorization: Bearer $NOTIFICATIONS_WORKER_SECRET" \
  -H "Content-Type: application/json" \
  -d '{"source":"manual"}'
```

The response counts how many events were claimed. It does not include the message body. The plain-text render is only in the function log during a dry run.

## Local checks

```bash
npm test
npm run build
```

`npm test` checks the email layout, the booking email rule, the practice time zone, and the reminder keys. It does not call Resend or Supabase.
