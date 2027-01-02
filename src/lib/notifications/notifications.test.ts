import assert from 'node:assert/strict'
import test from 'node:test'
import {
  PATIENT_EMAIL_HELPER_TEXT,
  resolveInvoiceRecipient,
  resolveNotificationRecipient,
} from './bookingContact.ts'
import {
  defaultBookingContactIds,
  listBookingProfileContacts,
  readBookingNotificationRecipients,
  selectedBookingRecipients,
  writeBookingNotificationRecipients,
} from '../bookingNotificationContacts.ts'
import {
  DEFAULT_ALLIDESK_EMAIL_LOGO_URL,
  allideskEmailLogoUrl,
  fromHeader,
  renderBrandedEmail,
} from './emailLayout.ts'
import {
  appointmentEpoch,
  bookingNotificationKey,
  displayPersonName,
  eventStartEpoch,
  formatAppointmentWhen,
  nextPaymentDueJobKey,
  patientLinkUrl,
  patientNeedsOnboarding,
  reminderJobKey,
  reminderSendAt,
} from './templates.ts'
import {
  contrastingTextColour,
  outerBackgroundColour,
  readableBrandAccent,
  stripPatientLinkCopy,
} from './emailLayout.ts'
import { downloadPracticeEmailLogo, safeHttpsUrl, safePracticeLogoPath } from './practiceEmailBranding.ts'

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

test('booking contact picker lists the patient and profile contacts, and pre-ticks the default recipient', () => {
  const contacts = listBookingProfileContacts({
    patient: { id: 'pat-1', first_name: 'Ami', last_name: 'Cole', email: 'ami@example.test', phone: '0820001001', patient_type: 'child' },
    responsibleParties: [
      { id: 'rp-1', patient_id: 'pat-1', full_name: 'Naledi Cole', relationship_to_patient: 'parent_guardian', email: 'naledi@example.test', phone: '0820001002', is_primary: true, is_billing_contact: true },
      { id: 'rp-2', patient_id: 'pat-1', full_name: 'Thabo Cole', relationship_to_patient: 'father', email: 'thabo@example.test', phone: '0820001003' },
    ],
    emergencyContacts: [
      { id: 'em-1', patient_id: 'pat-1', full_name: 'School office', relationship_to_patient: 'school', email: null, phone: '0210001111' },
    ],
  })
  assert.equal(contacts.length, 4)
  assert.equal(contacts[0]?.role, 'Patient')
  assert.match(contacts[1]?.role ?? '', /Responsible for the account/)
  assert.deepEqual(defaultBookingContactIds({ id: 'pat-1', email: 'ami@example.test', patient_type: 'child' }, contacts), ['patient:pat-1'])
  const saved = writeBookingNotificationRecipients({}, selectedBookingRecipients(contacts, ['patient:pat-1', 'party:rp-1']))
  assert.deepEqual(readBookingNotificationRecipients(saved).map((item) => item.email), ['ami@example.test', 'naledi@example.test'])
})

test('invoice mail prefers the billing contact', () => {
  const recipient = resolveInvoiceRecipient(
    { email: 'patient@example.com', patientType: 'adult' },
    [{ id: 'bill-1', email: 'billing@example.com', isBillingContact: true }],
  )
  assert.equal(recipient.email, 'billing@example.com')
  assert.equal(recipient.responsiblePartyId, 'bill-1')
})

