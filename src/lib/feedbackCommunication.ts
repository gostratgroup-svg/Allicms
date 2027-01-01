import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from './database.types.ts'
import { isValidEmailAddress, resolveNotificationRecipient, type BookingContactEmail } from './notifications/bookingContact.ts'
import { renderBrandedEmail, type PracticeEmailHeader } from './notifications/emailLayout.ts'
import { renderResourcesEmailText, type ShareableResource } from './resources.ts'
import { appendResourcesToFeedbackBody } from './sessionWrapUp.ts'

export type FeedbackCommunicationRow = Database['public']['Tables']['patient_feedback_communications']['Row']

export const FEEDBACK_EMAIL_KIND = 'feedback_communication' as const
export const FEEDBACK_ATTACHMENT_ACCEPT = '.pdf,.docx,.jpg,.jpeg,.png,.webp,.gif'
export const FEEDBACK_ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024
export const FEEDBACK_ATTACHMENT_TYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]

export type FeedbackRecipientOption = {
  email: string
  label: string
  source: 'patient' | 'contact'
  contactId?: string
}

export type FeedbackRecipient = {
  email: string
  label: string
}

export function formatFeedbackEmailStatus(status: string | null | undefined) {
  if (status === 'not_emailed_no_email') return 'Not emailed: no email on file'
  if (status === 'queued' || status === 'pending') return 'Email queued'
  if (status === 'accepted' || status === 'dry_run') return 'Email sent'
  if (status === 'failed' || status === 'bounced' || status === 'complained') return 'Email failed'
  if (status === 'delayed') return 'Email delayed'
  return 'Email status unknown'
}

export function previewFeedbackEmail(input: {
  practiceName: string
  subject: string
  body: string
  branding?: PracticeEmailHeader | null
}) {
  return renderBrandedEmail({
    kind: FEEDBACK_EMAIL_KIND,
    practiceName: input.practiceName,
    templateSubject: input.subject,
    templateBody: '{{custom_body}}',
    merge: {
      practice_name: input.practiceName,
      custom_subject: input.subject,
      custom_body: input.body,
    },
    branding: input.branding,
  })
}

export function resolveFeedbackRecipient(
  patient: { email?: string | null; patient_type?: string | null },
  contacts: Array<{
    id: string
    email: string | null
    is_billing_contact: boolean
    is_primary: boolean
    relationship_to_patient: string | null
  }>,
) {
  const mapped: BookingContactEmail[] = contacts.map((contact) => ({
    id: contact.id,
    email: contact.email,
    isBillingContact: contact.is_billing_contact,
    isPrimary: contact.is_primary,
    relationship: contact.relationship_to_patient,
  }))
  return resolveNotificationRecipient(
    { email: patient.email, patientType: patient.patient_type },
    mapped,
  )
}

export function normalizeFeedbackEmail(value: string) {
  return value.trim().toLowerCase()
}

export function uniqueFeedbackEmails(emails: string[]) {
  const seen = new Set<string>()
  const unique: string[] = []
  for (const email of emails) {
    const normalized = normalizeFeedbackEmail(email)
    if (!normalized || seen.has(normalized)) continue
    seen.add(normalized)
    unique.push(normalized)
  }
  return unique
}

export function listFeedbackRecipientOptions(
  patient: { email?: string | null; first_name?: string | null; preferred_name?: string | null },
  contacts: Array<{
    id: string
    email: string | null
    full_name?: string | null
    relationship_to_patient?: string | null
  }>,
): FeedbackRecipientOption[] {
  const options: FeedbackRecipientOption[] = []
  if (isValidEmailAddress(patient.email)) {
    const name = patient.preferred_name?.trim() || patient.first_name?.trim() || 'Patient'
    options.push({
      email: normalizeFeedbackEmail(patient.email ?? ''),
      label: `${name} · ${normalizeFeedbackEmail(patient.email ?? '')}`,
      source: 'patient',
    })
  }
  for (const contact of contacts) {
    if (!isValidEmailAddress(contact.email)) continue
    const email = normalizeFeedbackEmail(contact.email ?? '')
    if (options.some((option) => option.email === email)) continue
    const relationship = contact.relationship_to_patient?.trim()
    const name = contact.full_name?.trim() || 'Contact'
    options.push({
      email,
      label: relationship ? `${name} (${relationship}) · ${email}` : `${name} · ${email}`,
      source: 'contact',
      contactId: contact.id,
    })
  }
  return options
}

