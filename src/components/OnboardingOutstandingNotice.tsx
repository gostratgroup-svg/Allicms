import { useEffect, useState } from 'react'
import { Button, StatusBadge } from './ui'
import { CopyIcon, ExternalOpenIcon, MailIcon } from './icons'
import {
  PATIENT_ONBOARDING_STATUS_LABELS,
  derivePatientOnboardingStatus,
  patientOnboardingIsOutstanding,
  patientOnboardingStatusTone,
  type PatientOnboardingStatus,
} from '../lib/patientOnboarding'
import { type BookingFormStatus } from '../lib/practiceForms'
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

  const detail = outstandingForms.length > 0
    ? `${outstandingForms.length} form${outstandingForms.length === 1 ? '' : 's'} to complete`
    : ''

  return (
    <aside className="onboarding-outstanding-notice" role="status">
      <div className="onboarding-outstanding-summary">
        <span className="onboarding-outstanding-dot" aria-hidden="true" />
        <strong>Onboarding outstanding</strong>
        <StatusBadge tone={patientOnboardingStatusTone(status)}>{PATIENT_ONBOARDING_STATUS_LABELS[status]}</StatusBadge>
        {detail && <span className="onboarding-outstanding-detail">{detail}</span>}
      </div>
      <div className="onboarding-outstanding-actions">
        <Button variant="ghost" className="onboarding-outstanding-action" disabled={Boolean(busy)} onClick={() => void emailLink()}>
          <MailIcon size={13} />
          {busy === 'email' ? 'Sending…' : 'Email'}
        </Button>
        <Button variant="ghost" className="onboarding-outstanding-action" disabled={Boolean(busy)} onClick={() => void copyLink()}>
          <CopyIcon size={13} />
          {busy === 'copy' ? 'Copying…' : 'Copy'}
        </Button>
        <Button variant="ghost" className="onboarding-outstanding-action" disabled={Boolean(busy)} onClick={() => void openLink()}>
          <ExternalOpenIcon size={13} />
          {busy === 'open' ? 'Opening…' : 'Open'}
        </Button>
      </div>
    </aside>
  )
}
