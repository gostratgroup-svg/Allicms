import { useEffect, useState } from 'react'
import { Button, StatusBadge } from './ui'
import {
  PATIENT_ONBOARDING_STATUS_LABELS,
  derivePatientOnboardingStatus,
  patientOnboardingIsOutstanding,
  patientOnboardingStatusTone,
  type PatientOnboardingStatus,
} from '../lib/patientOnboarding'
import { formStatusLabel, type BookingFormStatus } from '../lib/practiceForms'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import { usePatientLinkActions } from '../lib/usePatientLinkActions'

type PatientLike = {
  id: string
  intake_sent_at?: string | null
  intake_started_at?: string | null
  intake_completed_at?: string | null
}

type OnboardingOutstandingNoticeProps = {
  patient: PatientLike | null | undefined
  bookingId?: string | null
  previewStatus?: PatientOnboardingStatus
  previewForms?: BookingFormStatus[]
  compact?: boolean
}

export function OnboardingOutstandingNotice({
  patient,
  bookingId,
  previewStatus,
  previewForms,
  compact = false,
}: OnboardingOutstandingNoticeProps) {
  const [status, setStatus] = useState<PatientOnboardingStatus>(previewStatus ?? (patient ? derivePatientOnboardingStatus(patient) : 'not_sent'))
  const [forms, setForms] = useState<BookingFormStatus[]>(previewForms ?? [])
  const { busy, copyLink, openLink, emailLink } = usePatientLinkActions(patient?.id)

  useEffect(() => {
    if (previewStatus) {
      setStatus(previewStatus)
      setForms(previewForms ?? [])
      return
    }
    if (!patient?.id || !isSupabaseConfigured || !supabase) {
      setStatus(patient ? derivePatientOnboardingStatus(patient) : 'not_sent')
      return
    }

    let cancelled = false
    void supabase.rpc('get_patient_onboarding_status', { target_patient_id: patient.id }).then((result) => {
      if (cancelled) return
      const payload = result.data as { status?: PatientOnboardingStatus } | null
      setStatus(payload?.status ?? derivePatientOnboardingStatus(patient))
    })

    if (bookingId) {
      void supabase.rpc('get_booking_forms', { target_booking_id: bookingId }).then((result) => {
        if (cancelled) return
        setForms(Array.isArray(result.data) ? result.data as BookingFormStatus[] : [])
      })
    } else {
      setForms([])
    }

    return () => {
      cancelled = true
    }
  }, [bookingId, patient, previewForms, previewStatus])

  const outstandingForms = forms.filter((form) => form.status !== 'completed')
  if (!patient || (!patientOnboardingIsOutstanding(status) && outstandingForms.length === 0)) return null

  return (
    <aside className="onboarding-outstanding-notice" role="status">
      <div>
        <strong>Onboarding outstanding</strong>
        {' '}
        <StatusBadge tone={patientOnboardingStatusTone(status)}>{PATIENT_ONBOARDING_STATUS_LABELS[status]}</StatusBadge>
      </div>
      {!compact && (
        <p>
          This patient has not finished Patient Link onboarding.
          {outstandingForms.length > 0 ? ` ${outstandingForms.length} attached form${outstandingForms.length === 1 ? '' : 's'} still ${outstandingForms.length === 1 ? 'needs' : 'need'} completing before the session.` : ' Send or open the link so details and forms can be captured before the session.'}
        </p>
      )}
      {outstandingForms.length > 0 && (
        <p>{outstandingForms.map((form) => `${form.name}: ${formStatusLabel(form.status)}`).join(' · ')}</p>
      )}
      <div className="onboarding-outstanding-actions">
        <Button variant="secondary" disabled={Boolean(busy)} onClick={() => void emailLink()}>{busy === 'email' ? 'Sending…' : 'Email link'}</Button>
        <Button variant="secondary" disabled={Boolean(busy)} onClick={() => void copyLink()}>{busy === 'copy' ? 'Copying…' : 'Copy link'}</Button>
        <Button variant="secondary" disabled={Boolean(busy)} onClick={() => void openLink()}>{busy === 'open' ? 'Opening…' : 'Open here'}</Button>
      </div>
    </aside>
  )
}
