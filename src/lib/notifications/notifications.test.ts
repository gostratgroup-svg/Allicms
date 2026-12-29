import assert from 'node:assert/strict'
import test from 'node:test'
import {
  PATIENT_EMAIL_HELPER_TEXT,
  resolveInvoiceRecipient,
  resolveNotificationRecipient,
} from './bookingContact.ts'
import { fromHeader, renderBrandedEmail } from './emailLayout.ts'
import {
  appointmentEpoch,
  bookingNotificationKey,
  eventStartEpoch,
  formatAppointmentWhen,
  nextPaymentDueJobKey,
  patientLinkUrl,
  reminderJobKey,
  reminderSendAt,
} from './templates.ts'

test('patient email is optional and the helper text encourages confirmations', () => {
  assert.match(PATIENT_EMAIL_HELPER_TEXT, /optional/i)
  assert.match(PATIENT_EMAIL_HELPER_TEXT, /confirmations and reminders/i)
  assert.equal(resolveNotificationRecipient({ email: '', patientType: 'adult' }, []).email, null)
})

test('a child can use a guardian or billing email', () => {
  assert.equal(resolveNotificationRecipient({ email: '  ', patientType: 'child' }, [{ id: 'party-1', email: 'parent@example.com', relationship: 'parent_guardian' }]).email, 'parent@example.com')
  assert.equal(resolveNotificationRecipient({ email: null, patientType: 'teen' }, [{ id: 'party-2', email: 'accounts@example.com', isBillingContact: true }]).email, 'accounts@example.com')
  assert.equal(resolveNotificationRecipient({ email: null, patientType: 'child' }, [{ email: 'friend@example.com', relationship: 'friend' }]).email, null)
})

test('booking mail goes to the patient, and a child falls back to the guardian', () => {
  assert.equal(resolveNotificationRecipient({ email: 'patient@example.com', patientType: 'child' }, []).email, 'patient@example.com')
  const guardian = resolveNotificationRecipient(
    { email: '', patientType: 'teen' },
    [{ id: 'party-1', email: 'guardian@example.com', isPrimary: true }],
  )
  assert.deepEqual(guardian, {
    email: 'guardian@example.com',
    recipientType: 'responsible_party',
    responsiblePartyId: 'party-1',
  })
})

test('invoice mail prefers the billing contact', () => {
  const recipient = resolveInvoiceRecipient(
    { email: 'patient@example.com', patientType: 'adult' },
    [{ id: 'bill-1', email: 'billing@example.com', isBillingContact: true }],
  )
  assert.equal(recipient.email, 'billing@example.com')
  assert.equal(recipient.responsiblePartyId, 'bill-1')
})

