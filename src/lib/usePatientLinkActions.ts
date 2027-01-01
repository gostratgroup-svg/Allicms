import { useCallback, useState } from 'react'
import { showErrorNotice, showSuccessNotice } from './appNotice'
import { staffPatientLinkUrl } from './patientOnboarding'
import { isSupabaseConfigured, supabase } from './supabase'

type LinkRow = {
  public_identifier?: string
}

async function resolvePublicIdentifier(patientId: string) {
  if (!supabase) throw new Error('Patient Link is unavailable.')
  const statusResult = await supabase.rpc('get_patient_onboarding_status', { target_patient_id: patientId })
  if (!statusResult.error) {
    const status = statusResult.data as { public_identifier?: string | null } | null
    if (status?.public_identifier) return status.public_identifier
  }

  const created = await supabase.rpc('create_or_get_patient_link', { target_patient_id: patientId })
  if (created.error) throw new Error(created.error.message)
  const row = Array.isArray(created.data) ? created.data[0] as LinkRow | undefined : created.data as LinkRow | null
  if (!row?.public_identifier) throw new Error('The Patient Link could not be created.')
  return row.public_identifier
}

export function usePatientLinkActions(patientId: string | null | undefined) {
  const [busy, setBusy] = useState<'email' | 'copy' | 'open' | ''>('')

  const copyLink = useCallback(async () => {
    if (!patientId || !isSupabaseConfigured) return ''
    setBusy('copy')
    try {
      const identifier = await resolvePublicIdentifier(patientId)
      const url = staffPatientLinkUrl(identifier)
      if (!url) throw new Error('The Patient Link could not be copied.')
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
      const identifier = await resolvePublicIdentifier(patientId)
      const url = staffPatientLinkUrl(identifier)
      if (!url) throw new Error('The Patient Link could not be opened.')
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
      const result = await supabase.rpc('send_patient_onboarding_link', { target_patient_id: patientId })
      if (result.error) throw new Error(result.error.message)
      const payload = result.data as { emailed?: boolean } | null
      showSuccessNotice(payload?.emailed
        ? 'Onboarding link emailed using the existing Patient Link booking email.'
        : 'Patient Link is ready. No upcoming booking email could be queued, so copy the link instead.')
    } catch (error) {
      showErrorNotice(error instanceof Error ? error.message : 'The onboarding email could not be sent.')
    } finally {
      setBusy('')
    }
  }, [patientId])

  return { busy, copyLink, openLink, emailLink }
}
