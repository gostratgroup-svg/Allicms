import { FormEvent, useEffect, useState } from 'react'
import { CloseButton } from './CloseButton'
import { Button } from './ui'
import { useEscapeToClose } from '../lib/useEscapeToClose'
import { showErrorNotice, showSuccessNotice } from '../lib/appNotice'
import type { PracticeFormQuestionDraft } from '../lib/practiceForms'
import { isSupabaseConfigured, supabase } from '../lib/supabase'

type FillQuestion = Pick<PracticeFormQuestionDraft, 'question_key' | 'question_type' | 'question_text' | 'help_text' | 'is_required' | 'options'> & {
  is_active?: boolean
  profile_field_key?: string
  profile_value?: string | null
}

type PracticeFormFillModalProps = {
  patientId: string
  formId: string
  bookingId?: string | null
  preview?: {
    formName: string
    questions: FillQuestion[]
  }
  onClose: () => void
  onSaved?: () => void
}

export function PracticeFormFillModal({ patientId, formId, bookingId, preview, onClose, onSaved }: PracticeFormFillModalProps) {
  const [formName, setFormName] = useState(preview?.formName ?? 'Form')
  const [questions, setQuestions] = useState<FillQuestion[]>(preview?.questions ?? [])
  const [answers, setAnswers] = useState<Record<string, string | string[]>>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  useEscapeToClose(onClose, !saving)

  useEffect(() => {
    if (preview || !isSupabaseConfigured || !supabase) return
    void supabase.rpc('get_staff_form_fill', {
      target_patient_id: patientId,
      target_form_id: formId,
      target_booking_id: bookingId ?? undefined,
    }).then((result) => {
      if (result.error) {
        setError(result.error.message)
        return
      }
      const payload = result.data as { form?: { name?: string }; questions?: FillQuestion[] } | null
      setFormName(payload?.form?.name ?? 'Form')
      setQuestions(payload?.questions ?? [])
    })
  }, [bookingId, formId, patientId, preview])

  function updateAnswer(key: string, value: string | string[]) {
    setAnswers((current) => ({ ...current, [key]: value }))
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (preview) {
      onSaved?.()
      onClose()
      return
    }
    if (!supabase) return
    setSaving(true)
    setError('')
    const payload = questions.map((question) => {
      const value = answers[question.question_key]
      return {
        question_key: question.question_key,
        answer_text: Array.isArray(value) ? value.join(', ') : value ?? '',
        answer_json: Array.isArray(value) ? value : null,
      }
    })
    const result = await supabase.rpc('save_patient_form_as_staff', {
      target_patient_id: patientId,
      target_form_id: formId,
      answers_input: payload,
      target_booking_id: bookingId ?? undefined,
      complete_input: true,
    })
    setSaving(false)
    if (result.error) {
      setError(result.error.message)
      showErrorNotice(result.error.message)
      return
    }
    showSuccessNotice('Form saved as captured by staff.')
    onSaved?.()
    onClose()
  }

  return (
    <div className="practice-form-fill-backdrop" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) onClose() }}>
      <section className="practice-form-fill-card" role="dialog" aria-modal="true" aria-label={formName}>
        <div className="practice-form-fill-header">
          <div>
            <p>Captured by staff</p>
            <h2>{formName}</h2>
          </div>
          <CloseButton label="Close form" disabled={saving} onClick={onClose} />
        </div>
        <p>Fill this in with the patient in clinic. Profile details already captured during onboarding are shown instead of asked again.</p>
        {error && <p className="external-patient-link-alert">{error}</p>}
        <form className="external-patient-link-intake-form practice-form-fill-form" onSubmit={(event) => void handleSubmit(event)}>
          {questions.filter((question) => question.is_active !== false).map((question) => (
            <FormQuestionField
              key={question.question_key}
              question={question}
              value={answers[question.question_key]}
              onChange={(value) => updateAnswer(question.question_key, value)}
            />
          ))}
          <div className="onboarding-outstanding-actions">
            <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save form'}</Button>
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
          </div>
        </form>
      </section>
    </div>
  )
}

export function FormQuestionField({
  question,
  value,
  onChange,
}: {
  question: FillQuestion
  value: string | string[] | undefined
  onChange: (value: string | string[]) => void
}) {
  if (question.question_type === 'profile_field') {
    return (
      <div className="practice-form-profile-ref">
        <span>{question.question_text}</span>
        <strong>{question.profile_value || 'Not captured on the patient profile yet'}</strong>
        {question.help_text && <small>{question.help_text}</small>}
      </div>
    )
  }

  if (question.question_type === 'long_text') {
    return (
      <label>
        <span>{question.question_text}{question.is_required ? ' *' : ''}</span>
        <textarea value={typeof value === 'string' ? value : ''} onChange={(event) => onChange(event.target.value)} />
        {question.help_text && <small>{question.help_text}</small>}
      </label>
    )
  }

  if (question.question_type === 'yes_no') {
    return (
      <label>
        <span>{question.question_text}{question.is_required ? ' *' : ''}</span>
        <select value={typeof value === 'string' ? value : ''} onChange={(event) => onChange(event.target.value)}>
          <option value="">Select</option>
          <option value="Yes">Yes</option>
          <option value="No">No</option>
        </select>
        {question.help_text && <small>{question.help_text}</small>}
      </label>
    )
  }

  if (question.question_type === 'single_choice') {
    return (
      <label>
        <span>{question.question_text}{question.is_required ? ' *' : ''}</span>
        <select value={typeof value === 'string' ? value : ''} onChange={(event) => onChange(event.target.value)}>
          <option value="">Select</option>
          {question.options.map((option) => <option value={option} key={option}>{option}</option>)}
        </select>
        {question.help_text && <small>{question.help_text}</small>}
      </label>
    )
  }

  if (question.question_type === 'multiple_choice') {
    const selected = Array.isArray(value) ? value : []
    return (
      <fieldset>
        <legend>{question.question_text}{question.is_required ? ' *' : ''}</legend>
        {question.options.map((option) => (
          <label className="external-patient-link-intake-check" key={option}>
            <input
              type="checkbox"
              checked={selected.includes(option)}
              onChange={(event) => onChange(event.target.checked ? [...selected, option] : selected.filter((item) => item !== option))}
            />
            <span>{option}</span>
          </label>
        ))}
        {question.help_text && <small>{question.help_text}</small>}
      </fieldset>
    )
  }

  return (
    <label>
      <span>{question.question_text}{question.is_required ? ' *' : ''}</span>
      <input
        type={question.question_type === 'date' ? 'date' : question.question_type === 'number' ? 'number' : 'text'}
        value={typeof value === 'string' ? value : ''}
        onChange={(event) => onChange(event.target.value)}
      />
      {question.help_text && <small>{question.help_text}</small>}
    </label>
  )
}
