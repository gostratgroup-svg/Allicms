import { useCallback, useEffect, useState } from 'react'
import { Button } from '../ui'
import { showErrorNotice, showSuccessNotice } from '../../lib/appNotice'
import { patientLinkStaffLabel, type PatientLinkIssueResult, type PatientLinkStaffStatus } from '../../lib/patientLinkAccess'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import type { Json } from '../../lib/database.types'

function parseObject<T>(value: Json | null): T | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return value as T
}

export function PatientLinkAccessControls({
  patientId,
  canManage,
  previewStatus,
}: {
  patientId: string
  canManage: boolean
  previewStatus?: PatientLinkStaffStatus
}) {
  const [status, setStatus] = useState<PatientLinkStaffStatus>(previewStatus ?? { active: false })
  const [busy, setBusy] = useState(false)

  const isPreview = previewStatus != null
  const previewActive = previewStatus?.active
  const previewUntil = previewStatus?.active_until ?? null
  const previewLinkStatus = previewStatus?.link_status
  const previewPatientLinkId = previewStatus?.patient_link_id

  const loadStatus = useCallback(async () => {
    if (isPreview) {
      setStatus({
        active: previewActive,
        active_until: previewUntil,
        link_status: previewLinkStatus,
        patient_link_id: previewPatientLinkId,
      })
      return
    }
    if (!isSupabaseConfigured || !supabase || !patientId) return
    const result = await supabase.rpc('get_patient_link_staff_status', { target_patient_id: patientId })
    setStatus(parseObject<PatientLinkStaffStatus>(result.data) ?? { active: false })
  }, [isPreview, patientId, previewActive, previewLinkStatus, previewPatientLinkId, previewUntil])

  useEffect(() => {
    void loadStatus()
  }, [loadStatus])

  async function resend() {
    if (!canManage || busy) return
    if (previewStatus) {
      setStatus({ active: true, active_until: null, link_status: 'active' })
      showSuccessNotice(status.active ? 'Patient Link resent.' : 'Patient Link switched on and sent.')
      return
    }
    if (!supabase) return
    setBusy(true)
    const result = await supabase.rpc('staff_resend_patient_link', { target_patient_id: patientId })
    setBusy(false)
    const issued = parseObject<PatientLinkIssueResult>(result.data)
    if (result.error || !issued?.ok) {
      showErrorNotice('Patient Link could not be resent.')
      return
    }
    showSuccessNotice(issued.missing_email
      ? 'The Patient Link is ready. No email address is on file.'
      : (status.active ? 'Patient Link resent.' : 'Patient Link switched on and sent.'))
    await loadStatus()
  }

  async function switchOff() {
    if (!canManage || busy) return
    if (previewStatus) {
      setStatus({ active: false, link_status: 'revoked' })
      showSuccessNotice('Patient Link switched off.')
      return
    }
    if (!supabase) return
    setBusy(true)
    const result = await supabase.rpc('staff_revoke_patient_link', { target_patient_id: patientId })
    setBusy(false)
    if (result.error) {
      showErrorNotice('Patient Link could not be switched off.')
      return
    }
    showSuccessNotice('Patient Link switched off.')
    await loadStatus()
  }

  const label = patientLinkStaffLabel(status)

  return (
    <div className="patient-link-access-controls">
      <span>{label}</span>
      {canManage && (
        <div>
          {status.active ? (
            <>
              <Button type="button" variant="secondary" disabled={busy} onClick={() => void resend()}>Resend</Button>
              <Button type="button" variant="ghost" disabled={busy} onClick={() => void switchOff()}>Switch off</Button>
            </>
          ) : (
            <Button type="button" variant="secondary" disabled={busy} onClick={() => void resend()}>Switch on / Send new link</Button>
          )}
        </div>
      )}
    </div>
  )
}
