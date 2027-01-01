# Email notifications

This covers practice email for bookings, Patient Link verification codes, invoices, and late-payment reminders. Messages are sent with Resend. It does not send WhatsApp or SMS.

Nothing in this change has been applied to the live database, and no real email is sent from the app itself. The worker and the Patient Link verification function only call Resend when `RESEND_API_KEY` is present. Without that key they render the message, write it to the function log, and continue in dry-run mode.

This work stacks on the booking-email pull request. Apply that earlier migration first.

## Practice onboarding and staff emails

Practice onboarding invites, onboarding reminders, and staff invites use the AlliDesk logo in the navy header. The image is the PNG at `https://allidesk.co.za/email/allidesk-logo.png`. Set `ALLIDESK_EMAIL_LOGO_URL` only when that file is hosted somewhere else. If a mailbox blocks images, the alt text still reads AlliDesk. The HTML uses a **Finish setting up** or **Accept invite** button, with a smaller "or copy this link" line under it. The plain-text part still starts with the AlliDesk name and includes the full URL.

Patient emails sent for a practice use the practice as the header. If `practice_branding.logo_url` is a storage path, the worker downloads the file from the private `practice-assets` bucket and attaches it inline so Outlook and Gmail can show it without fetching a signed URL. An existing `https://` logo URL is used as-is. The image has explicit width, height, and alt text set to the practice name, and the practice name is also printed under the logo if the image is blocked. If there is no usable logo, the header shows the practice trading name, or the legal name when no trading name is stored. The header band, headings, and buttons use `practice_branding.primary_colour` when that value is a hex colour, otherwise the AlliDesk navy. Button and header text switch between white and dark grey so light or dark brand colours stay readable. The outer background is a light tint of the primary or secondary colour, or a neutral grey. Body text is dark grey, not AlliDesk navy. The footer says **Powered by AlliDesk** as a link to `https://allidesk.co.za`, then **Reply to this email to reach the practice.** Plain-text patient emails start with the practice name and end with **Powered by AlliDesk**. Practice-facing AlliDesk emails keep the navy and orange AlliDesk layout.

## What a practice receives

The From address is always `notifications@allidesk.co.za`. The display name is the practice trading name (then the legal name, then the patient-facing name). Reply-To is `practice_profiles.main_email`, or the booking location `contact_email`, or the main location contact email.

Patient email is optional. The patient and booking forms always show the email field and encourage it because confirmations and reminders need an address. A booking can still be saved when no email is stored. If a message has no recipient, sending is skipped and the booking or invoice is not blocked.

Booking messages include the practice name, the patient's preferred name with the first letter capitalised for display, the date and time in the practice time zone, the therapist, the location and mode, and a **View appointment** button to the Patient Link `https://allidesk.co.za/p/{public_identifier}`. If that patient has no Patient Link yet, the worker creates one with a hashed credential and an access grant, using the same verification-code flow as the rest of Patient Link. If intake is still required, the booking email also includes **Complete your details before your visit**, which opens the same Patient Link so the person can verify and fill in their details. If no Patient Link URL can be created, the email leaves out the appointment sentence instead of printing it with nothing after it. Booking emails do not include clinical notes, ID numbers, one-time passwords, or link tokens.

## Patient Link verification codes

Opening a Patient Link still asks for a 6-digit code. The Patient Link page now calls the `patient-link-verification` Edge Function.

That function:

1. Generates the code in memory.
2. Asks the database to hash it, store only the hash, and cancel any older unused codes for that link.
3. Emails the code immediately in the navy and orange AlliDesk layout, with the expiry time.
4. Returns the challenge id to the page. It never returns the code, and it never stores the plaintext code.

The email goes to the access-grant contact when that person has an email, otherwise the patient email, otherwise a parent, guardian, or billing contact. The message does not include clinical notes, ID numbers, or the Patient Link token. If no email is available, the function skips sending and does not raise an error to the booking or finance screens.

Requests are limited to one accepted code per link every 60 seconds, 5 accepted codes per link per hour, and 8 requests per IP per hour. The page tells the person when a code was sent and when they need to wait.

If the Edge Function is not deployed yet, requesting a code will fail. The old public database function no longer creates a code that nobody can send.

## Invoices and late-payment reminders

Issuing an invoice queues an invoice email. The worker uses an existing invoice PDF in `generated-documents` when one is already stored. If none exists, it builds the same invoice PDF as the finance screen from the invoice, party snapshot, issuer snapshot, and line items, saves it as `document_category = 'invoice_pdf'`, and attaches it to the email.

A late-payment reminder is scheduled for 3 days after the due date, then every 14 days while `balance_due` is above zero. Those timings are practice settings. Reminder emails also attach the invoice PDF.

Each worker run first marks past-due unpaid invoices as overdue (`overdue_since` and `collection_status`) and cancels scheduled late-payment reminders once the invoice is paid, voided, cancelled, or written off. It also schedules a first reminder if an unpaid issued invoice does not already have one.

The phase 3 migration is additive. It does not drop or rewrite invoice workflow event types already present on main.

Statement wording is seeded, but nothing creates a statement email until a later phase inserts a `statement_available` event.

