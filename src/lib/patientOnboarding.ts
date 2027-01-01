export type PatientOnboardingStatus = 'not_sent' | 'sent' | 'in_progress' | 'completed'

export type PatientOnboardingSource = {
  intake_sent_at?: string | null
  intake_started_at?: string | null
  intake_completed_at?: string | null
  link_intake_started_at?: string | null
  link_intake_completed_at?: string | null
  has_patient_link?: boolean | null
}

export const PATIENT_ONBOARDING_STATUS_LABELS: Record<PatientOnboardingStatus, string> = {
  not_sent: 'Not sent',
  sent: 'Sent',
  in_progress: 'In progress',
  completed: 'Completed',
}

export function derivePatientOnboardingStatus(source: PatientOnboardingSource): PatientOnboardingStatus {
  if (source.intake_completed_at || source.link_intake_completed_at) return 'completed'
  if (source.intake_started_at || source.link_intake_started_at) return 'in_progress'
  if (source.intake_sent_at || source.has_patient_link) return 'sent'
  return 'not_sent'
}

export function patientOnboardingIsOutstanding(status: PatientOnboardingStatus) {
  return status !== 'completed'
}

export function patientOnboardingStatusTone(status: PatientOnboardingStatus): 'neutral' | 'success' | 'warning' | 'info' {
  if (status === 'completed') return 'success'
  if (status === 'in_progress') return 'info'
  if (status === 'sent') return 'warning'
  return 'warning'
}

export function staffPatientLinkUrl(publicIdentifier: string | null | undefined, origin = typeof window === 'undefined' ? '' : window.location.origin) {
  const identifier = publicIdentifier?.trim() ?? ''
  if (!/^[A-Za-z0-9_-]{6,128}$/.test(identifier)) return ''
  if (/token|otp|secret/i.test(identifier)) return ''
  const base = origin.replace(/\/$/, '')
  return base ? `${base}/p/${identifier}` : `/p/${identifier}`
}

export function onboardingTodoTitle(patientName: string, dueDateLabel: string) {
  return `Send onboarding link to ${patientName} before ${dueDateLabel}`.slice(0, 240)
}

export function bookingFormTodoTitle(formName: string, patientName: string, dueDateLabel: string) {
  return `Complete ${formName} for ${patientName} before ${dueDateLabel}`.slice(0, 240)
}
