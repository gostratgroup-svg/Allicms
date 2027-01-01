import { useState } from 'react'
import { CopyIcon } from '../icons'
import { showErrorNotice, showSuccessNotice } from '../../lib/appNotice'
import { currentPatientLinkUrl, type PatientLinkIssueResult } from '../../lib/patientLinkAccess'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import type { Json } from '../../lib/database.types'

function parseIssue(value: Json | null): PatientLinkIssueResult | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return value as PatientLinkIssueResult
}

export function CopyPatientLinkButton({
  patientId,
  disabled = false,
  previewUrl,
  showLabel = false,
}: {
  patientId: string
  disabled?: boolean
  previewUrl?: string
  showLabel?: boolean
}) {
  const [copying, setCopying] = useState(false)

  async function copyLink() {
    if (copying || disabled) return
    setCopying(true)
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
        const result = parseIssue(issued.data)
        if (issued.error || !result?.access_token) {
          showErrorNotice('Patient Link could not be copied.')
          return
        }
        url = currentPatientLinkUrl(result.access_token)
      }
      await navigator.clipboard.writeText(url)
      showSuccessNotice('Patient Link copied')
    } catch {
      showErrorNotice('Patient Link could not be copied.')
    } finally {
      setCopying(false)
    }
  }

  return (
    <button
      type="button"
      className={`patient-link-copy-button${showLabel ? ' is-labeled' : ''}`}
      aria-label="Copy Patient Link"
      title="Copy Patient Link"
      disabled={disabled || copying}
      onClick={(event) => {
        event.preventDefault()
        event.stopPropagation()
        void copyLink()
      }}
    >
      <CopyIcon size={showLabel ? 14 : 16} />
      {showLabel && <span>{copying ? 'Copying…' : 'Copy link'}</span>}
    </button>
  )
}
