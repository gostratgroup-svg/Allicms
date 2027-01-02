import { formatClockTime } from '../formatTime.ts'

export const NOTIFICATION_FROM_EMAIL = 'notifications@allidesk.co.za'
export const PATIENT_LINK_ORIGIN = 'https://allidesk.co.za/p/'
export const ALLIDESK_LOGIN_URL = 'https://allidesk.co.za/'

export const EMAIL_KINDS = [
  'booking_confirmed',
  'booking_rescheduled',
  'booking_cancelled',
  'appointment_reminder',
  'invoice_available',
  'statement_available',
  'payment_due',
  'patient_link_verification',
  'patient_link_resent',
  'practice_onboarding_invite',
  'practice_onboarding_reminder',
  'practice_staff_invite',
  'practice_login_ready',
  'feedback_communication',
  'support_ticket_created',
  'support_ticket_replied',
  'support_ticket_resolved',
  'platform_invoice_available',
] as const

export type EmailKind = (typeof EMAIL_KINDS)[number]

export const PRACTICE_FACING_EMAIL_KINDS = [
  'practice_onboarding_invite',
  'practice_onboarding_reminder',
  'practice_staff_invite',
  'practice_login_ready',
  'support_ticket_created',
  'support_ticket_replied',
  'support_ticket_resolved',
  'platform_invoice_available',
] as const

export const SUPPORT_TICKET_EMAIL_KINDS = [
  'support_ticket_created',
  'support_ticket_replied',
  'support_ticket_resolved',
] as const

export function isSupportTicketKind(kind: EmailKind) {
  return (SUPPORT_TICKET_EMAIL_KINDS as readonly string[]).includes(kind)
}

export function isPracticeFacingKind(kind: EmailKind) {
  return (PRACTICE_FACING_EMAIL_KINDS as readonly string[]).includes(kind)
}

export const VISIBLE_MERGE_KEYS = [
  'patient_preferred_name',
  'practice_name',
  'appointment_date',
  'appointment_time',
  'therapist_name',
  'location_name',
  'appointment_mode',
  'patient_link_url',
  'patient_onboarding_url',
  'intake_prompt',
  'notice',
  'invoice_number',
  'amount_due',
  'due_date',
  'statement_label',
  'verification_code',
  'code_expires_at',
  'contact_name',
  'onboarding_url',
  'login_url',
  'staff_role',
  'custom_subject',
  'custom_body',
  'ticket_number',
  'topic_label',
  'kind_label',
  'urgency_label',
  'staff_name',
  'help_url',
] as const

export type VisibleMergeKey = (typeof VISIBLE_MERGE_KEYS)[number]

export const INTAKE_PROMPT = 'Complete your details before your visit.'

export type EmailTemplateDefault = {
  templateKey: string
  subject: string
  body: string
  automationTriggerKey: string
}

