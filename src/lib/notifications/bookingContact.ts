export const BOOKING_EMAIL_REQUIRED_MESSAGE =
  'An email address is required before this appointment can be booked. For a child or teen, a parent, guardian, or billing contact email is enough.'

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export type BookingContactEmail = {
  id?: string | null
  email?: string | null
  isBillingContact?: boolean | null
  isPrimary?: boolean | null
  relationship?: string | null
}

export type BookingEmailPatient = {
  email?: string | null
  patientType?: string | null
}

export function isValidEmailAddress(value: string | null | undefined) {
  const trimmed = value?.trim() ?? ''
  return emailPattern.test(trimmed)
}

export function isChildOrTeen(patientType: string | null | undefined) {
  return patientType === 'child' || patientType === 'teen'
}

export function isGuardianRelationship(relationship: string | null | undefined) {
  return /(guardian|parent|mother|father|caregiver)/i.test(relationship ?? '')
}

export function isGuardianBillingContact(contact: BookingContactEmail) {
  return Boolean(contact.isBillingContact || contact.isPrimary || isGuardianRelationship(contact.relationship))
}

export function usableContactEmail(contact: BookingContactEmail) {
  return isValidEmailAddress(contact.email) && isGuardianBillingContact(contact)
}

export function bookingEmailProblem(patient: BookingEmailPatient, contacts: BookingContactEmail[]) {
  if (isValidEmailAddress(patient.email)) return ''
  if (isChildOrTeen(patient.patientType) && contacts.some(usableContactEmail)) return ''
  return BOOKING_EMAIL_REQUIRED_MESSAGE
}

export function resolveNotificationRecipient(patient: BookingEmailPatient, contacts: BookingContactEmail[]) {
  if (isValidEmailAddress(patient.email)) {
    return {
      email: patient.email!.trim(),
      recipientType: 'patient' as const,
      responsiblePartyId: null as string | null,
    }
  }

  if (isChildOrTeen(patient.patientType)) {
    const contact = contacts.find(usableContactEmail)
    if (contact?.email) {
      return {
        email: contact.email.trim(),
        recipientType: 'responsible_party' as const,
        responsiblePartyId: contact.id ?? null,
      }
    }
  }

  return {
    email: null,
    recipientType: 'patient' as const,
    responsiblePartyId: null as string | null,
  }
}

export function resolveInvoiceRecipient(patient: BookingEmailPatient, contacts: BookingContactEmail[]) {
  const billing = contacts.find((contact) => contact.isBillingContact && isValidEmailAddress(contact.email))
  if (billing?.email) {
    return {
      email: billing.email.trim(),
      recipientType: 'responsible_party' as const,
      responsiblePartyId: billing.id ?? null,
    }
  }

  return resolveNotificationRecipient(patient, contacts)
}
