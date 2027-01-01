import { isValidEmailAddress, resolveNotificationRecipient } from './notifications/bookingContact.ts'

export const BOOKING_NOTIFICATION_RECIPIENTS_KEY = 'notification_recipients'

export type BookingProfileContact = {
  id: string
  name: string
  role: string
  email: string | null
  phone: string | null
  recipientType: 'patient' | 'responsible_party'
  responsiblePartyId: string | null
}

export type BookingNotificationRecipient = {
  email: string
  recipientType: 'patient' | 'responsible_party'
  responsiblePartyId: string | null
}

type PatientContactSource = {
  id: string
  first_name?: string | null
  last_name?: string | null
  preferred_name?: string | null
  email?: string | null
  phone?: string | null
  patient_type?: string | null
}

type ResponsiblePartySource = {
  id: string
  patient_id: string
  full_name: string
  relationship_to_patient?: string | null
  party_type?: string | null
  email?: string | null
  phone?: string | null
  is_primary?: boolean | null
  is_billing_contact?: boolean | null
}

type EmergencyContactSource = {
  id: string
  patient_id: string
  full_name: string
  relationship_to_patient?: string | null
  email?: string | null
  phone?: string | null
}

function personName(patient: PatientContactSource) {
  const preferred = patient.preferred_name?.trim()
  const full = `${patient.first_name ?? ''} ${patient.last_name ?? ''}`.trim()
  return preferred || full || 'Patient'
}

function roleLabel(value: string | null | undefined, fallback: string) {
  const trimmed = value?.trim()
  if (!trimmed) return fallback
  return trimmed.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

export function listBookingProfileContacts(input: {
  patient: PatientContactSource
  responsibleParties: ResponsiblePartySource[]
  emergencyContacts?: EmergencyContactSource[]
}): BookingProfileContact[] {
  const contacts: BookingProfileContact[] = [{
    id: `patient:${input.patient.id}`,
    name: personName(input.patient),
    role: 'Patient',
    email: input.patient.email?.trim() || null,
    phone: input.patient.phone?.trim() || null,
    recipientType: 'patient',
    responsiblePartyId: null,
  }]

  for (const party of input.responsibleParties.filter((item) => item.patient_id === input.patient.id)) {
    const roles = [
      party.is_primary ? 'Main contact' : '',
      party.is_billing_contact ? 'Responsible for the account' : '',
      roleLabel(party.relationship_to_patient, roleLabel(party.party_type, 'Contact')),
    ].filter(Boolean)
    contacts.push({
      id: `party:${party.id}`,
      name: party.full_name.trim() || 'Contact',
      role: [...new Set(roles)].join(' · '),
      email: party.email?.trim() || null,
      phone: party.phone?.trim() || null,
      recipientType: 'responsible_party',
      responsiblePartyId: party.id,
    })
  }

  for (const contact of input.emergencyContacts ?? []) {
    if (contact.patient_id !== input.patient.id) continue
    contacts.push({
      id: `emergency:${contact.id}`,
      name: contact.full_name.trim() || 'Contact',
      role: roleLabel(contact.relationship_to_patient, 'Emergency contact'),
      email: contact.email?.trim() || null,
      phone: contact.phone?.trim() || null,
      recipientType: 'responsible_party',
      responsiblePartyId: null,
    })
  }

  return contacts
}

export function defaultBookingContactIds(patient: PatientContactSource, contacts: BookingProfileContact[]) {
  const resolved = resolveNotificationRecipient(
    { email: patient.email, patientType: patient.patient_type },
    contacts
      .filter((contact) => contact.responsiblePartyId)
      .map((contact) => ({
        id: contact.responsiblePartyId,
        email: contact.email,
        isBillingContact: contact.role.includes('Responsible for the account'),
        isPrimary: contact.role.includes('Main contact'),
        relationship: contact.role,
      })),
  )
  if (!resolved.email) return []
  const match = contacts.find((contact) => contact.email?.toLowerCase() === resolved.email?.toLowerCase())
  return match ? [match.id] : []
}

export function selectedBookingRecipients(contacts: BookingProfileContact[], selectedIds: string[]): BookingNotificationRecipient[] {
  const seen = new Set<string>()
  const recipients: BookingNotificationRecipient[] = []
  for (const contact of contacts) {
    if (!selectedIds.includes(contact.id) || !isValidEmailAddress(contact.email)) continue
    const email = contact.email!.trim().toLowerCase()
    if (seen.has(email)) continue
    seen.add(email)
    recipients.push({
      email,
      recipientType: contact.recipientType,
      responsiblePartyId: contact.responsiblePartyId,
    })
  }
  return recipients
}

export function readBookingNotificationRecipients(metadata: unknown): BookingNotificationRecipient[] {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return []
  const raw = (metadata as Record<string, unknown>)[BOOKING_NOTIFICATION_RECIPIENTS_KEY]
  if (!Array.isArray(raw)) return []
  const recipients: BookingNotificationRecipient[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const row = item as Record<string, unknown>
    const email = typeof row.email === 'string' ? row.email.trim().toLowerCase() : ''
    if (!isValidEmailAddress(email) || seen.has(email)) continue
    seen.add(email)
    recipients.push({
      email,
      recipientType: row.recipient_type === 'responsible_party' ? 'responsible_party' : 'patient',
      responsiblePartyId: typeof row.responsible_party_id === 'string' ? row.responsible_party_id : null,
    })
  }
  return recipients
}

export function writeBookingNotificationRecipients(metadata: unknown, recipients: BookingNotificationRecipient[]) {
  const base = metadata && typeof metadata === 'object' && !Array.isArray(metadata)
    ? { ...(metadata as Record<string, unknown>) }
    : {}
  base[BOOKING_NOTIFICATION_RECIPIENTS_KEY] = recipients.map((recipient) => ({
    email: recipient.email,
    recipient_type: recipient.recipientType,
    responsible_party_id: recipient.responsiblePartyId,
  }))
  return base
}

export function selectedIdsFromSavedRecipients(contacts: BookingProfileContact[], recipients: BookingNotificationRecipient[]) {
  if (!recipients.length) return []
  return contacts
    .filter((contact) => contact.email && recipients.some((recipient) => recipient.email === contact.email!.trim().toLowerCase()))
    .map((contact) => contact.id)
}