export const EMAIL_TEMPLATE_DEFAULTS: Record<string, EmailTemplateDefault> = {
  appointment_booked: {
    templateKey: 'appointment_booked',
    subject: 'Your appointment is booked',
    automationTriggerKey: 'booking_confirmed',
    body: [
      'Hello {{patient_preferred_name}},',
      '',
      'Your appointment with {{practice_name}} is booked.',
      '',
      'When: {{appointment_date}} at {{appointment_time}}',
      'Therapist: {{therapist_name}}',
      'Where: {{location_name}} ({{appointment_mode}})',
      '',
      '{{notice}}',
      '',
      '{{intake_prompt}}',
      '{{patient_onboarding_url}}',
      '',
      '{{patient_link_url}}',
    ].join('\n'),
  },
  appointment_reminder: {
    templateKey: 'appointment_reminder',
    subject: 'Reminder: your appointment is coming up',
    automationTriggerKey: 'appointment_reminder',
    body: [
      'Hello {{patient_preferred_name}},',
      '',
      'This is a reminder of your appointment with {{practice_name}}.',
      '',
      'When: {{appointment_date}} at {{appointment_time}}',
      'Therapist: {{therapist_name}}',
      'Where: {{location_name}} ({{appointment_mode}})',
      '',
      '{{patient_link_url}}',
    ].join('\n'),
  },
  appointment_cancelled: {
    templateKey: 'appointment_cancelled',
    subject: 'Your appointment has been cancelled',
    automationTriggerKey: 'booking_cancelled',
    body: [
      'Hello {{patient_preferred_name}},',
      '',
      'Your appointment with {{practice_name}} on {{appointment_date}} at {{appointment_time}} has been cancelled.',
      '',
      'If you still need a time, reply to this email and the practice will help you book another one.',
    ].join('\n'),
  },
  invoice_available: {
    templateKey: 'invoice_available',
    subject: 'Your invoice from {{practice_name}}',
    automationTriggerKey: 'invoice_issued',
    body: [
      'Hello {{patient_preferred_name}},',
      '',
      'An invoice from {{practice_name}} is ready.',
      '',
      'Invoice: {{invoice_number}}',
      'Amount due: {{amount_due}}',
      'Due date: {{due_date}}',
      '',
      'The invoice PDF is attached to this email.',
      '',
      '{{patient_link_url}}',
    ].join('\n'),
  },
  statement_available: {
    templateKey: 'statement_available',
    subject: 'Your statement from {{practice_name}}',
    automationTriggerKey: 'statement_available',
    body: [
      'Hello {{patient_preferred_name}},',
      '',
      'A statement from {{practice_name}} is ready.',
      '',
      '{{statement_label}}',
      '',
      '{{patient_link_url}}',
    ].join('\n'),
  },
  payment_due: {
    templateKey: 'payment_due',
    subject: 'Payment reminder from {{practice_name}}',
    automationTriggerKey: 'payment_due',
    body: [
      'Hello {{patient_preferred_name}},',
      '',
      'A payment to {{practice_name}} is still outstanding.',
      '',
      'Invoice: {{invoice_number}}',
      'Amount due: {{amount_due}}',
      'Due date: {{due_date}}',
      '',
      'The invoice PDF is attached to this email.',
      '',
      '{{patient_link_url}}',
    ].join('\n'),
  },
  practice_onboarding_invite: {
    templateKey: 'practice_onboarding_invite',
    subject: 'Finish setting up your AlliDesk practice',
    automationTriggerKey: 'practice_onboarding_invited',
    body: [
      'Hello {{contact_name}},',
      '',
      '{{practice_name}} has been created on AlliDesk.',
      '',
      'Open this link to confirm the practice details and choose your admin password:',
      '{{onboarding_url}}',
      '',
      'This link stays valid until the practice details are finished. It can be used once.',
    ].join('\n'),
  },
  practice_onboarding_reminder: {
    templateKey: 'practice_onboarding_reminder',
    subject: 'Reminder: finish your AlliDesk practice details',
    automationTriggerKey: 'practice_onboarding_reminder',
    body: [
      'Hello {{contact_name}},',
      '',
      '{{practice_name}} is still waiting for its practice details.',
      '',
      'Open this link to finish them and choose your admin password:',
      '{{onboarding_url}}',
      '',
      'This latest link stays valid until the details are finished.',
    ].join('\n'),
  },
  practice_staff_invite: {
    templateKey: 'practice_staff_invite',
    subject: 'You have been invited to AlliDesk',
    automationTriggerKey: 'practice_staff_invited',
    body: [
      'Hello {{contact_name}},',
      '',
      'You have been invited to {{practice_name}} on AlliDesk as {{staff_role}}.',
      '',
      'Open this link to choose your password:',
      '{{onboarding_url}}',
    ].join('\n'),
  },
  practice_login_ready: {
    templateKey: 'practice_login_ready',
    subject: 'Your AlliDesk login is ready',
    automationTriggerKey: 'practice_login_ready',
    body: [
      'Hello {{contact_name}},',
      '',
      'Your password has been set and your AlliDesk account for {{practice_name}} is ready.',
      '',
      'Log in to AlliDesk:',
      '{{login_url}}',
      '',
      'If this wasn\'t you, contact AlliDesk support.',
    ].join('\n'),
  },
  feedback_communication: {
    templateKey: 'feedback_communication',
    subject: '{{custom_subject}}',
    automationTriggerKey: 'feedback_communication',
    body: '{{custom_body}}',
  },
  platform_invoice_available: {
    templateKey: 'platform_invoice_available',
    subject: 'AlliDesk invoice {{invoice_number}}',
    automationTriggerKey: 'platform_invoice_sent',
    body: [
      'Hello {{contact_name}},',
      '',
      'Your AlliDesk invoice for {{practice_name}} is ready.',
      '',
      'Invoice: {{invoice_number}}',
      'Amount due: {{amount_due}}',
      'Due date: {{due_date}}',
      '',
      'The invoice PDF is attached. Pay by EFT and use the invoice number as the reference.',
    ].join('\n'),
  },
  support_ticket_created: {
    templateKey: 'support_ticket_created',
    subject: 'New support ticket {{ticket_number}}',
    automationTriggerKey: 'support_ticket_created',
    body: [
      'Hello {{contact_name}},',
      '',
      '{{staff_name}} at {{practice_name}} sent support ticket {{ticket_number}}.',
      '',
      'About: {{topic_label}}',
      'Urgency: {{urgency_label}}',
      '',
      'Open the Super Admin tickets inbox to read the description and reply.',
      '{{help_url}}',
    ].join('\n'),
  },
  support_ticket_replied: {
    templateKey: 'support_ticket_replied',
    subject: 'AlliDesk replied to ticket {{ticket_number}}',
    automationTriggerKey: 'support_ticket_replied',
    body: [
      'Hello {{contact_name}},',
      '',
      'The AlliDesk team replied to ticket {{ticket_number}} for {{practice_name}}.',
      '',
      'Open How it works, then Ask AlliDesk, to read the reply.',
      '{{help_url}}',
    ].join('\n'),
  },
  support_ticket_resolved: {
    templateKey: 'support_ticket_resolved',
    subject: 'Ticket {{ticket_number}} is resolved',
    automationTriggerKey: 'support_ticket_resolved',
    body: [
      'Hello {{contact_name}},',
      '',
      'Ticket {{ticket_number}} for {{practice_name}} is now resolved.',
      '',
      'Open How it works, then Ask AlliDesk, if you still need help.',
      '{{help_url}}',
    ].join('\n'),
  },
  patient_link_resent: {
    templateKey: 'patient_link_resent',
    subject: 'Your Patient Link',
    automationTriggerKey: 'patient_link_resent',
    body: [
      'Hello {{patient_preferred_name}},',
      '',
      '{{practice_name}} has sent you your Patient Link.',
      '',
      'Open this link to see your appointments, forms and account details:',
      '{{patient_link_url}}',
      '',
      'This link stays available while you are a patient of the practice. If it stops working, ask the practice to resend it.',
    ].join('\n'),
  },
  patient_link_verification: {
    templateKey: 'patient_link_verification',
    subject: 'Your Patient Link verification code',
    automationTriggerKey: 'patient_link_verification',
    body: [
      'Hello,',
      '',
      'Use this code to open your Patient Link for {{practice_name}}.',
      '',
      'Verification code: {{verification_code}}',
      '',
      'This code expires at {{code_expires_at}}. If you did not request it, you can ignore this email.',
    ].join('\n'),
  },
}

