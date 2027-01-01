import { useCallback, useEffect, useRef, useState } from 'react'
import { MoreIcon } from '../icons'
import { dismissAppNotice, showErrorNotice, showSuccessNotice, showWarningNotice } from '../../lib/appNotice'
import { currentPatientLinkUrl, type PatientLinkIssueResult, type PatientLinkStaffStatus } from '../../lib/patientLinkAccess'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import type { Json } from '../../lib/database.types'

function parseObject<T>(value: Json | null): T | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return value as T
}

function switchedOffNoticeId(patientId: string) {
  return `patient-link-off:${patientId}`
}

function linkIsSwitchedOff(status: PatientLinkStaffStatus) {
  return !status.active && (status.link_status === 'revoked' || status.link_status === 'suspended')
}

export function PatientLinkAccessControls({
  patientId,
  canManage,
  previewStatus,
  previewUrl,
}: {
  patientId: string
  canManage: boolean
  previewStatus?: PatientLinkStaffStatus
  previewUrl?: string
}) {
  const [status, setStatus] = useState<PatientLinkStaffStatus>(previewStatus ?? { active: false })
  const [busy, setBusy] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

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

  useEffect(() => {
    const noticeId = switchedOffNoticeId(patientId)
    if (linkIsSwitchedOff(status)) {
      showWarningNotice('This Patient Link is switched off.', noticeId)
    } else {
      dismissAppNotice(noticeId)
    }
    return () => dismissAppNotice(noticeId)
  }, [patientId, status])

  useEffect(() => {
    if (!menuOpen) return
    function handlePointer(event: MouseEvent) {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false)
    }
    function handleKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    window.addEventListener('mousedown', handlePointer)
    window.addEventListener('keydown', handleKey)
    return () => {
      window.removeEventListener('mousedown', handlePointer)
      window.removeEventListener('keydown', handleKey)
    }
  }, [menuOpen])

  async function resend() {
    if (!canManage || busy) return
    setMenuOpen(false)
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

  async function copyLink() {
    if (!canManage || busy) return
    setMenuOpen(false)
    setBusy(true)
    try {
      let url = previewUrl ?? ''
      if (!url) {
        if (!isSupabaseConfigured || !supabase) {
          showErrorNotice('Patient Link is not available yet.')
          return
        }
        const issued = await supabase.rpc('staff_issue_patient_link_access', {
          target_patient_id: patientId,
          issued_reason_input: 'copy',
        })
        const result = parseObject<PatientLinkIssueResult>(issued.data)
        if (issued.error || !result?.access_token) {
          showErrorNotice('Patient Link could not be copied.')
          return
        }
        url = currentPatientLinkUrl(result.access_token)
      }
      await navigator.clipboard.writeText(url)
      showSuccessNotice('Patient Link copied')
      if (!isPreview) await loadStatus()
    } catch {
      showErrorNotice('Patient Link could not be copied.')
    } finally {
      setBusy(false)
    }
  }

  async function switchOff() {
    if (!canManage || busy) return
    setMenuOpen(false)
    if (!window.confirm('Switch off this Patient Link? The patient will not be able to open it until you switch it on again.')) return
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

  if (!canManage) return null

  return (
    <div className="patient-link-actions-menu" ref={menuRef}>
      <button
        type="button"
        className="ui-icon-action"
        aria-label="Patient Link actions"
        title="Patient Link actions"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        disabled={busy}
        onClick={() => setMenuOpen((open) => !open)}
      >
        <MoreIcon size={18} />
      </button>
      {menuOpen && (
        <div className="patient-link-actions-menu-list" role="menu">
          {status.active ? (
            <>
              <button type="button" role="menuitem" disabled={busy} onClick={() => void resend()}>Resend Patient Link</button>
              <button type="button" role="menuitem" disabled={busy} onClick={() => void copyLink()}>Copy Patient Link</button>
              <button type="button" role="menuitem" disabled={busy} onClick={() => void switchOff()}>Switch off Patient Link</button>
            </>
          ) : (
            <>
              <button type="button" role="menuitem" disabled={busy} onClick={() => void resend()}>Switch on Patient Link</button>
              <button type="button" role="menuitem" disabled={busy} onClick={() => void resend()}>Send new link</button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