## What is queued

Saving a booking as scheduled or confirmed writes a `booking_confirmed` outbox event and a reminder job for 24 hours before the start (or the practice's chosen offset). Changing the time writes `booking_rescheduled`, cancels the old reminder, and schedules a new one. Cancelling writes `booking_cancelled` and cancels the reminder. A reminder inside the offset window is not scheduled, because the confirmation already covers it. If a message is skipped because the email address is missing, adding the address later does not send that same message. Save the appointment again after the address is on the patient or guardian.

These events use idempotency keys that start with `email-v1:`. The worker claims only those keys. Older pending outbox rows stay untouched.

## Try this on the preview

Sign in with a fictional practice account, for example `gostratgroup+allidesk-admin-a@gmail.com` or `gostratgroup+allidesk-reception-a@gmail.com`. Use only fictional patients.

1. Open Bookings and start a new appointment.
2. Create a patient with no email and save. The form should keep the email field visible, encourage an address for confirmations and reminders, and still save the patient and appointment.
3. If an email is typed, it must be a valid address. A blank email is allowed.
4. Open an adult patient with no email. The patient form should still save, and the helper text should stay visible.
5. Open Practice, then Communication Templates. After the migrations are applied, the email switches and the 24 hour / 3 day / 14 day timings can be changed there. Until then the page explains that the settings table is not available yet. That page does not send email.
6. After the verification function is deployed, open a fictional Patient Link and request a code. The page should say the code was sent by email. Requesting again immediately should ask you to wait. Without `RESEND_API_KEY`, the function log contains the dry-run code so a tester can finish verification with fictional data.
7. Issue a fictional invoice. After the worker runs, the invoice email is queued and the PDF is stored under generated documents.

The preview will not deliver mail until the steps below are done. A booked appointment or issued invoice on the preview only stores the record.

## What G must approve before this can go live

Do these in order. Do not put `RESEND_API_KEY` in a `VITE_` variable. The Vite app must never see it.

1. Create the Resend account and confirm `notifications@allidesk.co.za` is the sender.
2. Add the Resend DNS records for `allidesk.co.za` in Vercel DNS. Resend will show the exact records. They are usually:
   - an SPF TXT record that includes Resend
   - DKIM CNAMEs that Resend generates
   - a DMARC TXT record if the domain does not already have one
   Leave the existing website records in place. This repository does not change DNS.
3. Apply `supabase/migrations/20261229210001_email_notifications_phase1.sql`, then `supabase/migrations/20261229210002_email_notifications_phase3.sql`, then `supabase/migrations/20270101140000_patient_email_links_branding_intake.sql`. The second file adds verification-code rate limits, overdue maintenance, and invoice PDF storage helpers. The third file lets the worker create a Patient Link when a booking email needs one, and adds the Patient Link intake form. It does not remove invoice workflow event types.
4. `pg_cron` is available on Supabase plans, including the free plan. The worker schedule uses `pg_cron`, `pg_net`, and the Vault entries below. If the extensions cannot be created, the first migration still keeps the tables and prints a notice.
5. Deploy both edge functions. The worker uses platform JWT checks turned off because the schedule uses `NOTIFICATIONS_WORKER_SECRET`. The Patient Link function can keep JWT checks on, because the page sends the public anon key.

```bash
supabase functions deploy notifications-worker --no-verify-jwt
supabase functions deploy patient-link-verification
```

Set these function secrets, not Vercel env vars:
   - `RESEND_API_KEY`
   - `NOTIFICATIONS_WORKER_SECRET` (a long random string used only by the schedule)
   Supabase injects `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` for the functions. Do not copy the service role key into the cron job or the website.
6. In Supabase Vault, create:
   - `notifications_worker_url` = `https://<project-ref>.supabase.co/functions/v1/notifications-worker`
   - `notifications_worker_secret` = the same value as `NOTIFICATIONS_WORKER_SECRET`
   The cron job runs every 5 minutes. Until both secrets exist, the job returns without calling anything. The URL must be that function URL. The migration will not post to any other host.
7. If the first migration could not schedule the job because the extensions were missing, enable `pg_cron` and `pg_net` and run the `cron.schedule('allidesk-notifications-worker', ...)` statement from the bottom of the first migration.
8. Send one dry run first: deploy the functions without `RESEND_API_KEY`, request a fictional Patient Link code, issue a fictional invoice, invoke the worker with the worker secret, and read the function logs. Then add the Resend key and repeat with a fictional inbox you control.

Example worker invoke, after the secret exists:

```bash
curl -X POST "$NOTIFICATIONS_WORKER_URL" \
  -H "Authorization: Bearer $NOTIFICATIONS_WORKER_SECRET" \
  -H "Content-Type: application/json" \
  -d '{"source":"manual"}'
```

The worker response counts how many events were claimed. It does not include the message body. During a dry run, the plain-text render is only in the function log. The verification dry-run log also includes the code so a tester can complete Patient Link access without sending mail.

## Local checks

```bash
npm test
npm run build
```

`npm test` checks the email layout, the optional email rule, the practice time zone, the reminder keys, the verification email, and the invoice PDF bytes. It does not call Resend or Supabase.