test('patient booking email escapes untrusted text and uses readable neutrals', () => {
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

  assert.match(rendered.html, /Example Practice/)
  assert.match(rendered.html, /#1f2937/i)
  assert.equal(rendered.html.includes('#FF8247'), false)
  assert.match(rendered.text, /^Example Practice\n/)
  assert.match(rendered.text, /Example Practice/)
  assert.match(rendered.html, /&lt;script&gt;/)
  assert.equal(rendered.html.includes('8001015009087'), false)
  assert.equal(rendered.text.includes('123456'), false)
  assert.equal(rendered.text.includes('private note'), false)
  assert.equal(rendered.html.includes('{{'), false)
  assert.equal(rendered.html.includes('<img'), false)
  assert.match(rendered.html, /Powered by AlliDesk/)
  assert.match(rendered.html, /href="https:\/\/allidesk\.co\.za"/)
  assert.match(rendered.html, /Reply to this email to reach the practice/)
  assert.match(rendered.html, /View appointment/)
  assert.match(rendered.text, /Powered by AlliDesk$/)
  assert.equal(rendered.html.includes('Sent for Example Practice via AlliDesk'), false)
  assert.equal(rendered.html.includes('You can view the appointment here:'), false)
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
  assert.equal(patientLinkUrl('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'), 'https://allidesk.co.za/p/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')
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
  assert.match(rendered.html, /#1f2937/i)
  assert.match(rendered.html, /Example Practice/)
  assert.equal(rendered.html.includes('<img'), false)
  assert.match(rendered.html, /Powered by AlliDesk/)
  assert.match(rendered.text, /^Example Practice\n/)
  assert.match(rendered.text, /Powered by AlliDesk$/)
  assert.match(rendered.html, /654321/)
  assert.match(rendered.text, /654321/)
  assert.match(rendered.text, /24 December 2026, 10:15/)
  assert.equal(rendered.html.includes('8001015009087'), false)
  assert.equal(rendered.text.includes('private note'), false)
  assert.equal(rendered.html.includes('Open Patient Link'), false)
})

test('Patient Link emails keep the link available without a 30-day limit', () => {
  const rendered = renderBrandedEmail({
    kind: 'patient_link_resent',
    practiceName: 'Example Practice',
    merge: {
      patient_preferred_name: 'Ami',
      practice_name: 'Example Practice',
      patient_link_url: 'https://allidesk.co.za/p/publicid1',
    },
  })
  assert.match(rendered.text, /stays available while you are a patient of the practice/)
  assert.equal(rendered.text.includes('30 days'), false)
  assert.equal(rendered.html.includes('30 days'), false)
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
  assert.equal(rendered.html.includes('<img'), false)
  assert.match(rendered.html, /Powered by AlliDesk/)
})

test('practice onboarding emails show the AlliDesk logo and keep a plain-text version', () => {
  const token = 'a'.repeat(64)
  const rendered = renderBrandedEmail({
    kind: 'practice_onboarding_invite',
    practiceName: 'Willow Creek Therapy',
    merge: {
      contact_name: 'Jordan Hale',
      practice_name: 'Willow Creek Therapy',
      onboarding_url: `https://allidesk.co.za/onboarding/${token}`,
    },
  })

  assert.equal(rendered.subject, 'Finish setting up your AlliDesk practice')
  assert.match(rendered.html, /<img src="https:\/\/allidesk\.co\.za\/email\/allidesk-logo\.png" alt="AlliDesk" width="160" height="41"/)
  assert.match(rendered.html, /alt="AlliDesk"/)
  assert.match(rendered.html, /Jordan Hale/)
  assert.match(rendered.html, /Willow Creek Therapy/)
  assert.match(rendered.html, />Finish setting up</)
  assert.match(rendered.html, /or copy this link/)
  assert.match(rendered.html, /https:\/\/allidesk\.co\.za\/onboarding\/a{64}/)
  assert.match(rendered.text, /^AlliDesk\nFinish practice details/)
  assert.match(rendered.text, /https:\/\/allidesk\.co\.za\/onboarding\/a{64}/)
  assert.equal(rendered.text.includes('<img'), false)
  assert.equal(rendered.html.includes('{{'), false)
})

test('login ready email confirms the password was set and never includes the password', () => {
  const rendered = renderBrandedEmail({
    kind: 'practice_login_ready',
    practiceName: 'Harbour Kids Therapy',
    merge: {
      contact_name: 'Lebo Mokoena',
      practice_name: 'Harbour Kids Therapy',
      login_url: 'https://allidesk.co.za/',
      password: 'HarbourKids1',
    },
  })

  assert.equal(rendered.subject, 'Your AlliDesk login is ready')
  assert.match(rendered.html, /allidesk-logo\.png/)
  assert.match(rendered.html, /Your password has been set/)
  assert.match(rendered.html, />Log in to AlliDesk</)
  assert.match(rendered.html, /https:\/\/allidesk\.co\.za\//)
  assert.match(rendered.html, /If this wasn&#39;t you, contact AlliDesk support/)
  assert.match(rendered.text, /Your AlliDesk login is ready/)
  assert.equal(rendered.html.includes('HarbourKids1'), false)
  assert.equal(rendered.text.includes('HarbourKids1'), false)
  assert.equal(rendered.html.includes('{{'), false)
})

test('practice reminder and staff invite emails also use the logo header', () => {
  const token = 'b'.repeat(64)
  const reminder = renderBrandedEmail({
    kind: 'practice_onboarding_reminder',
    practiceName: 'Willow Creek Therapy',
    merge: {
      contact_name: 'Jordan Hale',
      practice_name: 'Willow Creek Therapy',
      onboarding_url: `https://allidesk.co.za/onboarding/${token}`,
    },
  })
  const staff = renderBrandedEmail({
    kind: 'practice_staff_invite',
    practiceName: 'Willow Creek Therapy',
    merge: {
      contact_name: 'Sam Patel',
      practice_name: 'Willow Creek Therapy',
      staff_role: 'therapist',
      onboarding_url: `https://allidesk.co.za/staff-invite/${token}`,
    },
  })

  assert.match(reminder.html, /allidesk-logo\.png/)
  assert.match(reminder.html, />Finish setting up</)
  assert.match(staff.html, /allidesk-logo\.png/)
  assert.match(staff.html, />Accept invite</)
  assert.match(staff.html, /or copy this link/)
  assert.match(staff.html, /Sam Patel/)
  assert.match(reminder.text, /AlliDesk/)
  assert.match(staff.text, /AlliDesk/)
})

test('support ticket emails use the AlliDesk header and leave ticket text out', () => {
  const created = renderBrandedEmail({
    kind: 'support_ticket_created',
    practiceName: 'Oak & Ivy Therapy',
    merge: {
      contact_name: 'AlliDesk team',
      practice_name: 'Oak & Ivy Therapy',
      ticket_number: 'AD-1042',
      topic_label: 'Bookings and calendar',
      kind_label: "Something isn't working",
      urgency_label: 'Blocking my work',
      staff_name: 'Lebo Mokoena',
      help_url: 'https://allidesk.co.za/super-admin/tickets/ticket-oak-1',
    },
  })
  const replied = renderBrandedEmail({
    kind: 'support_ticket_replied',
    practiceName: 'Oak & Ivy Therapy',
    merge: {
      contact_name: 'Lebo Mokoena',
      practice_name: 'Oak & Ivy Therapy',
      ticket_number: 'AD-1042',
      help_url: 'https://allidesk.co.za/help/support/ticket-oak-1',
    },
  })

  assert.match(created.html, /allidesk-logo\.png/)
  assert.match(created.html, /AD-1042/)
  assert.match(created.html, /Lebo Mokoena/)
  assert.equal(created.html.includes('calendar colour'), false)
  assert.match(created.text, /^AlliDesk\nNew support ticket/)
  assert.match(replied.html, /allidesk-logo\.png/)
  assert.match(replied.html, /Ask AlliDesk/)
  assert.equal(replied.html.includes('Finish setting up'), false)
})

test('email logo url defaults to the public AlliDesk asset and accepts an https override', () => {
  const runtime = globalThis as { process?: { env?: Record<string, string | undefined> } }
  const previous = runtime.process?.env?.ALLIDESK_EMAIL_LOGO_URL
  try {
    if (runtime.process?.env) delete runtime.process.env.ALLIDESK_EMAIL_LOGO_URL
    assert.equal(allideskEmailLogoUrl(), DEFAULT_ALLIDESK_EMAIL_LOGO_URL)

    if (runtime.process?.env) runtime.process.env.ALLIDESK_EMAIL_LOGO_URL = 'https://cdn.example.com/allidesk-logo.png'
    assert.equal(allideskEmailLogoUrl(), 'https://cdn.example.com/allidesk-logo.png')
    const rendered = renderBrandedEmail({
      kind: 'practice_onboarding_invite',
      practiceName: 'Willow Creek Therapy',
      merge: {
        contact_name: 'Jordan Hale',
        practice_name: 'Willow Creek Therapy',
        onboarding_url: `https://allidesk.co.za/onboarding/${'c'.repeat(64)}`,
      },
    })
    assert.match(rendered.html, /https:\/\/cdn\.example\.com\/allidesk-logo\.png/)

    if (runtime.process?.env) runtime.process.env.ALLIDESK_EMAIL_LOGO_URL = 'javascript:alert(1)'
    assert.equal(allideskEmailLogoUrl(), DEFAULT_ALLIDESK_EMAIL_LOGO_URL)
  } finally {
    if (runtime.process?.env) {
      if (previous === undefined) delete runtime.process.env.ALLIDESK_EMAIL_LOGO_URL
      else runtime.process.env.ALLIDESK_EMAIL_LOGO_URL = previous
    }
  }
})

test('patient emails use the practice header, logo, and brand colour when provided', () => {
  const rendered = renderBrandedEmail({
    kind: 'booking_confirmed',
    practiceName: 'Willow Creek Therapy',
    branding: {
      headerName: 'Willow Creek Therapy',
      logoUrl: 'https://cdn.example.com/willow-creek-logo.png',
      primaryColour: '#0F6E56',
    },
    merge: {
      patient_preferred_name: 'Alex Rivera',
      practice_name: 'Willow Creek Therapy',
      appointment_date: 'Wednesday, 14 January 2027',
      appointment_time: '09:30',
      therapist_name: 'Morgan Ellis',
      location_name: 'Main rooms',
      appointment_mode: 'In person',
      patient_link_url: 'https://allidesk.co.za/p/willowdemo1',
    },
  })

  assert.match(rendered.html, /<img src="https:\/\/cdn\.example\.com\/willow-creek-logo\.png" alt="Willow Creek Therapy" width="160" height="48"/)
  assert.match(rendered.html, /#0F6E56/i)
  assert.equal(rendered.html.includes('allidesk-logo.png'), false)
  assert.equal(rendered.html.includes('#23176F'), false)
  assert.match(rendered.html, /Powered by AlliDesk/)
  assert.match(rendered.text, /^Willow Creek Therapy\nAppointment booked/)
  assert.match(rendered.text, /Powered by AlliDesk$/)
})

test('patient emails fall back to the practice name when no logo is set', () => {
  const rendered = renderBrandedEmail({
    kind: 'booking_confirmed',
    practiceName: 'Willow Creek Therapy',
    branding: { headerName: 'Willow Creek Therapy' },
    merge: {
      patient_preferred_name: 'Alex Rivera',
      practice_name: 'Willow Creek Therapy',
      appointment_date: 'Wednesday, 14 January 2027',
      appointment_time: '09:30',
    },
  })

  assert.match(rendered.html, />Willow Creek Therapy</)
  assert.equal(rendered.html.includes('<img'), false)
  assert.match(rendered.html, /#23176F/i)
})

test('booking emails capitalise the greeting, add onboarding, and omit dangling links', () => {
  const booked = renderBrandedEmail({
    kind: 'booking_confirmed',
    practiceName: 'Willow Creek Therapy',
    branding: {
      headerName: 'Willow Creek Therapy',
      logoUrl: 'https://cdn.example.com/willow-creek-logo.png',
      primaryColour: '#181818',
    },
    merge: {
      patient_preferred_name: 'charl',
      practice_name: 'Willow Creek Therapy',
      appointment_date: 'Wednesday, 14 January 2027',
      appointment_time: '09:30',
      therapist_name: 'Morgan Ellis',
      location_name: 'Main rooms',
      appointment_mode: 'In person',
      patient_link_url: 'https://allidesk.co.za/p/willowdemo1',
      patient_onboarding_url: 'https://allidesk.co.za/p/willowdemo1',
      intake_prompt: 'Complete your details before your visit.',
    },
  })
  assert.match(booked.html, /Hello Charl/)
  assert.match(booked.html, /Complete your details before your visit/)
  assert.match(booked.html, /View appointment/)
  assert.match(booked.html, /https:\/\/allidesk\.co\.za\/p\/willowdemo1/)
  assert.equal(booked.html.includes('You can view the appointment here:'), false)
  assert.match(booked.html, /#181818/i)
  assert.match(booked.html, /color:#ffffff/)

  const missingLink = renderBrandedEmail({
    kind: 'booking_confirmed',
    practiceName: 'Willow Creek Therapy',
    templateBody: 'Hello {{patient_preferred_name}},\n\nYou can view the appointment here:\n{{patient_link_url}}',
    merge: { patient_preferred_name: 'Alex' },
  })
  assert.equal(missingLink.html.includes('You can view the appointment here:'), false)
  assert.equal(missingLink.html.includes('View appointment'), false)
  assert.equal(missingLink.text.includes('You can view the appointment here:'), false)

  const invoiceMissing = renderBrandedEmail({
    kind: 'invoice_available',
    practiceName: 'Willow Creek Therapy',
    templateBody: 'Hello {{patient_preferred_name}},\n\nOpen your Patient Link to view it:\n{{patient_link_url}}',
    merge: { patient_preferred_name: 'Alex' },
  })
  assert.equal(invoiceMissing.html.includes('Open your Patient Link to view it:'), false)
})

test('light practice colours keep dark button text and a pale outer background', () => {
  const rendered = renderBrandedEmail({
    kind: 'booking_confirmed',
    practiceName: 'Willow Creek Therapy',
    branding: {
      headerName: 'Willow Creek Therapy',
      primaryColour: '#F4E1B5',
      secondaryColour: '#FBF6EA',
    },
    merge: {
      patient_preferred_name: 'Alex Rivera',
      patient_link_url: 'https://allidesk.co.za/p/willowdemo1',
    },
  })
  assert.match(rendered.html, /#F4E1B5/i)
  assert.match(rendered.html, /background:#FBF6EA/i)
  assert.equal(contrastingTextColour('#F4E1B5'), '#1f2937')
  assert.equal(contrastingTextColour('#181818'), '#ffffff')
  assert.notEqual(readableBrandAccent('#F4E1B5'), '#F4E1B5')
  assert.equal(outerBackgroundColour('#181818', ''), outerBackgroundColour('#181818', ''))
})

test('logo path, signed url length, greeting, and dangling copy helpers stay strict', () => {
  assert.equal(displayPersonName('charl'), 'Charl')
  assert.equal(patientNeedsOnboarding({ requiresIntake: true }), true)
  assert.equal(patientNeedsOnboarding({ requiresIntake: true, patientIntakeCompletedAt: '2027-01-01T00:00:00Z' }), false)
  assert.equal(safePracticeLogoPath('tenant/11111111-1111-4111-8111-111111111111/practice-assets/22222222-2222-4222-8222-222222222222/logo.png'), 'tenant/11111111-1111-4111-8111-111111111111/practice-assets/22222222-2222-4222-8222-222222222222/logo.png')
  const longUrl = `https://example.supabase.co/storage/v1/object/sign/practice-assets/logo.png?token=${'a'.repeat(1200)}`
  assert.equal(safeHttpsUrl(longUrl), longUrl)
  assert.equal(safeHttpsUrl(`${longUrl}${'b'.repeat(4000)}`), '')
  assert.equal(stripPatientLinkCopy('You can view the appointment here:\n', []), '')
})

test('practice logo download keeps the storage client this binding', async () => {
  const logoPath = 'tenant/11111111-1111-4111-8111-111111111111/practice-assets/22222222-2222-4222-8222-222222222222/logo.png'
  const png = Uint8Array.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde,
  ])

  const bucket = {
    _getFinalPath(path: string) {
      return `practice-assets/${path}`
    },
    async download(path: string) {
      this._getFinalPath(path)
      return {
        data: new Blob([png], { type: 'image/png' }),
        error: null,
      }
    },
    async createSignedUrl() {
      return { data: { signedUrl: 'https://example.supabase.co/logo.png' }, error: null }
    },
  }

  const supabase = {
    from() {
      throw new Error('logo download should not query tables')
    },
    storage: {
      from(name: string) {
        assert.equal(name, 'practice-assets')
        return bucket
      },
    },
  }

  const detached = bucket.download
  await assert.rejects(() => detached(logoPath), /_getFinalPath|undefined/)

  const logo = await downloadPracticeEmailLogo(supabase, logoPath)
  assert.ok(logo)
  assert.equal(logo?.filename, 'logo.png')
  assert.equal(logo?.contentType, 'image/png')
  assert.equal(logo?.width, 1)
  assert.equal(logo?.height, 1)
})