export function templateKeyForKind(kind: EmailKind) {
  if (kind === 'booking_confirmed' || kind === 'booking_rescheduled') return 'appointment_booked'
  if (kind === 'booking_cancelled') return 'appointment_cancelled'
  if (kind === 'appointment_reminder') return 'appointment_reminder'
  if (kind === 'invoice_available') return 'invoice_available'
  if (kind === 'statement_available') return 'statement_available'
  if (kind === 'patient_link_verification') return 'patient_link_verification'
  if (kind === 'patient_link_resent') return 'patient_link_resent'
  if (kind === 'practice_onboarding_invite') return 'practice_onboarding_invite'
  if (kind === 'practice_onboarding_reminder') return 'practice_onboarding_reminder'
  if (kind === 'practice_staff_invite') return 'practice_staff_invite'
  if (kind === 'practice_login_ready') return 'practice_login_ready'
  if (kind === 'feedback_communication') return 'feedback_communication'
  if (kind === 'support_ticket_created') return 'support_ticket_created'
  if (kind === 'support_ticket_replied') return 'support_ticket_replied'
  if (kind === 'support_ticket_resolved') return 'support_ticket_resolved'
  if (kind === 'platform_invoice_available') return 'platform_invoice_available'
  return 'payment_due'
}

export function subjectForKind(kind: EmailKind, templateSubject: string | null | undefined) {
  if (kind === 'feedback_communication') return templateSubject?.trim() || 'Message from your practice'
  if (kind === 'booking_rescheduled') return 'Your appointment has been rescheduled'
  if (kind === 'booking_cancelled') return 'Your appointment has been cancelled'
  if (kind === 'appointment_reminder') return templateSubject?.trim() || EMAIL_TEMPLATE_DEFAULTS.appointment_reminder.subject
  return templateSubject?.trim() || EMAIL_TEMPLATE_DEFAULTS[templateKeyForKind(kind)].subject
}

