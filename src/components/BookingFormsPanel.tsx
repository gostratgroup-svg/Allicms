import { useEffect, useState } from 'react'
import { PracticeFormFillModal } from './PracticeFormFillModal'
import { Button, Card, StatusBadge } from './ui'
import { formStatusLabel, type BookingFormStatus, type PracticeFormSummary } from '../lib/practiceForms'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import { usePatientLinkActions } from '../lib/usePatientLinkActions'

export function BookingFormsPanel({
  tenantId,
  patientId,
  bookingId,
  canEdit,
  previewForms,
  previewAvailable,
  previewFill,
}: {
  tenantId?: string | null
  patientId: string | null | undefined
  bookingId: string | null | undefined
  canEdit: boolean
  previewForms?: BookingFormStatus[]
  previewAvailable?: PracticeFormSummary[]
  previewFill?: {
    formName: string
    questions: Array<{
      question_key: string
      question_type: 'short_text' | 'long_text' | 'single_choice' | 'multiple_choice' | 'yes_no' | 'date' | 'number' | 'profile_field'
      question_text: string
      help_text: string
      is_required: boolean
      options: string[]
      profile_value?: string | null
    }>
  }
}) {
  const [available, setAvailable] = useState<PracticeFormSummary[]>(previewAvailable ?? [])
  const [attached, setAttached] = useState<BookingFormStatus[]>(previewForms ?? [])
  const [selectedIds, setSelectedIds] = useState<string[]>(previewForms?.map((form) => form.form_id) ?? [])
  const [fillFormId, setFillFormId] = useState<string | null>(null)
  const { busy, copyLink, emailLink } = usePatientLinkActions(patientId)

  async function reload() {
    if (previewForms || !bookingId || !supabase) return
    const result = await supabase.rpc('get_booking_forms', { target_booking_id: bookingId })
    const rows = Array.isArray(result.data) ? result.data as BookingFormStatus[] : []
    setAttached(rows)
    setSelectedIds(rows.map((row) => row.form_id))
  }

  useEffect(() => {
    if (previewForms) {
      setAttached(previewForms)
      setAvailable(previewAvailable ?? [])
      setSelectedIds(previewForms.map((form) => form.form_id))
      return
    }
    if (!isSupabaseConfigured || !supabase) return
    void reload()
    if (tenantId) {
      void supabase.rpc('list_practice_forms', { target_tenant_id: tenantId }).then((result) => {
        setAvailable(Array.isArray(result.data) ? result.data as PracticeFormSummary[] : [])
      })
    }
  }, [bookingId, previewAvailable, previewForms, tenantId])

  async function saveAttachments(nextIds: string[]) {
    setSelectedIds(nextIds)
    if (!bookingId || !supabase || previewForms) return
    await supabase.rpc('set_booking_forms', { target_booking_id: bookingId, form_ids: nextIds })
    await reload()
  }

  return (
    <Card className="patients-foundation-card">
      <span>Forms</span>
      {canEdit && available.length > 0 && (
        <div className="booking-forms-picker">
          {available.filter((form) => form.is_active).map((form) => (
            <label className="external-patient-link-intake-check" key={form.id}>
              <input
                type="checkbox"
                checked={selectedIds.includes(form.id)}
                disabled={!bookingId}
                onChange={(event) => {
                  const next = event.target.checked ? [...selectedIds, form.id] : selectedIds.filter((id) => id !== form.id)
                  void saveAttachments(next)
                }}
              />
              <span>{form.name}</span>
            </label>
          ))}
        </div>
      )}
      {canEdit && !bookingId && <p>Save the booking first, then attach forms.</p>}
      {attached.length === 0 ? (
        <p>No forms attached to this booking.</p>
      ) : attached.map((form) => (
        <div className="patient-form-submission" key={form.form_id}>
          <strong>{form.name}</strong>
          <StatusBadge tone={form.status === 'completed' ? 'success' : 'warning'}>{formStatusLabel(form.status)}</StatusBadge>
          <div className="onboarding-outstanding-actions">
            {patientId && form.status !== 'completed' && (
              <Button variant="secondary" onClick={() => setFillFormId(form.form_id)}>Fill in now</Button>
            )}
            <Button variant="secondary" disabled={Boolean(busy)} onClick={() => void emailLink()}>Send via Patient Link</Button>
            <Button variant="secondary" disabled={Boolean(busy)} onClick={() => void copyLink()}>Copy link</Button>
          </div>
        </div>
      ))}
      {fillFormId && patientId && (
        <PracticeFormFillModal
          patientId={patientId}
          formId={fillFormId}
          bookingId={bookingId}
          preview={previewFill}
          onClose={() => setFillFormId(null)}
          onSaved={() => void reload()}
        />
      )}
    </Card>
  )
}

export async function loadActivePracticeForms(tenantId: string) {
  if (!supabase) return [] as PracticeFormSummary[]
  const result = await supabase.rpc('list_practice_forms', { target_tenant_id: tenantId })
  return Array.isArray(result.data) ? result.data as PracticeFormSummary[] : []
}

export async function saveBookingFormAttachments(bookingId: string, formIds: string[]) {
  if (!supabase) return
  await supabase.rpc('set_booking_forms', { target_booking_id: bookingId, form_ids: formIds })
}