export function defaultFeedbackRecipients(
  patient: { email?: string | null; first_name?: string | null; preferred_name?: string | null; patient_type?: string | null },
  contacts: Array<{
    id: string
    email: string | null
    full_name?: string | null
    is_billing_contact: boolean
    is_primary: boolean
    relationship_to_patient: string | null
  }>,
): FeedbackRecipient[] {
  if (isValidEmailAddress(patient.email)) {
    const name = patient.preferred_name?.trim() || patient.first_name?.trim() || 'Patient'
    return [{ email: normalizeFeedbackEmail(patient.email ?? ''), label: name }]
  }
  const fallback = resolveFeedbackRecipient(patient, contacts)
  if (!fallback.email) return []
  const contact = contacts.find((item) => normalizeFeedbackEmail(item.email ?? '') === normalizeFeedbackEmail(fallback.email ?? ''))
  return [{
    email: normalizeFeedbackEmail(fallback.email),
    label: contact?.full_name?.trim() || fallback.email,
  }]
}

export function validateFeedbackAttachment(file: File) {
  const name = file.name.toLowerCase()
  const allowedExtension = ['.pdf', '.docx', '.jpg', '.jpeg', '.png', '.webp', '.gif'].some((extension) => name.endsWith(extension))
  if (!allowedExtension) return 'Attach a PDF, DOCX or image file.'
  if (file.size > FEEDBACK_ATTACHMENT_MAX_BYTES) return 'Attachments must be 10 MB or smaller.'
  return ''
}

export function readFeedbackMetadataRecipients(metadata: Json | null | undefined) {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return [] as string[]
  const recipients = (metadata as { recipients?: unknown }).recipients
  if (!Array.isArray(recipients)) return [] as string[]
  return uniqueFeedbackEmails(recipients.filter((item): item is string => typeof item === 'string'))
}

export function readFeedbackMetadataResources(metadata: Json | null | undefined) {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return [] as Array<{ title: string; shareUrl: string }>
  const resources = (metadata as { resources?: unknown }).resources
  if (!Array.isArray(resources)) return [] as Array<{ title: string; shareUrl: string }>
  return resources.flatMap((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return []
    const title = typeof (item as { title?: unknown }).title === 'string' ? (item as { title: string }).title : 'Attachment'
    const shareUrl = typeof (item as { shareUrl?: unknown }).shareUrl === 'string' ? (item as { shareUrl: string }).shareUrl : ''
    return shareUrl ? [{ title, shareUrl }] : []
  })
}

export function buildFeedbackEmailBody(body: string, resources: ShareableResource[]) {
  return appendResourcesToFeedbackBody(body, renderResourcesEmailText(resources))
}

export async function loadFeedbackCommunications(
  supabase: SupabaseClient<Database>,
  tenantId: string,
  patientId: string,
) {
  const result = await supabase
    .from('patient_feedback_communications')
    .select('*')
    .eq('tenant_id', tenantId)
    .eq('patient_id', patientId)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
  if (result.error) throw new Error(result.error.message)
  return (result.data ?? []) as FeedbackCommunicationRow[]
}

export async function sendFeedbackCommunication(
  supabase: SupabaseClient<Database>,
  input: {
    tenantId: string
    patientId: string
    subject: string
    body: string
    sessionId?: string | null
    bookingId?: string | null
    recipientEmails?: string[]
    resourceIds?: string[]
    resources?: ShareableResource[]
  },
) {
  const recipients = uniqueFeedbackEmails(input.recipientEmails ?? [])
  if (!recipients.length) throw new Error('Add at least one recipient before sending.')
  if (recipients.some((email) => !isValidEmailAddress(email))) {
    throw new Error('Enter a valid email address for each recipient.')
  }

  const body = buildFeedbackEmailBody(input.body, input.resources ?? [])
  const result = await supabase.rpc('send_patient_feedback_communication', {
    target_tenant_id: input.tenantId,
    target_patient_id: input.patientId,
    subject_input: input.subject,
    body_input: body,
    session_id_input: input.sessionId ?? undefined,
    booking_id_input: input.bookingId ?? undefined,
    recipient_emails_input: recipients,
    resource_ids_input: input.resourceIds ?? undefined,
    resources_input: (input.resources ?? []).map((resource) => ({
      id: resource.id,
      title: resource.title,
      shareUrl: resource.shareUrl,
    })),
  })
  if (result.error) throw new Error(result.error.message)
  return result.data as FeedbackCommunicationRow
}