export function noticeForKind(kind: EmailKind) {
  if (kind === 'booking_rescheduled') return 'This appointment was moved to a new time.'
  return ''
}

export function headingForKind(kind: EmailKind) {
  if (kind === 'booking_rescheduled') return 'Appointment rescheduled'
  if (kind === 'booking_cancelled') return 'Appointment cancelled'
  if (kind === 'appointment_reminder') return 'Appointment reminder'
  if (kind === 'invoice_available') return 'Invoice ready'
  if (kind === 'statement_available') return 'Statement ready'
  if (kind === 'payment_due') return 'Payment reminder'
  if (kind === 'patient_link_verification') return 'Verification code'
  if (kind === 'patient_link_resent') return 'Your Patient Link'
  if (kind === 'practice_onboarding_invite') return 'Finish practice details'
  if (kind === 'practice_onboarding_reminder') return 'Practice details reminder'
  if (kind === 'practice_staff_invite') return 'Practice invitation'
  if (kind === 'practice_login_ready') return 'Your AlliDesk login is ready'
  if (kind === 'feedback_communication') return 'Message from your practice'
  if (kind === 'support_ticket_created') return 'New support ticket'
  if (kind === 'support_ticket_replied') return 'AlliDesk replied'
  if (kind === 'support_ticket_resolved') return 'Ticket resolved'
  if (kind === 'platform_invoice_available') return 'AlliDesk invoice'
  return 'Appointment booked'
}

const modeLabels: Record<string, string> = {
  in_person: 'In person',
  telehealth: 'Telehealth',
  home_visit: 'Home visit',
  school_visit: 'School visit',
  other: 'Other',
}

export function formatAppointmentMode(mode: string | null | undefined) {
  if (!mode) return 'In person'
  return modeLabels[mode] ?? 'Appointment'
}

export function patientLinkUrl(publicIdentifier: string | null | undefined) {
  const identifier = publicIdentifier?.trim() ?? ''
  if (!/^[A-Za-z0-9_-]{6,128}$/.test(identifier)) return ''
  if (/token|otp|secret/i.test(identifier)) return ''
  return `${PATIENT_LINK_ORIGIN}${identifier}`
}

