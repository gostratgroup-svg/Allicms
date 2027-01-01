import { useCallback, useState } from 'react'
import { showErrorNotice, showSuccessNotice } from './appNotice'
import { currentPatientLinkUrl, type PatientLinkIssueResult } from './patientLinkAccess'
import { isSupabaseConfigured, supabase } from './supabase'
import type { Json } from './database.types'

function parseIssue(value: Json | null): PatientLinkIssueResult | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return value as PatientLinkIssueResult
}

async function issueAccessToken(patientId: string, reason: 'copy' | 'open') {
  if (!supabase) throw new Error('Patient Link is unavailable.')
  const issued = await supabase.rpc('staff_issue_patient_link_access', {
    target_patient_id: patientId,
    issued_reason_input: reason === 'open' ? 'copy' : 'copy',
  })
  const result = parseIssue(issued.data)
  if (issued.error || !result?.access_token) {
    throw new Error(issued.error?.message || 'The Patient Link could not be issued.')
  }
  const url = currentPatientLinkUrl(result.access_token)
  if (!url) throw new Error('The Patient Link could not be opened.')
  return url
}

export function usePatientLinkActions(patientId: string | null | undefined) {
  const [busy, setBusy] = useState<'email' | 'copy' | 'open' | 'revoke' | ''>('')

  const copyLink = useCallback(async () => {
    if (!patientId || !isSupabaseConfigured) return ''
    setBusy('copy')
    try {
      const url = await issueAccessToken(patientId, 'copy')
      await navigator.clipboard.writeText(url)
      showSuccessNotice('Patient Link copied. Open it on a tablet with the patient.')
      return url
    } catch (error) {
      showErrorNotice(error instanceof Error ? error.message : 'The Patient Link could not be copied.')
      return ''
    } finally {
      setBusy('')
    }
  }, [patientId])

  const openLink = useCallback(async () => {
    if (!patientId || !isSupabaseConfigured) return
    setBusy('open')
    try {
      const url = await issueAccessToken(patientId, 'open')
      window.open(url, '_blank', 'noopener,noreferrer')
    } catch (error) {
      showErrorNotice(error instanceof Error ? error.message : 'The Patient Link could not be opened.')
    } finally {
      setBusy('')
    }
  }, [patientId])

  const emailLink = useCallback(async () => {
    if (!patientId || !supabase) return
    setBusy('email')
    try {
      const result = await supabase.rpc('staff_resend_patient_link', { target_patient_id: patientId })
      const payload = parseIssue(result.data)
      if (result.error || !payload?.ok) {
        throw new Error(result.error?.message || 'The Patient Link email could not be sent.')
      }
      showSuccessNotice(payload.emailed
        ? 'Patient Link emailed. A new access link was issued.'
        : 'A new Patient Link was issued, but no email address is on file. Copy the link instead.')
    } catch (error) {
      showErrorNotice(error instanceof Error ? error.message : 'The Patient Link email could not be sent.')
    } finally {
      setBusy('')
    }
  }, [patientId])

  const revokeLink = useCallback(async () => {
    if (!patientId || !supabase) return
    setBusy('revoke')
    try {
      const result = await supabase.rpc('staff_revoke_patient_link', { target_patient_id: patientId })
      if (result.error) throw new Error(result.error.message)
      showSuccessNotice('Patient Link switched off.')
    } catch (error) {
      showErrorNotice(error instanceof Error ? error.message : 'The Patient Link could not be switched off.')
    } finally {
      setBusy('')
    }
  }, [patientId])

  return { busy, copyLink, openLink, emailLink, revokeLink }
}
