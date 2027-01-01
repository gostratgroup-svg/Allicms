import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types.ts'
import { resolveNotificationRecipient, type BookingContactEmail } from './notifications/bookingContact.ts'
import { renderBrandedEmail, type PracticeEmailHeader } from './notifications/emailLayout.ts'

export type FeedbackCommunicationRow = Database['public']['Tables']['patient_feedback_communications']['Row']

export const FEEDBACK_EMAIL_KIND = 'feedback_communication' as const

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
  },
) {
  const result = await supabase.rpc('send_patient_feedback_communication', {
    target_tenant_id: input.tenantId,
    target_patient_id: input.patientId,
    subject_input: input.subject,
    body_input: input.body,
    session_id_input: input.sessionId ?? undefined,
    booking_id_input: input.bookingId ?? undefined,
  })
  if (result.error) throw new Error(result.error.message)
  return result.data as FeedbackCommunicationRow
}