export function displayPersonName(value: string | null | undefined) {
  const cleaned = (value ?? '').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim()
  if (!cleaned) return ''
  return cleaned.replace(/(^|[\s'-])(\p{L})/gu, (_match, separator: string, letter: string) => `${separator}${letter.toUpperCase()}`)
}

export function patientNeedsOnboarding(input: {
  requiresIntake?: boolean | null
  linkIntakeCompletedAt?: string | null
  patientIntakeCompletedAt?: string | null
}) {
  if (input.patientIntakeCompletedAt || input.linkIntakeCompletedAt) return false
  return input.requiresIntake !== false
}

export function formatAppointmentWhen(startAtIso: string, timeZone: string) {
  const start = new Date(startAtIso)
  if (Number.isNaN(start.getTime())) {
    return { date: '', time: '' }
  }

  const zone = timeZone.trim() || 'Africa/Johannesburg'
  const date = new Intl.DateTimeFormat('en-ZA', {
    timeZone: zone,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(start)
  const time = formatClockTime(start, zone, '')

  return { date, time }
}

export function formatDueDate(value: string | null | undefined, timeZone: string) {
  if (!value) return 'Not set'
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00.000Z` : value
  const parsed = new Date(dateOnly)
  if (Number.isNaN(parsed.getTime())) return 'Not set'
  return new Intl.DateTimeFormat('en-ZA', {
    timeZone: timeZone || 'Africa/Johannesburg',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(parsed)
}

export function formatAmount(amount: number | string | null | undefined, currency = 'ZAR') {
  const numeric = typeof amount === 'number' ? amount : Number(amount ?? 0)
  if (!Number.isFinite(numeric)) return ''
  try {
    return new Intl.NumberFormat('en-ZA', { style: 'currency', currency }).format(numeric)
  } catch {
    return `R ${numeric.toFixed(2)}`
  }
}

export function reminderSendAt(startAtIso: string, offsetHours: number, now = new Date()) {
  const start = new Date(startAtIso)
  if (Number.isNaN(start.getTime()) || !Number.isFinite(offsetHours) || offsetHours <= 0) return null
  const at = new Date(start.getTime() - offsetHours * 60 * 60 * 1000)
  if (at.getTime() <= now.getTime()) return null
  return at
}

export function appointmentEpoch(startAtIso: string | null | undefined) {
  if (!startAtIso) return null
  const time = new Date(startAtIso).getTime()
  if (Number.isNaN(time)) return null
  return Math.floor(time / 1000)
}

export function bookingNotificationKey(kind: 'booking_confirmed' | 'booking_rescheduled' | 'booking_cancelled', bookingId: string, startAtIso: string) {
  const epoch = appointmentEpoch(startAtIso)
  if (epoch === null) return null
  return `email-v1:${kind}:${bookingId}:${epoch}`
}

export function reminderJobKey(bookingId: string, startAtIso: string) {
  const epoch = appointmentEpoch(startAtIso)
  if (epoch === null) return null
  return `email-v1:appointment_reminder:${bookingId}:${epoch}`
}

export function paymentDueJobKey(invoiceId: string, sequence: number) {
  return `email-v1:payment_due:${invoiceId}:${sequence}`
}

export function nextPaymentDueJobKey(invoiceId: string, currentKey: string) {
  const match = currentKey.match(/^email-v1:payment_due:[0-9a-f-]{36}:(\d+)$/i)
  const sequence = match ? Number(match[1]) + 1 : 2
  return paymentDueJobKey(invoiceId, sequence)
}

export function eventStartEpoch(idempotencyKey: string) {
  const match = idempotencyKey.match(/^email-v1:(?:booking_(?:confirmed|rescheduled|cancelled)|appointment_reminder):[0-9a-f-]{36}:(\d+)$/i)
  return match ? Number(match[1]) : null
}