test('branded email keeps the AlliDesk colours and escapes untrusted text', () => {
  const rendered = renderBrandedEmail({
    kind: 'booking_confirmed',
    practiceName: 'Example Practice',
    merge: {
      patient_preferred_name: '<script>alert(1)</script>',
      practice_name: 'Example Practice',
      appointment_date: 'Wednesday, 15 July 2026',
      appointment_time: '09:30',
      therapist_name: 'Therapist A',
      location_name: 'Main rooms',
      appointment_mode: 'In person',
      patient_link_url: 'https://allidesk.co.za/p/publicid1',
      intake_prompt: 'Please complete your intake and onboarding details before the appointment.',
      id_number: '8001015009087',
      otp: '123456',
      clinical_note: 'private note',
    },
  })

  assert.match(rendered.html, /AlliDesk/)
  assert.match(rendered.html, /#23176F/i)
  assert.match(rendered.html, /#FF8247/i)
  assert.match(rendered.text, /AlliDesk/)
  assert.match(rendered.text, /Example Practice/)
  assert.match(rendered.html, /&lt;script&gt;/)
  assert.equal(rendered.html.includes('8001015009087'), false)
  assert.equal(rendered.text.includes('123456'), false)
  assert.equal(rendered.text.includes('private note'), false)
  assert.equal(rendered.html.includes('{{'), false)
})

test('reschedule and reminder copy stays non-clinical', () => {
  const rescheduled = renderBrandedEmail({
    kind: 'booking_rescheduled',
    practiceName: 'Example Practice',
    merge: {
      patient_preferred_name: 'Alex',
      notice: 'This appointment was moved to a new time.',
      appointment_date: 'Thursday, 16 July 2026',
      appointment_time: '11:00',
    },
  })
  assert.equal(rescheduled.subject, 'Your appointment has been rescheduled')
  assert.match(rescheduled.text, /moved to a new time/)

  const reminder = renderBrandedEmail({
    kind: 'appointment_reminder',
    practiceName: 'Example Practice',
    merge: { patient_preferred_name: 'Alex', appointment_date: 'Thursday, 16 July 2026', appointment_time: '11:00' },
  })
  assert.match(reminder.subject, /Reminder/)
  assert.match(reminder.text, /reminder/i)
})

test('patient link urls accept only the public identifier', () => {
  assert.equal(patientLinkUrl('abc_def-12'), 'https://allidesk.co.za/p/abc_def-12')
  assert.equal(patientLinkUrl('../token'), '')
  assert.equal(patientLinkUrl('otp-token'), '')
  assert.equal(patientLinkUrl('short'), '')
  assert.equal(patientLinkUrl('has space1'), '')
})

test('appointment time uses the practice timezone', () => {
  const when = formatAppointmentWhen('2026-03-15T07:30:00.000Z', 'Africa/Johannesburg')
  assert.match(when.date, /15/)
  assert.match(when.date, /2026/)
  assert.match(when.time, /09:30/)
  assert.equal(when.time.includes('07:30'), false)
})

test('reminder jobs are skipped inside the offset window and keys stay stable', () => {
  const start = '2026-07-01T09:00:00.000Z'
  const now = new Date('2026-07-01T08:00:00.000Z')
  assert.equal(reminderSendAt(start, 24, now), null)
  const earlier = reminderSendAt(start, 24, new Date('2026-06-30T08:00:00.000Z'))
  assert.equal(earlier?.toISOString(), '2026-06-30T09:00:00.000Z')

  const epoch = appointmentEpoch(start)
  assert.equal(bookingNotificationKey('booking_confirmed', '11111111-1111-1111-1111-111111111111', start), `email-v1:booking_confirmed:11111111-1111-1111-1111-111111111111:${epoch}`)
  const reminderKey = reminderJobKey('11111111-1111-1111-1111-111111111111', start)
  assert.equal(eventStartEpoch(reminderKey ?? ''), epoch)
  assert.equal(nextPaymentDueJobKey('22222222-2222-2222-2222-222222222222', 'email-v1:payment_due:22222222-2222-2222-2222-222222222222:1'), 'email-v1:payment_due:22222222-2222-2222-2222-222222222222:2')
})

test('from address uses the practice name and the shared notifications mailbox', () => {
  assert.equal(fromHeader('River Practice'), 'River Practice <notifications@allidesk.co.za>')
  assert.equal(fromHeader('Bad <name>'), 'Bad name <notifications@allidesk.co.za>')
})

test('verification emails show the code and expiry without clinical details', () => {
  const rendered = renderBrandedEmail({
    kind: 'patient_link_verification',
    practiceName: 'Example Practice',
    merge: {
      practice_name: 'Example Practice',
      verification_code: '654321',
      code_expires_at: '24 December 2026, 10:15',
      id_number: '8001015009087',
      clinical_note: 'private note',
      patient_link_url: 'https://allidesk.co.za/p/publicid1',
    },
  })

  assert.match(rendered.subject, /verification code/i)
  assert.match(rendered.html, /#23176F/i)
  assert.match(rendered.html, /#FF8247/i)
  assert.match(rendered.html, /654321/)
  assert.match(rendered.text, /654321/)
  assert.match(rendered.text, /24 December 2026, 10:15/)
  assert.equal(rendered.html.includes('8001015009087'), false)
  assert.equal(rendered.text.includes('private note'), false)
  assert.equal(rendered.html.includes('Open Patient Link'), false)
})

test('invoice emails mention the attached PDF', () => {
  const rendered = renderBrandedEmail({
    kind: 'invoice_available',
    practiceName: 'Example Practice',
    merge: {
      patient_preferred_name: 'Alex',
      invoice_number: 'INV-1001',
      amount_due: 'R 850.00',
      due_date: '8 July 2026',
    },
  })
  assert.match(rendered.text, /invoice PDF is attached/)
})
