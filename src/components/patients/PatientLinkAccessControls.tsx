import { useCallback, useEffect, useState } from 'react'
import { Button } from '../ui'
import { showErrorNotice, showSuccessNotice } from '../../lib/appNotice'
import { formatPatientLinkUntil, type PatientLinkIssueResult, type PatientLinkStaffStatus } from '../../lib/patientLinkAccess'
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

  const loadStatus = useCallback(async () => {
    if (previewStatus) {
      setStatus(previewStatus)
      return
    }
    if (!isSupabaseConfigured || !supabase || !patientId) return
    const result = await supabase.rpc('get_patient_link_staff_status', { target_patient_id: patientId })
    setStatus(parseObject<PatientLinkStaffStatus>(result.data) ?? { active: false })
  }, [patientId, previewStatus])

  useEffect(() => {
    void loadStatus()
  }, [loadStatus])

  async function resend() {
    if (!canManage || busy) return
    if (previewStatus) {
      showSuccessNotice('Patient Link resent.')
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
    showSuccessNotice(issued.missing_email ? 'A new Patient Link was created. No email address is on file.' : 'Patient Link resent.')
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

  const until = formatPatientLinkUntil(status.active_until)
  const label = status.active && until
    ? `Patient Link: active until ${until}`
    : 'Patient Link: switched off'

  return (
    <div className="patient-link-access-controls">
      <span>{label}</span>
      {canManage && (
        <div>
          <Button type="button" variant="secondary" disabled={busy} onClick={() => void resend()}>Resend</Button>
          <Button type="button" variant="ghost" disabled={busy || !status.active} onClick={() => void switchOff()}>Switch off</Button>
        </div>
      )}
    </div>
  )
}
